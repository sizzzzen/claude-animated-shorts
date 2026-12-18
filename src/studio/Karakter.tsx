import React, { useEffect, useMemo, useState } from "react";
import { GEMINI_VOICES, ROLE_PRESETS, SKINS, SKIN_LABEL, TONES, VOICE_ACTORS, now } from "../../templates/studio/spec";
import type { AttributeRequest, Build, CharacterSpec, CharacterVoice, DialogTone } from "../../templates/studio/spec";
import type { Outfit } from "../../templates/studio/toon";
import { CharacterCanvas } from "./CharacterCanvas";
import { ColorPick, Field } from "./ui";
import { idFor, parseCharacter, seedOf } from "./parse";
import type { Library, VoiceCatalog, VoicePreviewResult, VoiceProfileInfo } from "./api";
import { aiCharacter, deleteDoc, getSettings, getVoiceInfo, previewVoice, proposeAttribute, saveDoc } from "./api";
import { keep } from "./keep";

const clone = (c: CharacterSpec): CharacterSpec => ({
  ...c,
  outfit: { ...c.outfit },
  ...(c.voice ? { voice: JSON.parse(JSON.stringify(c.voice)) as CharacterVoice } : {}),
});
const cloneOutfit = (o: Outfit): Outfit => ({ ...o });

const HATS: [string, string][] = [
  ["", "tanpa topi"], ["peci", "peci"], ["cap", "topi"], ["caping", "topi caping (jerami)"], ["hair", "rambut"],
  ["tophat", "topi tinggi"], ["bonnet", "kerudung"], ["shako", "topi tentara"],
];

const blankCharacter = (): CharacterSpec => {
  const p = ROLE_PRESETS.bapak;
  return {
    id: "", name: "", role: p.role, prompt: "",
    outfit: { skin: "#ebbb92", build: p.build, ...p.outfit } as Outfit,
    seed: seedOf(`baru|${Date.now()}`), scale: p.scale, unsupported: [], createdAt: "",
  };
};

/** drop empty voice fields so "no override" really means "follow the active style" */
const cleanVoice = (v: CharacterVoice): CharacterVoice | undefined => {
  const out: CharacterVoice = {};
  if (typeof v.actor === "string" && v.actor.trim()) out.actor = v.actor.trim();
  if (v.provider === "gemini" || v.provider === "edge") out.provider = v.provider;
  const g: NonNullable<CharacterVoice["gemini"]> = {};
  if (typeof v.gemini?.voice === "string" && v.gemini.voice.trim()) g.voice = v.gemini.voice.trim();
  if (typeof v.gemini?.style === "string" && v.gemini.style.trim()) g.style = v.gemini.style.trim();
  if (typeof v.gemini?.model === "string" && v.gemini.model.trim()) g.model = v.gemini.model.trim();
  if (typeof v.gemini?.gain === "number" && Number.isFinite(v.gemini.gain)) g.gain = v.gemini.gain;
  if (Object.keys(g).length) out.gemini = g;
  if (typeof v.voice === "string" && v.voice.trim()) out.voice = v.voice.trim();
  for (const k of ["rate", "pitch", "gain"] as const) {
    const n = v[k];
    if (typeof n === "number" && Number.isFinite(n)) (out as Record<string, unknown>)[k] = n;
  }
  return Object.keys(out).length ? out : undefined;
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const validateDraft = (d: CharacterSpec): string[] => {
  const out: string[] = [];
  if (!d.name.trim()) out.push("Nama karakter wajib diisi.");
  if (d.name.trim().length > 60) out.push("Nama maksimal 60 karakter.");
  if (!d.role.trim()) out.push("Peran wajib diisi.");
  for (const [k, label] of [["jacket", "kemeja"], ["pants", "celana/rok"], ["boots", "sepatu"]] as const) {
    if (!HEX.test(d.outfit[k] ?? "")) out.push(`Warna ${label} harus hex #rrggbb.`);
  }
  for (const [k, label] of [["skin", "kulit"], ["cap", "topi"], ["hair", "rambut"], ["hijab", "kerudung"], ["dress", "gamis"], ["batik", "batik"], ["moustache", "kumis"], ["beard", "jenggot"], ["apron", "celemek"], ["crown", "mahkota"]] as const) {
    const v = d.outfit[k];
    if (v !== undefined && v !== null && !HEX.test(String(v))) out.push(`Warna ${label} harus hex #rrggbb.`);
  }
  if (!(d.seed >= 1 && d.seed <= 7)) out.push("Bentuk kepala harus 1–7.");
  if (!(d.scale >= 0.7 && d.scale <= 1.2)) out.push("Skala harus 0,70–1,20.");
  const gv = d.voice?.gemini?.voice;
  if (typeof gv === "string" && gv.trim() && !/^[A-Za-z0-9_-]{2,64}$/.test(gv.trim())) out.push("ID suara Gemini hanya boleh huruf, angka, minus, garis bawah.");
  return out;
};

export const Karakter: React.FC<{ lib: Library; reload: () => Promise<void> }> = ({ lib, reload }) => {
  const [draftState, setDraftState] = useState<CharacterSpec | null>(keep.karakter);
  const setDraft: React.Dispatch<React.SetStateAction<CharacterSpec | null>> = (v) => setDraftState((prev) => {
    const next = typeof v === "function" ? (v as (p: CharacterSpec | null) => CharacterSpec | null)(prev) : v;
    keep.karakter = next;
    return next;
  });
  const draft = draftState;
  const [prompt, setPrompt] = useState("Bapak paruh baya berkemeja hijau army, peci hitam, dan batik emas");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  // "atribut baru" request state (AI drafts a brief; a coding agent implements it)
  const [attrReq, setAttrReq] = useState<AttributeRequest | null>(null);
  const [attrBusy, setAttrBusy] = useState(false);
  const [attrErr, setAttrErr] = useState("");
  const [attrMsg, setAttrMsg] = useState("");

  // voice panel state
  const [catalog, setCatalog] = useState<VoiceCatalog | null>(null);
  const [catalogErr, setCatalogErr] = useState("");
  const [info, setInfo] = useState<VoiceProfileInfo | null>(null);
  const [infoErr, setInfoErr] = useState("");
  const [tone, setTone] = useState<DialogTone>("biasa");
  const [previewText, setPreviewText] = useState("Halo, apa kabar? Ini contoh suara saya.");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewRes, setPreviewRes] = useState<VoicePreviewResult | null>(null);
  const [previewErr, setPreviewErr] = useState("");

  useEffect(() => {
    if (!draft && lib.characters.length) setDraft(clone(lib.characters[0]));
  }, [draft, lib.characters]);

  useEffect(() => {
    getSettings().then((r) => { setCatalog(r.voice); setCatalogErr(r.voice.error ?? ""); })
      .catch((e) => setCatalogErr(String(e instanceof Error ? e.message : e)));
  }, []);

  const infoKey = useMemo(() => (draft
    ? JSON.stringify({ name: draft.name, role: draft.role, scale: draft.scale, build: draft.outfit.build, voice: draft.voice ?? null, tone })
    : ""), [draft?.name, draft?.role, draft?.scale, draft?.outfit?.build, draft?.voice, tone]);
  useEffect(() => {
    if (!draft) { setInfo(null); return; }
    let dead = false;
    const t = window.setTimeout(() => {
      getVoiceInfo(draft, tone).then((r) => { if (!dead) { setInfo(r); setInfoErr(""); } })
        .catch((e) => { if (!dead) { setInfo(null); setInfoErr(String(e instanceof Error ? e.message : e)); } });
    }, 320);
    return () => { dead = true; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [infoKey]);

  const set = (patch: Partial<CharacterSpec>) => setDraft((d) => (d ? { ...d, ...patch, unsupported: patch.unsupported ?? d.unsupported } : d));
  const setOut = (patch: Partial<Outfit>) => setDraft((d) => (d ? { ...d, outfit: { ...d.outfit, ...patch } } : d));
  const patchVoice = (fn: (v: CharacterVoice) => void) => setDraft((d) => {
    if (!d) return d;
    const v: CharacterVoice = d.voice ? JSON.parse(JSON.stringify(d.voice)) as CharacterVoice : {};
    fn(v);
    return { ...d, voice: cleanVoice(v) };
  });
  const touch = () => { setMsg(""); setErr(""); };

  const problems = draft ? validateDraft(draft) : [];
  // "Abaikan" removes an attribute from the warning for this character; it stays listed until the character is saved
  const unsupportedShown = (draft?.unsupported ?? []).filter((u) => !(draft?.dismissed ?? []).includes(u));

  const resetAttr = () => { setAttrReq(null); setAttrErr(""); setAttrMsg(""); };

  const dismissUnsupported = () => {
    if (!draft?.unsupported?.length) return;
    const merged = Array.from(new Set([...(draft.dismissed ?? []), ...draft.unsupported])).slice(-20);
    setDraft({ ...draft, dismissed: merged });
    setAttrReq(null); setAttrErr("");
    setAttrMsg("Atribut ditandai diabaikan. Penerapan permanen: selesaikan lewat “Minta AI rancang atribut”.");
  };

  const parse = () => {
    if (!prompt.trim()) return;
    const spec = parseCharacter(prompt, lib.characters.map((c) => c.id));
    // a re-parse keeps the attributes this character already had dismissed
    setDraft({ ...spec, ...(draft?.dismissed?.length ? { dismissed: draft.dismissed } : {}) });
    setMsg("Draf dari prompt (pembaca lokal) — periksa lalu simpan.");
    setErr("");
    resetAttr();
  };

  const generateAI = async () => {
    if (!prompt.trim()) return;
    setAiBusy(true); setMsg(""); setErr("");
    resetAttr();
    try {
      const r = await aiCharacter(prompt);
      setDraft({
        ...r.draft, outfit: cloneOutfit(r.draft.outfit),
        ...(r.draft.voice ? { voice: r.draft.voice } : {}),
        ...(draft?.dismissed?.length ? { dismissed: draft.dismissed } : {}),
      });
      setMsg(`Draf dari ${r.model} · ${(r.latencyMs / 1000).toFixed(1)} dtk — periksa lalu simpan.`);
    } catch (e) {
      setErr(`AI gagal: ${String(e instanceof Error ? e.message : e)}`);
    }
    setAiBusy(false);
  };

  const newCharacter = () => {
    setDraft(blankCharacter());
    setMsg("Karakter baru — isi nama dan atributnya, lalu simpan ke perpustakaan.");
    setErr("");
    setPreviewRes(null); setPreviewErr("");
    resetAttr();
  };

  const duplicate = () => {
    if (!draft) return;
    const base = draft.name.trim() || "Karakter";
    const names = new Set(lib.characters.map((c) => c.name.trim().toLowerCase()));
    let name = `${base} 2`, k = 2;
    while (names.has(name.toLowerCase())) { k++; name = `${base} ${k}`; }
    setDraft({ ...clone(draft), id: "", name, createdAt: "", unsupported: [] });
    setMsg("Duplikat draf — ubah nama/atribut lalu simpan sebagai karakter baru.");
    setErr("");
    resetAttr();
  };

  const requestAttribute = async () => {
    if (!draft?.unsupported?.length) return;
    setAttrBusy(true); setAttrErr(""); setAttrMsg(""); setAttrReq(null);
    try {
      const r = await proposeAttribute({
        prompt: draft.prompt || prompt,
        unsupported: draft.unsupported,
        characterName: draft.name,
        role: draft.role,
      });
      setAttrReq(r.request);
      setAttrMsg(`Brief tersimpan di ${r.saved}.`);
    } catch (e) {
      setAttrErr(String(e instanceof Error ? e.message : e));
    }
    setAttrBusy(false);
  };

  const attrBrief = attrReq ? [
    `Atribut baru: ${attrReq.proposal.label} (${attrReq.proposal.key})`,
    `Karakter: ${attrReq.characterName || "-"} · ${attrReq.prompt || "-"}`,
    `Target belum dipahami: ${attrReq.proposal.target}`,
    `Jenis: ${attrReq.proposal.kind}${attrReq.proposal.values ? ` (${attrReq.proposal.values.join(", ")})` : ""}`,
    `Letak: ${attrReq.proposal.placement}`,
    `Kata pemicu: ${attrReq.proposal.keywords.join(", ")}`,
    `Ringkasan: ${attrReq.proposal.summary}`,
    `Rencana gambar: ${attrReq.proposal.implementation}`,
    `Kontrol UI: ${attrReq.proposal.ui}`,
    `Contoh nilai: ${JSON.stringify(attrReq.proposal.example)}`,
    `Request: ${attrReq.id} (${attrReq.model})`,
  ].join("\n") : "";

  const copyAttrBrief = async () => {
    if (!attrBrief) return;
    try {
      await navigator.clipboard.writeText(attrBrief);
      setAttrMsg("Brief disalin — tempel ke chat coding agent untuk diterapkan.");
      setAttrErr("");
    } catch {
      setAttrErr("Browser menolak clipboard; salin manual dari kartu brief di bawah.");
    }
  };

  const applyRole = (role: string) => {
    const p = ROLE_PRESETS[role];
    if (!p) return;
    setDraft((d) => d ? {
      ...d, role: p.role, scale: p.scale,
      outfit: { skin: "#ebbb92", build: p.build, ...p.outfit } as Outfit,
    } : d);
    touch();
  };

  const save = async () => {
    if (!draft) return;
    if (problems.length) { setErr(problems.join(" ")); return; }
    setBusy(true); setErr("");
    try {
      const voice = draft.voice ? cleanVoice(draft.voice) : undefined;
      const doc: CharacterSpec = {
        ...draft,
        name: draft.name.trim(),
        role: draft.role.trim(),
        outfit: { ...draft.outfit, build: draft.outfit.build ?? (draft.scale < 0.95 ? "kid" : "adult") },
        ...(voice ? { voice } : { voice: undefined }),
        id: draft.id || idFor(draft.name, lib.characters.map((c) => c.id)),
        createdAt: draft.createdAt || now(),
      };
      if (!doc.voice) delete doc.voice;
      await saveDoc("characters", doc);
      await reload();
      setDraft(clone(doc));
      setMsg(`Tersimpan: public/library/characters/${doc.id}.json`);
    } catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
    setBusy(false);
  };

  const remove = async () => {
    if (!draft?.id) return;
    if (!confirm(`Hapus ${draft.name}? Naskah yang memakai karakter ini akan kehilangan pemainnya.`)) return;
    setBusy(true); setErr("");
    try {
      await deleteDoc("characters", draft.id);
      await reload();
      setDraft(null);
      setMsg("Karakter dihapus.");
    } catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
    setBusy(false);
  };

  const tryVoice = async () => {
    if (!draft || !previewText.trim()) return;
    setPreviewBusy(true); setPreviewErr(""); setPreviewRes(null);
    try {
      const r = await previewVoice(draft, tone, previewText.trim());
      setPreviewRes(r);
    } catch (e) { setPreviewErr(String(e instanceof Error ? e.message : e)); }
    setPreviewBusy(false);
  };

  const resetVoice = () => {
    set({ voice: undefined });
    setPreviewRes(null); setPreviewErr("");
    setMsg("Override suara dihapus — karakter kembali mengikuti style aktif.");
    setErr("");
  };

  const seed = draft?.seed ?? 1;
  const actors = catalog?.actors?.length
    ? catalog.actors.map((a) => ({ key: a.key, label: `${a.label} (${a.key})` }))
    : VOICE_ACTORS.map((a) => ({ key: a.key, label: a.label }));
  const gv = draft?.voice?.gemini?.voice ?? "";
  const hasOverride = !!(draft?.voice && Object.keys(draft.voice).length);
  const activeActorInfo = catalog?.actors?.find((a) => a.key === info?.actorKey);

  return (
    <div className="cols">
      <div>
        <div className="panel">
          <h2><span className="dot" /> Dari kalimat</h2>
          <div className="pad">
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)}
              placeholder="Contoh: Bu Sari berkerudung biru muda, celemek putih, dan berkacamata — atau Kakek Umar bermahkota emas" />
            <div className="row wrap" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={parse} disabled={!prompt.trim()}>Baca prompt</button>
              <button className="btn" onClick={generateAI} disabled={!prompt.trim() || aiBusy}
                title="Susun draf karakter dengan DeepSeek V4.1 Flash lewat Classai Router (atur di menu Setting)">
                {aiBusy ? "DeepSeek menyusun…" : "Buat dengan AI"}
              </button>
              <button className="btn ghost" onClick={() => { setPrompt(""); setDraft(null); setMsg(""); setErr(""); }}>Kosongkan</button>
            </div>
            <p className="note" style={{ margin: "8px 0 0" }}>
              <b>Baca prompt</b> memakai pembaca lokal (deterministik, tanpa internet). <b>Buat dengan AI</b> meminta
              DeepSeek menyusun draf dari kalimatmu; API key diatur di menu <b>Setting</b>. Keduanya hanya mengisi
              atribut yang didukung mesin gambar; sisanya dilaporkan sebagai "belum dipahami" dan bisa diajukan lewat{" "}
              <b>Minta AI rancang atribut</b> (brief untuk diterapkan coding agent).
            </p>
          </div>
        </div>

        <div className="panel">
          <h2><span className="dot" /> Perpustakaan · {lib.characters.length}</h2>
          <div className="pad" style={{ paddingBottom: 8 }}>
            <div className="row wrap">
              <button className="btn primary sm" onClick={newCharacter}>+ Karakter baru</button>
              <span className="grow" />
              <span className="note">pilih untuk menyunting</span>
            </div>
          </div>
          <div className="list">
            {lib.characters.map((c) => (
              <button key={c.id} className={`item${draft?.id === c.id ? " on" : ""}`}
                onClick={() => { setDraft(clone(c)); setMsg(""); setErr(""); setPreviewRes(null); setPreviewErr(""); resetAttr(); }}>
                <span className="thumb">
                  <CharacterCanvas outfit={c.outfit} seed={c.seed} width={34} height={56} />
                </span>
                <span>
                  <span className="nm">{c.name}</span>
                  <span className="mt">{c.role} · seed {c.seed}{c.scale < 0.95 ? " · anak" : ""}{c.voice ? " · suara kustom" : ""}</span>
                </span>
              </button>
            ))}
            {!lib.characters.length && <div className="pad note">Belum ada karakter.</div>}
          </div>
        </div>
      </div>

      <div className="panel work">
        {!draft ? (
          <div className="pad note">
            Tekan <b>+ Karakter baru</b> atau tulis kalimat di kiri lalu <b>Baca prompt</b> / <b>Buat dengan AI</b>,
            atau pilih karakter dari perpustakaan.
          </div>
        ) : (
          <>
            <div className="workhead">
              <div>
                <h1>{draft.name.trim() || "Karakter baru"}</h1>
                <div className="sub">{draft.id ? `public/library/characters/${draft.id}.json` : "draf belum disimpan"}</div>
              </div>
              <div className="row wrap">
                <span className="badge" style={{ color: "#c8b39a" }}>{draft.role || "peran?"}</span>
                {draft.id ? <span className="badge saved">tersimpan</span> : <span className="badge draft">draf</span>}
              </div>
            </div>

            <div className="split">
              <div>
                <div className="stage" style={{ height: 512 }}>
                  <CharacterCanvas outfit={draft.outfit} seed={seed} width={300} height={500} />
                </div>
                <div className="chips" style={{ marginTop: 10 }}>
                  <span className="chip"><i className="sw" style={{ background: draft.outfit.jacket }} /> {draft.outfit.dress ? "bahu" : "kemeja"}</span>
                  <span className="chip"><i className="sw" style={{ background: draft.outfit.pants }} /> celana</span>
                  <span className="chip"><i className="sw" style={{ background: draft.outfit.boots }} /> sepatu</span>
                  <span className="chip"><i className="sw" style={{ background: draft.outfit.skin ?? "#ebbb92" }} /> kulit</span>
                  {draft.outfit.dress && <span className="chip"><i className="sw" style={{ background: draft.outfit.dress }} /> gamis</span>}
                  {draft.outfit.hat === "bonnet" && <span className="chip"><i className="sw" style={{ background: draft.outfit.hijab ?? "#e9cf8f" }} /> kerudung</span>}
                  {draft.outfit.hat === "caping" && <span className="chip"><i className="sw" style={{ background: draft.outfit.cap ?? "#c8a35a" }} /> caping</span>}
                  {draft.outfit.batik && <span className="chip"><i className="sw" style={{ background: draft.outfit.batik }} /> batik</span>}
                  {draft.outfit.glasses && <span className="chip">kacamata</span>}
                  {draft.outfit.curly && <span className="chip">rambut keriting</span>}
                  {draft.outfit.beard && <span className="chip"><i className="sw" style={{ background: draft.outfit.beard }} /> jenggot</span>}
                  {draft.outfit.moustache && <span className="chip"><i className="sw" style={{ background: draft.outfit.moustache }} /> kumis</span>}
                  {draft.outfit.crown && <span className="chip"><i className="sw" style={{ background: draft.outfit.crown }} /> mahkota</span>}
                  {draft.outfit.apron && <span className="chip"><i className="sw" style={{ background: draft.outfit.apron }} /> celemek</span>}
                  {draft.outfit.shorts && <span className="chip">celana pendek</span>}
                </div>
                {!!unsupportedShown.length && (
                  <div className="warn" style={{ marginTop: 10 }}>
                    <b>Belum dipahami:</b> {unsupportedShown.join(" · ")}. Bagian itu belum bisa digambar mesin.
                    <div className="row wrap" style={{ marginTop: 8 }}>
                      <button className="btn sm" onClick={requestAttribute} disabled={attrBusy}>
                        {attrBusy ? "AI merancang…" : "Minta AI rancang atribut"}
                      </button>
                      <button className="btn sm" onClick={dismissUnsupported} disabled={attrBusy} title="Jangan ingatkan lagi untuk atribut ini di karakter ini">
                        Abaikan
                      </button>
                      <span className="note" style={{ flex: "1 1 180px" }}>
                        AI menyusun brief satu atribut; penerapannya diuji dulu agar wajah & pakaian tetap konsisten.
                      </span>
                    </div>
                  </div>
                )}
                {attrErr && <div className="err" style={{ marginTop: 8 }}>{attrErr}</div>}
                {attrMsg && <div className="ok" style={{ marginTop: 8 }}>{attrMsg}</div>}
                {attrReq && (
                  <div className="voicebox" style={{ marginTop: 10 }}>
                    <div className="row wrap" style={{ alignItems: "baseline" }}>
                      <b>{attrReq.proposal.label} <span className="mono" style={{ color: "var(--muted)" }}>· {attrReq.proposal.key}</span></b>
                      <span className="grow" />
                      <span className="badge draft">menunggu diterapkan</span>
                    </div>
                    <div className="chips" style={{ marginTop: 8 }}>
                      <span className="chip">{attrReq.proposal.kind}</span>
                      <span className="chip">letak {attrReq.proposal.placement}</span>
                      <span className="chip">target “{attrReq.proposal.target}”</span>
                      <span className="chip">model {attrReq.model}</span>
                    </div>
                    <p className="note" style={{ margin: "8px 0 0" }}>{attrReq.proposal.summary}</p>
                    <div className="lbl" style={{ marginTop: 10 }}>Rencana gambar</div>
                    <p className="note" style={{ margin: "2px 0 0" }}>{attrReq.proposal.implementation}</p>
                    <div className="lbl" style={{ marginTop: 10 }}>Kontrol dashboard</div>
                    <p className="note" style={{ margin: "2px 0 0" }}>{attrReq.proposal.ui}</p>
                    <div className="chips" style={{ marginTop: 10 }}>
                      <span className="chip">pemicu: {attrReq.proposal.keywords.join(", ")}</span>
                      <span className="chip">contoh: {JSON.stringify(attrReq.proposal.example)}</span>
                      {attrReq.proposal.values && <span className="chip">pilihan: {attrReq.proposal.values.join(", ")}</span>}
                    </div>
                    <div className="row wrap" style={{ marginTop: 10 }}>
                      <button className="btn sm" onClick={copyAttrBrief}>Salin brief</button>
                      <span className="note mono">id {attrReq.id}</span>
                    </div>
                    <p className="note" style={{ margin: "8px 0 0" }}>
                      Brief ini belum mengubah mesin gambar. Penerapan ke <span className="mono">toon.ts</span> +{" "}
                      <span className="mono">parse.ts</span> dilakukan coding agent, lalu diuji typecheck dan render.
                    </p>
                  </div>
                )}
                <p className="note" style={{ marginBottom: 0 }}>
                  Pratinjau memakai gambar yang sama dengan film (toon.ts, seed {seed}), jadi wajah dan pakaian identik di setiap naskah.
                </p>
              </div>

              <div>
                <div className="grid2">
                  <Field label="Nama">
                    <input type="text" value={draft.name} placeholder="mis. Bu Dwi"
                      onChange={(e) => { touch(); set({ name: e.target.value }); }} />
                  </Field>
                  <Field label="Peran">
                    <input type="text" value={draft.role} list="role-list" placeholder="mis. muslimah"
                      onChange={(e) => { touch(); set({ role: e.target.value }); }} />
                    <datalist id="role-list">
                      {Object.keys(ROLE_PRESETS).map((r) => <option key={r} value={r} />)}
                    </datalist>
                  </Field>
                  <Field label="Bangun">
                    <select value={draft.outfit.build ?? (draft.scale < 0.95 ? "kid" : "adult")}
                      onChange={(e) => {
                        const b = e.target.value as Build;
                        touch(); setOut({ build: b }); set({ scale: b === "kid" ? 0.8 : 1 });
                      }}>
                      <option value="adult">dewasa</option><option value="stout">tegap</option><option value="kid">anak</option>
                    </select>
                  </Field>
                  <Field label={`Bentuk kepala · ${seed}`}>
                    <input type="range" min={1} max={7} step={1} value={seed}
                      onChange={(e) => { touch(); set({ seed: Number(e.target.value) }); }} />
                  </Field>
                  <Field label={`Skala di dunia · ${draft.scale.toFixed(2)}`}>
                    <input type="range" min={0.7} max={1.2} step={0.05} value={draft.scale}
                      onChange={(e) => { touch(); set({ scale: Number(e.target.value) }); }} />
                  </Field>
                  <Field label="Bentuk lain">
                    <div className="row">
                      <button className="btn sm" onClick={() => { touch(); set({ seed: seedOf(`${draft.name}|${Date.now()}`) }); }}>Acak bentuk</button>
                    </div>
                  </Field>

                  <Field label="Topi">
                    <select value={draft.outfit.hat ?? ""} onChange={(e) => {
                      const v = e.target.value;
                      touch();
                      setOut({
                        hat: v || null,
                        cap: v === "cap" || v === "caping" ? draft.outfit.cap ?? "#c8a35a" : draft.outfit.cap,
                        hair: v === "hair" ? draft.outfit.hair ?? "#221d20" : draft.outfit.hair,
                        hijab: v === "bonnet" ? draft.outfit.hijab ?? "#e9cf8f" : draft.outfit.hijab,
                      });
                    }}>
                      {HATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </Field>
                  <Field label="Kulit">
                    <select value={draft.outfit.skin ?? SKINS[0]} onChange={(e) => { touch(); setOut({ skin: e.target.value }); }}>
                      {SKINS.map((s) => <option key={s} value={s}>{SKIN_LABEL[s]}</option>)}
                    </select>
                  </Field>

                  <ColorPick label={draft.outfit.dress ? "Bahu / bagian dalam" : "Kemeja / kebaya"} value={draft.outfit.jacket} onChange={(v) => { touch(); setOut({ jacket: v }); }} />
                  <ColorPick label="Celana / rok" value={draft.outfit.pants} onChange={(v) => { touch(); setOut({ pants: v }); }} />
                  <ColorPick label="Sepatu" value={draft.outfit.boots} onChange={(v) => { touch(); setOut({ boots: v }); }} />
                  {(draft.outfit.hat === "cap" || draft.outfit.hat === "caping") && (
                    <ColorPick label="Warna topi" value={draft.outfit.cap ?? "#c8a35a"} onChange={(v) => { touch(); setOut({ cap: v }); }} />
                  )}
                  {draft.outfit.hat === "bonnet" && <ColorPick label="Warna kerudung" value={draft.outfit.hijab ?? "#e9cf8f"} onChange={(v) => { touch(); setOut({ hijab: v }); }} />}
                  {draft.outfit.dress && <ColorPick label="Warna gamis" value={draft.outfit.dress} onChange={(v) => { touch(); setOut({ dress: v }); }} />}
                  {draft.outfit.hat === "hair" && <ColorPick label="Warna rambut" value={draft.outfit.hair ?? "#221d20"} onChange={(v) => { touch(); setOut({ hair: v }); }} />}
                </div>

                <div className="hr" />
                <div className="row wrap">
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.dress}
                      onChange={(e) => { touch(); setOut({ dress: e.target.checked ? draft.outfit.dress ?? draft.outfit.jacket : undefined }); }} />
                    gamis panjang
                  </label>
                  {draft.outfit.dress && (
                    <input type="color" value={draft.outfit.dress} onChange={(e) => { touch(); setOut({ dress: e.target.value }); }} />
                  )}
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.batik}
                      onChange={(e) => { touch(); setOut({ batik: e.target.checked ? draft.outfit.batik ?? "#e6c68e" : undefined }); }} />
                    batik
                  </label>
                  {draft.outfit.batik && (
                    <input type="color" value={draft.outfit.batik} onChange={(e) => { touch(); setOut({ batik: e.target.value }); }} />
                  )}
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.moustache}
                      onChange={(e) => { touch(); setOut({ moustache: e.target.checked ? draft.outfit.moustache ?? "#3a2a20" : undefined }); }} />
                    kumis
                  </label>
                  {draft.outfit.moustache && (
                    <input type="color" value={draft.outfit.moustache} onChange={(e) => { touch(); setOut({ moustache: e.target.value }); }} />
                  )}
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.beard}
                      onChange={(e) => { touch(); setOut({ beard: e.target.checked ? draft.outfit.beard ?? "#3a2a20" : undefined }); }} />
                    jenggot / brewok
                  </label>
                  {draft.outfit.beard && (
                    <input type="color" value={draft.outfit.beard} onChange={(e) => { touch(); setOut({ beard: e.target.value }); }} />
                  )}
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.glasses}
                      onChange={(e) => { touch(); setOut({ glasses: e.target.checked }); }} />
                    kacamata
                  </label>
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.curly}
                      onChange={(e) => { touch(); setOut({ curly: e.target.checked ? true : undefined }); }} />
                    rambut keriting
                  </label>
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.longHair}
                      onChange={(e) => { touch(); setOut({ longHair: e.target.checked ? true : undefined, hat: e.target.checked ? "hair" : draft.outfit.hat }); }} />
                    rambut panjang
                  </label>
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.fangs}
                      onChange={(e) => { touch(); setOut({ fangs: e.target.checked ? true : undefined }); }} />
                    taring
                  </label>
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.shroud}
                      onChange={(e) => { touch(); setOut({ shroud: e.target.checked ? true : undefined, hat: e.target.checked ? null : draft.outfit.hat }); }} />
                    kain kafan (pocong)
                  </label>
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.apron}
                      onChange={(e) => { touch(); setOut({ apron: e.target.checked ? draft.outfit.apron ?? "#e8d6b3" : undefined }); }} />
                    celemek
                  </label>
                  {draft.outfit.apron && (
                    <input type="color" value={draft.outfit.apron} onChange={(e) => { touch(); setOut({ apron: e.target.value }); }} />
                  )}
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.crown}
                      onChange={(e) => { touch(); setOut({ crown: e.target.checked ? draft.outfit.crown ?? "#f2c14e" : undefined }); }} />
                    mahkota
                  </label>
                  {draft.outfit.crown && (
                    <input type="color" value={draft.outfit.crown} onChange={(e) => { touch(); setOut({ crown: e.target.value }); }} />
                  )}
                  <label className="chip" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={!!draft.outfit.shorts}
                      onChange={(e) => { touch(); setOut({ shorts: e.target.checked }); }} />
                    celana pendek
                  </label>
                </div>

                <div className="hr" />
                <div className="lbl" style={{ marginBottom: 6 }}>Preset peran</div>
                <div className="chips">
                  {Object.keys(ROLE_PRESETS).map((r) => (
                    <button key={r} className="btn sm ghost" onClick={() => applyRole(r)}>{r}</button>
                  ))}
                </div>

                <div className="hr" />
                <div className="row" style={{ marginBottom: 8 }}>
                  <div className="lbl">Suara karakter</div>
                  <span className="grow" />
                  {hasOverride ? <span className="badge draft">override aktif</span> : <span className="badge saved">ikut style</span>}
                  {hasOverride && <button className="btn sm ghost" onClick={resetVoice}>Reset suara</button>}
                </div>
                <div className="voicebox">
                  {catalog?.error && <div className="warn" style={{ marginBottom: 8 }}>Katalog suara gagal dimuat: {catalog.error}</div>}
                  {infoErr && <div className="warn" style={{ marginBottom: 8 }}>Profil suara gagal dimuat: {infoErr}</div>}
                  {info && (
                    <div className="chips" style={{ marginBottom: 10 }}>
                      <span className="chip">style {info.styleLabel || info.style}</span>
                      <span className={`chip`}>provider {info.provider}</span>
                      <span className="chip">aktor {info.actorLabel} ({info.actorKey}){info.autoActor ? " · otomatis" : ""}</span>
                      <span className="chip">suara {info.gemini.voice}</span>
                      <span className="chip">model {info.gemini.model}</span>
                    </div>
                  )}

                  <div className="grid2">
                    <Field label="Aktor dasar">
                      <select value={draft.voice?.actor ?? ""} onChange={(e) => {
                        const v = e.target.value;
                        touch();
                        patchVoice((x) => { if (v) x.actor = v; else delete x.actor; });
                      }}>
                        <option value="">
                          otomatis dari peran{info ? ` (${info.actorKey})` : ""}
                        </option>
                        {actors.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                      </select>
                    </Field>
                    <Field label="Provider TTS">
                      <select value={draft.voice?.provider ?? ""} onChange={(e) => {
                        const v = e.target.value;
                        touch();
                        patchVoice((x) => { if (v === "gemini" || v === "edge") x.provider = v; else delete x.provider; });
                      }}>
                        <option value="">ikut style ({catalog?.provider ?? "auto"})</option>
                        <option value="gemini">Gemini TTS</option>
                        <option value="edge">edge-tts</option>
                      </select>
                    </Field>
                    <Field label="Suara Gemini (preset)">
                      <select value={GEMINI_VOICES.some((g) => g.id === gv) ? gv : ""} onChange={(e) => {
                        const v = e.target.value;
                        touch();
                        patchVoice((x) => {
                          if (!x.gemini) x.gemini = {};
                          if (v) x.gemini.voice = v; else delete x.gemini.voice;
                        });
                      }}>
                        <option value="">ikut style{activeActorInfo ? ` (${activeActorInfo.voice})` : ""}</option>
                        {GEMINI_VOICES.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                        {gv && !GEMINI_VOICES.some((g) => g.id === gv) && <option value="">kustom: {gv}</option>}
                      </select>
                    </Field>
                    <Field label="ID suara Gemini (kosong = ikut style)">
                      <input type="text" value={gv} spellCheck={false} placeholder={activeActorInfo?.voice ?? "mis. id-id-podcaster-2"}
                        onChange={(e) => {
                          const v = e.target.value;
                          touch();
                          patchVoice((x) => {
                            if (!x.gemini) x.gemini = {};
                            if (v.trim()) x.gemini.voice = v; else delete x.gemini.voice;
                          });
                        }} />
                    </Field>
                    <Field label="Gaya akting Gemini (kosong = ikut style)" span>
                      <input type="text" value={draft.voice?.gemini?.style ?? ""} spellCheck={false}
                        placeholder={info?.gemini.actorStyle ? `mis. ${info.gemini.actorStyle}` : "mis. warm, lively, expressive"}
                        onChange={(e) => {
                          const v = e.target.value;
                          touch();
                          patchVoice((x) => {
                            if (!x.gemini) x.gemini = {};
                            if (v.trim()) x.gemini.style = v; else delete x.gemini.style;
                          });
                        }} />
                    </Field>
                    <Field label="Fallback edge-tts · rate %">
                      <input type="number" min={-20} max={100} step={1} value={draft.voice?.rate ?? ""}
                        placeholder={activeActorInfo ? activeActorInfo.edgeRate : "otomatis"}
                        onChange={(e) => {
                          const n = e.target.value === "" ? undefined : Number(e.target.value);
                          touch();
                          patchVoice((x) => { if (n === undefined || !Number.isFinite(n)) delete x.rate; else x.rate = n; });
                        }} />
                    </Field>
                    <Field label="Fallback edge-tts · pitch Hz">
                      <input type="number" min={-50} max={100} step={1} value={draft.voice?.pitch ?? ""}
                        placeholder={activeActorInfo ? activeActorInfo.edgePitch : "otomatis"}
                        onChange={(e) => {
                          const n = e.target.value === "" ? undefined : Number(e.target.value);
                          touch();
                          patchVoice((x) => { if (n === undefined || !Number.isFinite(n)) delete x.pitch; else x.pitch = n; });
                        }} />
                    </Field>
                  </div>
                  {info && (
                    <p className="note" style={{ margin: "8px 0 0" }}>
                      Gaya efektif ({tone}): <span className="mono">{info.gemini.effectiveStyle}</span>
                      {draft.voice?.provider === "edge" || info.provider === "edge"
                        ? ` · edge: ${info.edge.voice} ${info.edge.rate} ${info.edge.pitch}` : ""}
                    </p>
                  )}
                </div>

                <div className="voicebox">
                  <div className="row wrap" style={{ alignItems: "flex-end" }}>
                    <div style={{ width: 130 }}>
                      <Field label="Nada uji">
                        <select value={tone} onChange={(e) => { setTone(e.target.value as DialogTone); setPreviewRes(null); setPreviewErr(""); }}>
                          {TONES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                        </select>
                      </Field>
                    </div>
                    <div className="grow">
                      <Field label="Kalimat uji">
                        <input type="text" value={previewText} onChange={(e) => setPreviewText(e.target.value)}
                          placeholder="Tulis kalimat pendek untuk dicoba" />
                      </Field>
                    </div>
                    <button className="btn primary" onClick={tryVoice} disabled={previewBusy || !draft || !previewText.trim()}>
                      {previewBusy ? "Menyuarakan…" : "Coba suara"}
                    </button>
                  </div>
                  {previewErr && <div className="err" style={{ marginTop: 8 }}>{previewErr}</div>}
                  {previewRes && (
                    <div style={{ marginTop: 10 }}>
                      <audio key={previewRes.url} controls autoPlay src={previewRes.url} style={{ width: "100%" }} />
                      <div className="note" style={{ marginTop: 6 }}>
                        {previewRes.provider} · aktor {previewRes.actorLabel || previewRes.actorKey} · suara{" "}
                        <span className="mono">{previewRes.voice}</span> · {previewRes.dur.toFixed(2)} dtk · nada {previewRes.tone}
                      </div>
                      {previewRes.warn && <div className="warn" style={{ marginTop: 6 }}>{previewRes.warn}</div>}
                    </div>
                  )}
                  <p className="note" style={{ margin: "8px 0 0" }}>
                    Pratinjau memakai rantai suara yang sama dengan film (style aktif + override karakter ini, dengan
                    cache yang sama). Gemini butuh API key; tanpa itu otomatis jatuh ke edge-tts.
                  </p>
                </div>
              </div>
            </div>

            {problems.length > 0 && (
              <div className="warn" style={{ marginTop: 14 }}>
                <b>Perbaiki dulu:</b> {problems.join(" ")}
              </div>
            )}
            <div className="hr" />
            <div className="row wrap">
              <button className="btn primary" onClick={save} disabled={busy || problems.length > 0}>
                {draft.id ? "Simpan perubahan" : "Simpan ke perpustakaan"}
              </button>
              {draft.id && <button className="btn" onClick={duplicate} disabled={busy}>Duplikat</button>}
              {!draft.id && <button className="btn ghost" onClick={duplicate} disabled={busy}>Duplikat sebagai baru</button>}
              {draft.id && <button className="btn danger" onClick={remove} disabled={busy}>Hapus</button>}
              <span className="grow" />
              {msg && <span className="ok">{msg}</span>}
              {err && <span className="err">{err}</span>}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
