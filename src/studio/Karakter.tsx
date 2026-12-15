import React, { useEffect, useState } from "react";
import { ROLE_PRESETS, SKINS, SKIN_LABEL, now } from "../../templates/studio/spec";
import type { Build, CharacterSpec } from "../../templates/studio/spec";
import type { Outfit } from "../../templates/studio/toon";
import { CharacterCanvas } from "./CharacterCanvas";
import { ColorPick, Field } from "./ui";
import { idFor, parseCharacter, seedOf } from "./parse";
import type { Library } from "./api";
import { deleteDoc, saveDoc } from "./api";
import { keep } from "./keep";

const clone = (c: CharacterSpec): CharacterSpec => ({ ...c, outfit: { ...c.outfit } });

const HATS: [string, string][] = [
  ["", "tanpa topi"], ["peci", "peci"], ["cap", "topi"], ["hair", "rambut"], ["tophat", "topi tinggi"], ["bonnet", "kerudung"],
];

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

  useEffect(() => {
    if (!draft && lib.characters.length) setDraft(clone(lib.characters[0]));
  }, [draft, lib.characters]);

  const set = (patch: Partial<CharacterSpec>) => setDraft((d) => (d ? { ...d, ...patch, unsupported: patch.unsupported ?? d.unsupported } : d));
  const setOut = (patch: Partial<Outfit>) => setDraft((d) => (d ? { ...d, outfit: { ...d.outfit, ...patch } } : d));
  const touch = () => { setMsg(""); setErr(""); };

  const parse = () => {
    if (!prompt.trim()) return;
    const spec = parseCharacter(prompt, lib.characters.map((c) => c.id));
    setDraft(spec);
    setMsg("Draf dari prompt — periksa lalu simpan.");
    setErr("");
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
    setBusy(true); setErr("");
    try {
      const doc: CharacterSpec = {
        ...draft,
        outfit: { ...draft.outfit, build: draft.outfit.build ?? (draft.scale < 0.95 ? "kid" : "adult") },
        id: draft.id || idFor(draft.name, lib.characters.map((c) => c.id)),
        createdAt: draft.createdAt || now(),
      };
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

  const seed = draft?.seed ?? 1;

  return (
    <div className="cols">
      <div>
        <div className="panel">
          <h2><span className="dot" /> Dari kalimat</h2>
          <div className="pad">
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)}
              placeholder="Contoh: Ibu berbaju kebaya merah marun, rambut digelung, berkulit sawo matang" />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={parse} disabled={!prompt.trim()}>Baca prompt</button>
              <button className="btn ghost" onClick={() => { setPrompt(""); setDraft(null); setMsg(""); }}>Kosongkan</button>
            </div>
            <p className="note" style={{ margin: "8px 0 0" }}>
              Pembaca lokal: kata kunci peran, pakaian, warna, topi, kulit. Hasilnya deterministik dan bisa diedit.
            </p>
          </div>
        </div>

        <div className="panel">
          <h2><span className="dot" /> Perpustakaan · {lib.characters.length}</h2>
          <div className="list">
            {lib.characters.map((c) => (
              <button key={c.id} className={`item${draft?.id === c.id ? " on" : ""}`}
                onClick={() => { setDraft(clone(c)); setMsg(""); setErr(""); }}>
                <span className="thumb">
                  <CharacterCanvas outfit={c.outfit} seed={c.seed} width={34} height={56} />
                </span>
                <span>
                  <span className="nm">{c.name}</span>
                  <span className="mt">{c.role} · seed {c.seed}{c.scale < 0.95 ? " · anak" : ""}</span>
                </span>
              </button>
            ))}
            {!lib.characters.length && <div className="pad note">Belum ada karakter.</div>}
          </div>
        </div>
      </div>

      <div className="panel work">
        {!draft ? (
          <div className="pad note">Tulis kalimat di kiri lalu tekan <b>Baca prompt</b>, atau pilih karakter dari perpustakaan.</div>
        ) : (
          <>
            <div className="workhead">
              <div>
                <h1>{draft.name || "Karakter baru"}</h1>
                <div className="sub">{draft.id ? `public/library/characters/${draft.id}.json` : "draf belum disimpan"}</div>
              </div>
              <div className="row">
                <span className="badge" style={{ color: "#c8b39a" }}>{draft.role}</span>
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
                  {draft.outfit.batik && <span className="chip"><i className="sw" style={{ background: draft.outfit.batik }} /> batik</span>}
                </div>
                {!!draft.unsupported?.length && (
                  <div className="warn" style={{ marginTop: 10 }}>
                    <b>Belum dipahami:</b> {draft.unsupported.join(" · ")}. Bagian itu tidak digambar — sunting manual bila perlu.
                  </div>
                )}
                <p className="note" style={{ marginBottom: 0 }}>
                  Pratinjau memakai gambar yang sama dengan film (toon.ts, seed {seed}), jadi wajah dan pakaian identik di setiap naskah.
                </p>
              </div>

              <div>
                <div className="grid2">
                  <Field label="Nama"><input type="text" value={draft.name} onChange={(e) => { touch(); set({ name: e.target.value }); }} /></Field>
                  <Field label="Peran"><input type="text" value={draft.role} onChange={(e) => { touch(); set({ role: e.target.value }); }} /></Field>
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
                      setOut({ hat: v || null, cap: v === "cap" ? draft.outfit.cap ?? "#c8a35a" : draft.outfit.cap, hair: v === "hair" ? draft.outfit.hair ?? "#221d20" : draft.outfit.hair });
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
                  {draft.outfit.hat === "cap" && <ColorPick label="Warna topi" value={draft.outfit.cap ?? "#c8a35a"} onChange={(v) => { touch(); setOut({ cap: v }); }} />}
                  {draft.outfit.hat === "bonnet" && <ColorPick label="Warna kerudung" value={draft.outfit.hijab ?? "#e9cf8f"} onChange={(v) => { touch(); setOut({ hijab: v }); }} />}
                  {draft.outfit.dress && <ColorPick label="Warna gamis" value={draft.outfit.dress} onChange={(v) => { touch(); setOut({ dress: v }); }} />}
                  {draft.outfit.hat === "hair" && <ColorPick label="Warna rambut" value={draft.outfit.hair ?? "#221d20"} onChange={(v) => { touch(); setOut({ hair: v }); }} />}
                  {!["cap", "hair"].includes(draft.outfit.hat ?? "") && <ColorPick label="Warna rambut" value={draft.outfit.hair ?? "#221d20"} onChange={(v) => { touch(); setOut({ hair: v }); }} />}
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
                      onChange={(e) => { touch(); setOut({ moustache: e.target.checked ? "#3a2a20" : undefined }); }} />
                    kumis
                  </label>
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
              </div>
            </div>

            <div className="hr" />
            <div className="row wrap">
              <button className="btn primary" onClick={save} disabled={busy || !draft.name.trim()}>{draft.id ? "Simpan perubahan" : "Simpan ke perpustakaan"}</button>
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
