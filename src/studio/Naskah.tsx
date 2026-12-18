import React, { useEffect, useMemo, useState } from "react";
import { Player } from "@remotion/player";
import { StudioFilm, studioFrames } from "../../templates/studio/StudioFilm";
import { ACTIONS, CAMERAS, TONES, now, shotCountOf } from "../../templates/studio/spec";
import type {
  Action, CameraRecipe, CastEntry, DialogLine, DialogTone, FilmProps, FocusObject, LocationSpec, SceneCast, SceneFx,
  SceneSpec, ScriptSpec, SetPiece,
} from "../../templates/studio/spec";
import { Field } from "./ui";
import { idFor, parseScript } from "./parse";
import type { FilmJob, Library } from "./api";
import { deleteDoc, prepareFilm, saveDoc } from "./api";
import { keep } from "./keep";

/** audio forces/removes the score (undefined = use the library's list of synthesized scores) */
const filmFor = (script: ScriptSpec, lib: Library, audio?: string | null): FilmProps | null => {
  // every scene brings its own set and cast; `cast` stays the film-wide union used for props and dialogue
  const sceneLocs = (script.scenes ?? [])
    .map((s) => lib.locations.find((l) => l.id === s.locationId))
    .filter((l): l is LocationSpec => !!l);
  const location = lib.locations.find((l) => l.id === script.locationId) ?? sceneLocs[0] ?? lib.locations[0];
  if (!location) return null;
  const ids = new Set(script.cast.map((c) => c.characterId));
  for (const s of script.scenes ?? []) for (const c of s.cast) ids.add(c.characterId);
  const characters = lib.characters.filter((c) => ids.has(c.id));
  const locations = [location, ...lib.locations.filter((l) => l.id !== location.id && sceneLocs.some((s) => s.id === l.id))];
  const a = audio !== undefined ? audio : script.id && lib.audio?.includes(script.id) ? `library/audio/${script.id}.wav` : null;
  return { location, locations, characters, script, ...(a ? { audio: a } : {}) };
};

/** the shots a character plays; old documents only name one action */
const actsOf = (c: CastEntry): Action[] =>
  c.actions && c.actions.length ? c.actions : [c.action];

export const Naskah: React.FC<{ lib: Library; reload: () => Promise<void> }> = ({ lib, reload }) => {
  const [draftState, setDraftState] = useState<ScriptSpec | null>(keep.naskah);
  const setDraft: React.Dispatch<React.SetStateAction<ScriptSpec | null>> = (v) => setDraftState((prev) => {
    const next = typeof v === "function" ? (v as (p: ScriptSpec | null) => ScriptSpec | null)(prev) : v;
    keep.naskah = next;
    return next;
  });
  const draft = draftState;
  const [prompt, setPrompt] = useState("Pak Budi melambai, Joko berlari ke arahnya di sawah saat senja");
  const [shown, setShown] = useState<FilmProps | null>(() => (keep.naskah ? filmFor(keep.naskah, lib) : null));
  const [jobState, setJobState] = useState<FilmJob | null>(keep.job);
  const setJob: React.Dispatch<React.SetStateAction<FilmJob | null>> = (v) => setJobState((prev) => {
    const next = typeof v === "function" ? (v as (p: FilmJob | null) => FilmJob | null)(prev) : v;
    keep.job = next;
    return next;
  });
  const job = jobState;
  const [missing, setMissing] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (draft) return;
    if (lib.scripts.length) {
      const s = { ...lib.scripts[0], cast: lib.scripts[0].cast.map((c) => ({ ...c, at: [...c.at] as [number, number] })) };
      setDraft(s);
      setShown(filmFor(s, lib));
    } else if (lib.locations.length) {
      setDraft({
        id: "", title: "Naskah baru", prompt: "", locationId: lib.locations[0].id,
        cast: [], seconds: 12, createdAt: "",
      });
    }
  }, [draft, lib]);

  const film = useMemo(() => (shown ? shown : draft ? filmFor(draft, lib) : null), [shown, draft, lib]);

  const set = (patch: Partial<ScriptSpec>) => { setMsg(""); setErr(""); setDraft((d) => (d ? { ...d, ...patch } : d)); };
  const setCast = (i: number, patch: Partial<CastEntry>) => {
    setMsg(""); setErr("");
    setDraft((d) => (d ? { ...d, cast: d.cast.map((c, j) => (j === i ? { ...c, ...patch } : c)) } : d));
  };
  const setAct = (i: number, shot: number, a: Action) => {
    const c = draft?.cast[i];
    if (!c) return;
    const acts = actsOf(c);
    const next = [...acts];
    next[shot] = a;
    setCast(i, { actions: next, action: shot === 0 ? a : c.action });
  };
  /** add or remove one shot from every player's action list (a long film shows one action per shot) */
  const setShots = (n: number) => {
    if (!draft) return;
    setMsg(""); setErr("");
    setDraft((d) => d ? {
      ...d,
      cast: d.cast.map((c) => {
        const a = actsOf(c);
        const list = n > a.length ? [...a, ...Array.from({ length: n - a.length }, () => a[a.length - 1] ?? c.action)] : a.slice(0, n);
        return { ...c, actions: list, action: list[0] };
      }),
    } : d);
  };
  const lapak = draft?.set?.find((s) => s.kind === "lapak-ayam");
  const setLapak = (on: boolean) => {
    if (!draft) return;
    const rest = (draft.set ?? []).filter((s) => s.kind !== "lapak-ayam");
    const knockAt = Math.round((draft.seconds / 3 + 1.9) * 10) / 10;
    set({ set: on ? [...rest, { kind: "lapak-ayam", characterId: draft.cast[0]?.characterId, knockAt }] : rest });
  };
  const patchLapak = (p: Partial<SetPiece>) =>
    set({ set: (draft?.set ?? []).map((s) => (s.kind === "lapak-ayam" ? { ...s, ...p } : s)) });
  const twist = draft?.twist;
  const setTwist = (on: boolean) => {
    if (!draft) return;
    setMsg(""); setErr("");
    if (!on) {
      setDraft((d) => { if (!d) return d; const next = { ...d }; delete next.twist; return next; });
      return;
    }
    setDraft((d) => (d ? { ...d, twist: { characterId: d.cast[0]?.characterId ?? "", action: "menawarkan", at: Math.round(d.seconds * 0.75 * 10) / 10 } } : d));
  };
  const patchTwist = (p: Partial<NonNullable<ScriptSpec["twist"]>>) =>
    setDraft((d) => (d && d.twist ? { ...d, twist: { ...d.twist, ...p } } : d));
  const dialog = draft?.dialog ?? [];
  // rows stay in editing order while typing a time; `save` trims, clamps and sorts them for the file
  const putDialog = (lines: DialogLine[]) => setDraft((d) => (d ? { ...d, dialog: lines } : d));
  const addLine = () => {
    if (!draft?.cast.length) return;
    setMsg(""); setErr("");
    const last = dialog.length ? Math.max(...dialog.map((l) => l.at)) : 0;
    const at = Math.min(draft.seconds - 0.8, Math.round((last + (dialog.length ? 2.2 : 0.3)) * 10) / 10);
    putDialog([...dialog, { characterId: draft.cast[0].characterId, at, text: "", tone: "biasa" }]);
  };
  const patchLine = (i: number, p: Partial<DialogLine>) => {
    setMsg(""); setErr("");
    putDialog(dialog.map((l, j) => {
      if (j !== i) return l;
      const next = { ...l, ...p };
      if ("text" in p) delete next.dur;      // edited text invalidates the measured caption length until re-score
      return next;
    }));
  };
  const dropLine = (i: number) => { setMsg(""); setErr(""); putDialog(dialog.filter((_, j) => j !== i)); };
  const addCast = () => {
    const used = new Set(draft?.cast.map((c) => c.characterId));
    const next = lib.characters.find((c) => !used.has(c.id)) ?? lib.characters[0];
    if (!next) { setErr("Belum ada karakter di perpustakaan."); return; }
    set({ cast: [...(draft?.cast ?? []), { characterId: next.id, action: "berdiri", at: [draft?.cast.length ? 1.4 : -1.0, 1.2], facing: 1 }] });
  };
  const dropCast = (i: number) => set({ cast: (draft?.cast ?? []).filter((_, j) => j !== i) });

  // ---- multi-location storyboard editing: one scene = one shot on its own set with its own cast ----
  const scenes = draft?.scenes ?? [];
  const syncCastFromScenes = (d: ScriptSpec, next: SceneSpec[]): CastEntry[] => {
    const ids: string[] = [];
    for (const s of next) for (const c of s.cast) if (!ids.includes(c.characterId)) ids.push(c.characterId);
    const all = next.flatMap((s) => s.cast);
    return ids.map((id) => d.cast.find((c) => c.characterId === id) ?? {
      characterId: id, action: all.find((c) => c.characterId === id)?.action ?? "berdiri", at: [0, 0], facing: 1,
    });
  };
  /** write the scene list back: the film length follows the scenes (their sum), and the old locked frame list is
   *  dropped so the scorer re-reads the new scene seconds */
  const patchScenes = (next: SceneSpec[]) => {
    setMsg(""); setErr("");
    setDraft((d) => {
      if (!d) return d;
      const total = Math.round(next.reduce((a, s) => a + Math.max(0.5, Number.isFinite(s.seconds) ? s.seconds : 0.5), 0) * 10) / 10;
      const { shots: _lock, ...rest } = d;
      return { ...rest, scenes: next, seconds: Math.max(1, total), cast: syncCastFromScenes(d, next), locationId: next[0]?.locationId ?? d.locationId };
    });
  };
  const startScenes = () => {
    if (!draft) return;
    const cast: SceneCast[] = draft.cast.map((c) => ({
      characterId: c.characterId, action: actsOf(c)[0] ?? c.action, at: [...c.at] as [number, number], facing: c.facing,
    }));
    patchScenes([{ id: "adegan-1", title: "Adegan 1", locationId: draft.locationId, seconds: draft.seconds, camera: "auto", cast }]);
  };
  const addScene = () => {
    if (!draft) return;
    const prev = scenes[scenes.length - 1];
    const loc = prev?.locationId ?? draft.locationId ?? lib.locations[0]?.id ?? "";
    const ch = lib.characters.find((c) => c.id === (prev?.cast[0]?.characterId ?? draft.cast[0]?.characterId)) ?? lib.characters[0];
    const cast: SceneCast[] = ch ? [{ characterId: ch.id, action: "berdiri", at: [0, 1], facing: 1 }] : [];
    patchScenes([...scenes, { id: `adegan-${scenes.length + 1}`, title: `Adegan ${scenes.length + 1}`, locationId: loc, seconds: 4, camera: "auto", cast }]);
  };
  const patchScene = (i: number, p: Partial<SceneSpec>) => patchScenes(scenes.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const dropScene = (i: number) => patchScenes(scenes.filter((_, j) => j !== i));
  const moveScene = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= scenes.length) return;
    const next = [...scenes];
    [next[i], next[j]] = [next[j], next[i]];
    patchScenes(next);
  };
  const patchSceneCast = (i: number, ci: number, p: Partial<SceneCast>) =>
    patchScene(i, { cast: scenes[i].cast.map((c, j) => (j === ci ? { ...c, ...p } : c)) });
  const addSceneCast = (i: number) => {
    const s = scenes[i];
    const used = new Set(s.cast.map((c) => c.characterId));
    const ch = lib.characters.find((c) => !used.has(c.id)) ?? lib.characters[0];
    if (!ch) { setErr("Belum ada karakter di perpustakaan."); return; }
    patchScene(i, { cast: [...s.cast, { characterId: ch.id, action: "berdiri", at: [0.5 + 0.7 * s.cast.length, 1.1], facing: 1 }] });
  };
  const dropSceneCast = (i: number, ci: number) => patchScene(i, { cast: scenes[i].cast.filter((_, j) => j !== ci) });
  const patchSceneFx = (i: number, fi: number, p: Partial<SceneFx>) =>
    patchScene(i, { fx: (scenes[i].fx ?? []).map((f, j) => (j === fi ? { ...f, ...p } : f)) });
  const addSceneFx = (i: number) => patchScene(i, { fx: [...(scenes[i].fx ?? []), { kind: "ciprat", at: 0.5, side: 1 }] });
  const addPoofFx = (i: number) => patchScene(i, { fx: [...(scenes[i].fx ?? []), { kind: "poof", at: 1.2 }] });
  const dropSceneFx = (i: number, fi: number) => patchScene(i, { fx: (scenes[i].fx ?? []).filter((_, j) => j !== fi) });

  const parse = () => {
    if (!prompt.trim()) return;
    const { script, missing: miss } = parseScript(prompt, lib.characters, lib.locations);
    setDraft({ ...script, id: "", createdAt: "" });
    setShown(filmFor(script, lib));
    setMissing(miss);
    setMsg("Draf dari prompt — periksa pemain, lokasi, dan durasi.");
    setErr("");
    setJob(null);
  };

  const refresh = () => {
    if (!draft) return;
    const f = filmFor(draft, lib);
    if (!f) { setErr("Nama lokasi tidak ditemukan di perpustakaan."); return; }
    setShown(f);
    setMsg("");
  };

  const save = async () => {
    if (!draft) return;
    const { dialog: rawDialog, shots: _oldShots, scenes: rawScenes, ...rest } = draft;
    const cleanScenes: SceneSpec[] | null = rawScenes?.length ? rawScenes.map((s, i) => ({
      id: s.id || `adegan-${i + 1}`,
      title: s.title.trim() || `Adegan ${i + 1}`,
      locationId: s.locationId,
      seconds: Math.max(0.5, Number.isFinite(s.seconds) ? s.seconds : 1),
      camera: s.camera ?? "auto",
      ...(s.camera === "zoom" && s.focusObject ? { focusObject: s.focusObject } : {}),
      ...(s.focusCharacterId ? { focusCharacterId: s.focusCharacterId } : {}),
      cast: (s.cast ?? []).map((c) => ({
        characterId: c.characterId, action: c.action, at: [Number(c.at[0]) || 0, Number(c.at[1]) || 0] as [number, number], facing: c.facing,
        ...(c.to ? { to: [Number(c.to[0]) || 0, Number(c.to[1]) || 0] as [number, number] } : {}),
        ...(typeof c.enter === "number" && Number.isFinite(c.enter) ? { enter: c.enter } : {}),
        ...(typeof c.leave === "number" && Number.isFinite(c.leave) ? { leave: c.leave } : {}),
        ...(c.prop ? { prop: c.prop } : {}),
      })),
      ...(s.fx?.length ? { fx: s.fx.map((f) => ({ kind: f.kind, at: Number(f.at) || 0, ...(f.side !== undefined ? { side: f.side } : {}), ...(f.x !== undefined ? { x: f.x } : {}), ...(f.z !== undefined ? { z: f.z } : {}) })) } : {}),
      ...(s.note?.trim() ? { note: s.note.trim() } : {}),
    })) : null;
    const total = cleanScenes ? Math.round(cleanScenes.reduce((a, s) => a + s.seconds, 0) * 10) / 10 : draft.seconds;
    const primaryLoc = cleanScenes ? cleanScenes[0].locationId : draft.locationId;
    if (!lib.locations.some((l) => l.id === primaryLoc)) { setErr("Pilih lokasi yang ada di perpustakaan."); return; }
    setBusy(true); setErr("");
    try {
      const dialog = (rawDialog ?? [])
        .filter((l) => l.text.trim())
        .map((l) => ({
          characterId: l.characterId,
          at: Math.round(Math.max(0, Math.min(total - 0.1, Number.isFinite(l.at) ? l.at : 0)) * 100) / 100,
          text: l.text.trim(),
          tone: l.tone ?? "biasa",
          ...(typeof l.tempo === "number" && l.tempo !== 1 ? { tempo: l.tempo } : {}),
        }))
        .sort((a, b) => a.at - b.at);
      const doc: ScriptSpec = {
        ...rest,
        ...(cleanScenes ? { scenes: cleanScenes } : {}),
        ...(dialog.length ? { dialog } : {}),
        locationId: primaryLoc,
        seconds: total,
        title: draft.title.trim() || "Naskah tanpa judul",
        id: draft.id || idFor(draft.title, lib.scripts.map((s) => s.id)),
        createdAt: draft.createdAt || now(),
      };
      await saveDoc("scripts", doc);
      await reload();
      setDraft(doc);
      setShown(filmFor(doc, lib, null));
      const j = await prepareFilm(doc.id);
      setJob(j);
      // the score run writes each spoken line's measured length back into the script JSON: pick it up so the
      // preview's captions follow the real voices right away
      const scored = j.script ?? doc;
      setDraft((d) => (d && d.id === doc.id ? { ...d, dialog: scored.dialog } : d));
      setShown(filmFor(scored, lib, j.audio ?? null));
      await reload();
      setMsg(`Tersimpan: public/library/scripts/${doc.id}.json`);
      setMissing([]);
    } catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
    setBusy(false);
  };

  const remove = async () => {
    if (!draft?.id) return;
    if (!confirm(`Hapus naskah "${draft.title}"?`)) return;
    setBusy(true);
    try {
      await deleteDoc("scripts", draft.id);
      await reload();
      setDraft(null); setShown(null); setJob(null);
      setMsg("Naskah dihapus.");
    } catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
    setBusy(false);
  };

  const copy = async () => {
    if (!job) return;
    try { await navigator.clipboard.writeText(job.command); setMsg("Perintah render disalin."); }
    catch { setErr("Tidak bisa menyalin otomatis — pilih teks perintahnya manual."); }
  };

  const locName = (id: string) => lib.locations.find((l) => l.id === id)?.name ?? "—";
  const castName = (id: string) => lib.characters.find((c) => c.id === id)?.name ?? id;

  return (
    <div className="cols" style={{ gridTemplateColumns: "minmax(0, 1fr) 340px" }}>
      <div>
        <div className="panel">
          <h2><span className="dot" /> Dari kalimat</h2>
          <div className="pad">
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)}
              placeholder="Contoh: Bima tidur di kamar, kamera dari atas, 6 detik, lalu zoom ke jam dinding 3 detik, lalu Bima berlari di gang, kamera dari depan, 10 detik, total 60 detik" />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={parse} disabled={!prompt.trim()}>Baca prompt</button>
              <button className="btn ghost" onClick={refresh} disabled={!draft}>Pratinjau</button>
            </div>
            <p className="note" style={{ margin: "8px 0 0" }}>
              Parser mencari nama karakter, aksi (termasuk tidur, bangun, panik, mandi, berpakaian, berlari, tertunduk),
              lokasi, kamera (dari atas, zoom, dari depan, dekat, sedang, lebar), durasi, dan lapak ayam. Satu klausa yang
              menyebut tempat (kamar, gang, gerbang sekolah, …) membuka adegan baru; klausa berikutnya tanpa tempat ikut
              adegan itu. Di dalam satu lokasi, urutan kejadian (datang → usil → marah) dipetakan ke tiga shot; kata
              seperti "diskon" / "setengah harga" / "obral" memicu plot twist komedi di shot terakhir.
            </p>
            {!!missing.length && <div className="warn" style={{ marginTop: 10 }}><b>Perlu dilengkapi:</b> {missing.join(" · ")}</div>}
          </div>
        </div>

        <div className="panel work">
          {!draft ? (
            <div className="note">Baca prompt atau pilih naskah dari daftar.</div>
          ) : (
            <>
              <div className="workhead">
                <div>
                  <h1>{draft.title || "Naskah baru"}</h1>
                  <div className="sub">
                    {draft.id ? `public/library/scripts/${draft.id}.json` : "draf belum disimpan"} · {locName(draft.locationId)}
                  </div>
                </div>
                <div className="row">
                  {draft.id ? <span className="badge saved">tersimpan</span> : <span className="badge draft">draf</span>}
                </div>
              </div>

              <div className="grid2">
                <Field label="Judul" span><input type="text" value={draft.title} onChange={(e) => set({ title: e.target.value })} /></Field>
                <Field label={scenes.length ? "Lokasi utama (adegan 1)" : "Lokasi"}>
                  <select value={draft.locationId} disabled={scenes.length > 0}
                    onChange={(e) => { set({ locationId: e.target.value }); setShown(null); }}>
                    {lib.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </Field>
                <Field label={scenes.length ? "Durasi total (dari adegan)" : "Durasi"}>
                  {scenes.length ? (
                    <input type="text" readOnly value={`${draft.seconds} detik · ${scenes.length} adegan · ${Math.round(draft.seconds * 30)} frame`} />
                  ) : (
                    <select value={draft.seconds} onChange={(e) => { set({ seconds: Number(e.target.value) }); setShown(null); }}>
                      {[12, 15, 18, 24, 30, 36, 45, 60].map((s) => (
                        <option key={s} value={s}>{s} detik · {s * 30} frame · {shotCountOf(s)} shot</option>
                      ))}
                    </select>
                  )}
                </Field>
              </div>
              <p className="note" style={{ margin: "8px 0 0" }}>
                {scenes.length
                  ? "Mode multi-lokasi: satu adegan = satu shot di lokasinya sendiri, dan durasi film adalah jumlah durasi adegan. Adegan boleh tanpa pemain (mis. zoom jam dinding)."
                  : "Durasi dibagi rata ke shot: film pendek (≤18 detik) memakai resep wide → medium → close+crane, film panjang bergantian wide / medium / close. Tiap pemain memainkan satu aksi per shot."}
              </p>

              <div className="hr" />
              <div className="row" style={{ marginBottom: 8 }}>
                <div className="lbl">Adegan film · {scenes.length}</div>
                <span className="grow" />
                {!scenes.length ? (
                  <button className="btn sm" onClick={startScenes} disabled={!lib.locations.length}>Jadikan multi-lokasi</button>
                ) : (
                  <button className="btn sm" onClick={addScene} disabled={!lib.locations.length}>Tambah adegan</button>
                )}
              </div>
              {!scenes.length && (
                <div className="note">
                  Film satu lokasi memakai daftar pemain di bawah. Tekan "Jadikan multi-lokasi" untuk memecah film menjadi
                  adegan-adegan yang masing-masing punya lokasi, kamera, dan pemain sendiri.
                </div>
              )}
              {scenes.map((sc, si) => {
                const scast = sc.cast ?? [];
                return (
                  <div key={si} style={{ border: "2px solid #d9c7a3", borderRadius: 14, padding: 10, marginBottom: 10, background: "#fffaf0" }}>
                    <div className="castline">
                      <b style={{ minWidth: 24 }}>#{si + 1}</b>
                      <input type="text" value={sc.title} placeholder="judul adegan" style={{ flex: 1, minWidth: 80 }}
                        onChange={(e) => patchScene(si, { title: e.target.value })} />
                      <select value={sc.locationId} title="lokasi adegan" onChange={(e) => patchScene(si, { locationId: e.target.value })}>
                        {lib.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </select>
                      <input type="number" step={0.1} min={0.5} value={sc.seconds} title="durasi adegan (detik)" style={{ width: 62 }}
                        onChange={(e) => patchScene(si, { seconds: Number(e.target.value) })} />
                      <button className="btn sm" onClick={() => moveScene(si, -1)} disabled={si === 0} title="naikkan adegan">↑</button>
                      <button className="btn sm" onClick={() => moveScene(si, 1)} disabled={si === scenes.length - 1} title="turunkan adegan">↓</button>
                      <button className="btn rm danger" onClick={() => dropScene(si)} title="hapus adegan">×</button>
                    </div>
                    <div className="castline" style={{ marginTop: 6 }}>
                      <span className="lbl">Kamera</span>
                      <select value={sc.camera} title="resep kamera" onChange={(e) => patchScene(si, { camera: e.target.value as CameraRecipe })}>
                        {CAMERAS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                      </select>
                      {sc.camera === "zoom" && (
                        <select value={sc.focusObject ?? ""} title="objek fokus zoom"
                          onChange={(e) => patchScene(si, { focusObject: (e.target.value || undefined) as FocusObject | undefined })}>
                          <option value="">bawaan set</option>
                          <option value="jam">jam dinding</option>
                          <option value="gerbang">gerbang</option>
                          <option value="sofa">sofa</option>
                        </select>
                      )}
                      <select value={sc.focusCharacterId ?? ""} title="karakter yang diikuti kamera"
                        onChange={(e) => patchScene(si, { focusCharacterId: e.target.value || undefined })}>
                        <option value="">fokus: pemain pertama</option>
                        {scast.map((c) => <option key={c.characterId} value={c.characterId}>{castName(c.characterId)}</option>)}
                      </select>
                    </div>
                    <div style={{ marginTop: 6 }}>
                      {scast.map((c, ci) => (
                        <div key={`${c.characterId}-${ci}`} style={{ marginBottom: 6 }}>
                          <div className="castline">
                            <select value={c.characterId} title="pemain adegan" onChange={(e) => patchSceneCast(si, ci, { characterId: e.target.value })}>
                              {lib.characters.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
                            </select>
                            <select value={c.action} title="aksi di adegan ini" onChange={(e) => patchSceneCast(si, ci, { action: e.target.value as Action })}>
                              {ACTIONS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                            </select>
                            <select value={c.facing} title="arah hadap" onChange={(e) => patchSceneCast(si, ci, { facing: Number(e.target.value) as 1 | -1 })}>
                              <option value={1}>kanan</option>
                              <option value={-1}>kiri</option>
                            </select>
                            <button className="btn rm danger" onClick={() => dropSceneCast(si, ci)} title="hapus dari adegan">×</button>
                          </div>
                          <div className="castline" style={{ marginTop: 4 }}>
                            <span className="lbl">x</span>
                            <input className="x" type="number" step={0.1} value={c.at[0]} title="posisi x awal (meter)"
                              onChange={(e) => patchSceneCast(si, ci, { at: [Number(e.target.value), c.at[1]] })} />
                            <span className="lbl">z</span>
                            <input className="x" type="number" step={0.1} value={c.at[1]} title="posisi z awal (meter)"
                              onChange={(e) => patchSceneCast(si, ci, { at: [c.at[0], Number(e.target.value)] })} />
                            <label className="chip" style={{ cursor: "pointer" }}>
                              <input type="checkbox" checked={!!c.to}
                                onChange={(e) => patchSceneCast(si, ci, e.target.checked ? { to: [c.at[0], c.at[1] + 5] } : { to: undefined })} />
                              bergerak ke
                            </label>
                            {c.to && (
                              <>
                                <input className="x" type="number" step={0.1} value={c.to[0]} title="x akhir"
                                  onChange={(e) => patchSceneCast(si, ci, { to: [Number(e.target.value), c.to![1]] })} />
                                <input className="x" type="number" step={0.1} value={c.to[1]} title="z akhir"
                                  onChange={(e) => patchSceneCast(si, ci, { to: [c.to![0], Number(e.target.value)] })} />
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                      <div className="row wrap">
                        <button className="btn sm" onClick={() => addSceneCast(si)} disabled={!lib.characters.length}>Tambah pemain adegan</button>
                        <button className="btn sm" onClick={() => addSceneFx(si)}>Tambah efek ciprat air</button>
                        <button className="btn sm" onClick={() => addPoofFx(si)}>Tambah asap hantu</button>
                      </div>
                      {(sc.fx ?? []).map((f, fi) => (
                        <div className="castline" key={fi} style={{ marginTop: 6 }}>
                          <span className="lbl">{f.kind === "poof" ? "asap pada" : "ciprat air pada"}</span>
                          <input type="number" step={0.1} min={0} value={f.at} style={{ width: 62 }} title="detik (lokal adegan)"
                            onChange={(e) => patchSceneFx(si, fi, { at: Number(e.target.value) })} />
                          <span className="lbl">detik</span>
                          {f.kind === "ciprat" ? (
                            <>
                              <span className="lbl">· dari</span>
                              <select value={f.side ?? 1} title="arah cipratan" onChange={(e) => patchSceneFx(si, fi, { side: Number(e.target.value) as 1 | -1 })}>
                                <option value={1}>kanan</option>
                                <option value={-1}>kiri</option>
                              </select>
                            </>
                          ) : (
                            <>
                              <span className="lbl">x</span>
                              <input className="x" type="number" step={0.1} value={f.x ?? 0} title="posisi x asap"
                                onChange={(e) => patchSceneFx(si, fi, { x: Number(e.target.value) })} />
                              <span className="lbl">z</span>
                              <input className="x" type="number" step={0.1} value={f.z ?? -2} title="posisi z asap"
                                onChange={(e) => patchSceneFx(si, fi, { z: Number(e.target.value) })} />
                            </>
                          )}
                          <button className="btn rm danger" onClick={() => dropSceneFx(si, fi)} title="hapus efek">×</button>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}

              {!scenes.length && (<>
              <div className="hr" />
              <div className="row" style={{ marginBottom: 8 }}>
                <div className="lbl">Pemain · {draft.cast.length}</div>
                <span className="grow" />
                <button className="btn sm" onClick={addCast} disabled={!lib.characters.length}>Tambah pemain</button>
              </div>

              <div className="cast">
                {draft.cast.map((c, i) => (
                  <div className="castrow" key={`${c.characterId}-${i}`}>
                    <div className="castline">
                      <select value={c.characterId} onChange={(e) => setCast(i, { characterId: e.target.value })}>
                        {lib.characters.map((ch) => <option key={ch.id} value={ch.id}>{ch.name}</option>)}
                      </select>
                      <input className="x" type="number" step={0.1} value={c.at[0]} title="posisi x (meter)" placeholder="x"
                        onChange={(e) => setCast(i, { at: [Number(e.target.value), c.at[1]] })} />
                      <input className="x" type="number" step={0.1} value={c.at[1]} title="posisi z (meter)" placeholder="z"
                        onChange={(e) => setCast(i, { at: [c.at[0], Number(e.target.value)] })} />
                      <select value={c.facing} title="arah hadap" onChange={(e) => setCast(i, { facing: Number(e.target.value) as 1 | -1 })}>
                        <option value={1}>kanan</option>
                        <option value={-1}>kiri</option>
                      </select>
                      <button className="btn rm danger" onClick={() => dropCast(i)} title="hapus pemain">×</button>
                    </div>
                    <div className="castacts">
                      <span className="lbl">Aksi shot</span>
                      {actsOf(c).map((_, s) => (
                        <select key={s} value={actsOf(c)[s] ?? c.action} title={`shot ${s + 1}`} onChange={(e) => setAct(i, s, e.target.value as Action)}>
                          {ACTIONS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                        </select>
                      ))}
                    </div>
                  </div>
                ))}
                {!draft.cast.length && <div className="note">Belum ada pemain — set kosong tanpa orang.</div>}
              </div>
              <div className="note" style={{ marginTop: 8 }}>
                x, z adalah titik pijak di set (meter). Kamera mengikuti sebaran pemain, jadi jarak antar pemain menentukan framing.
              </div>

              <div className="hr" />
              <div className="row wrap">
                <label className="chip" style={{ cursor: "pointer" }}>
                  <input type="checkbox" checked={!!lapak} onChange={(e) => setLapak(e.target.checked)} />
                  lapak ayam
                </label>
                {lapak && (
                  <>
                    <select value={lapak.characterId ?? ""} title="penjual di belakang lapak"
                      onChange={(e) => patchLapak({ characterId: e.target.value || undefined })}>
                      <option value="">di depan pemain pertama</option>
                      {draft.cast.map((c) => (
                        <option key={c.characterId} value={c.characterId}>{castName(c.characterId)}</option>
                      ))}
                    </select>
                    <label className="chip" style={{ cursor: "pointer" }}>
                      <input type="checkbox" checked={lapak.knockAt !== undefined}
                        onChange={(e) => patchLapak({ knockAt: e.target.checked ? Math.round((draft.seconds / 3 + 1.9) * 10) / 10 : undefined })} />
                      barang berantakan
                    </label>
                    {lapak.knockAt !== undefined && (
                      <label className="chip">
                        pada <input type="number" step={0.1} style={{ width: 64 }} value={lapak.knockAt}
                          onChange={(e) => patchLapak({ knockAt: Number(e.target.value) })} /> detik
                      </label>
                    )}
                  </>
                )}
              </div>
              <p className="note" style={{ marginBottom: 0 }}>
                Lapak berdiri di tempat penjual saat adegan berlangsung. "Barang berantakan" menumpahkan isi baskom pada
                detik itu (bawaan: 1,9 detik setelah shot kedua mulai, jadi semua orang sempat kaget).
              </p>
              </>)}

              <div className="hr" />
              <div className="row wrap">
                <label className="chip" style={{ cursor: "pointer" }}>
                  <input type="checkbox" checked={!!twist} onChange={(e) => setTwist(e.target.checked)} />
                  plot twist komedi
                </label>
                {twist && (
                  <>
                    <select value={twist.characterId} title="siapa yang berubah"
                      onChange={(e) => patchTwist({ characterId: e.target.value })}>
                      {draft.cast.map((c) => (
                        <option key={c.characterId} value={c.characterId}>{castName(c.characterId)}</option>
                      ))}
                    </select>
                    <select value={twist.action} title="aksi setelah berbalik"
                      onChange={(e) => patchTwist({ action: e.target.value as Action })}>
                      {ACTIONS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                    </select>
                    <label className="chip">
                      mulai <input type="number" step={0.1} min={0.5} max={draft.seconds - 0.3} style={{ width: 64 }} value={twist.at}
                        onChange={(e) => patchTwist({ at: Number(e.target.value) })} /> detik
                    </label>
                  </>
                )}
              </div>
              <p className="note" style={{ marginBottom: 0 }}>
                Plot twist: mulai detik itu karakter terpilih mengganti aksinya di shot terakhir (mis. Bu Dwi marah → menawarkan
                ayam yang jatuh setengah harga). Skor komedi otomatis berbalik di detik yang sama (swell → ka-ching → jingle).
              </p>

              <div className="hr" />
              <div className="row" style={{ marginBottom: 8 }}>
                <div className="lbl">Dialog · {dialog.length} baris</div>
                <span className="grow" />
                <button className="btn sm" onClick={addLine} disabled={!draft.cast.length}>Tambah baris</button>
              </div>
              {dialog.length ? (
                <div className="cast">
                  {dialog.map((l, i) => (
                    <div className="castrow" key={i}>
                      <div className="dlgrow">
                        <select value={l.characterId} title="siapa yang bicara" onChange={(e) => patchLine(i, { characterId: e.target.value })}>
                          {draft.cast.some((c) => c.characterId === l.characterId)
                            ? draft.cast.map((c) => <option key={c.characterId} value={c.characterId}>{castName(c.characterId)}</option>)
                            : <option value={l.characterId}>{castName(l.characterId)}</option>}
                        </select>
                        <input type="number" step={0.1} min={0} max={draft.seconds} value={l.at} title="mulai (detik)"
                          onChange={(e) => patchLine(i, { at: Number(e.target.value) })} />
                        <select value={l.tone ?? "biasa"} title="gaya bicara" onChange={(e) => patchLine(i, { tone: e.target.value as DialogTone })}>
                          {TONES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                        </select>
                        <button className="btn rm danger" onClick={() => dropLine(i)} title="hapus baris">×</button>
                      </div>
                      <input className="dlgtext" type="text" value={l.text} placeholder="tulis kalimat lucunya..."
                        onChange={(e) => patchLine(i, { text: e.target.value })} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="note">Belum ada dialog — film hanya berisi skor + SFX.</div>
              )}
              <p className="note" style={{ marginBottom: 0 }}>
                Tiap baris disulihkan jadi suara oleh <code>templates/audio/studio_score.py</code>. Kalau{" "}
                <code>GEMINI_API_KEY</code> ada di <code>.env.local</code>, dipakai Google Gemini TTS: tiap karakter punya
                suara Indonesia sendiri (Bu Dwi hangat, Bu Susi muda dan cerah, Joko anak nakal hasil voice design) plus
                arahan gaya bicara sesuai tone. Tanpa kunci itu — atau dengan <code>STUDIO_TTS=edge</code> — otomatis jatuh
                ke edge-tts. Hasil sintesis di-cache di <code>public/library/audio/voice/</code>. Musik mengecil otomatis
                saat dialog, dan tiap kalimat tampil sebagai teks di bawah gambar selama suaranya berbunyi; setelah
                "Simpan & siapkan render" panjang tiap baris diukur dan captions mengikuti suara aslinya. Geser kolom detik
                untuk mengatur jeda.
              </p>

              <div className="hr" />
              <div className="row wrap">
                <button className="btn primary" onClick={save} disabled={busy}>Simpan & siapkan render</button>
                {draft.id && <button className="btn danger" onClick={remove} disabled={busy}>Hapus</button>}
                <span className="grow" />
                {msg && <span className="ok">{msg}</span>}
                {err && <span className="err">{err}</span>}
              </div>
            </>
          )}
        </div>

        {job && (
          <div className="panel">
            <h2><span className="dot" /> Perintah render</h2>
            <div className="pad">
              <code className="cmd">{job.command}</code>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn" onClick={copy}>Salin perintah</button>
                <span className="note">props: {job.propsFile} · {job.frames} frame · output {job.outFile}</span>
              </div>
              {job.scoreError ? (
                <div className="warn" style={{ marginTop: 10 }}><b>Skor gagal dibuat:</b> {job.scoreError}</div>
              ) : job.audio ? (
                <p className="note" style={{ marginBottom: 0 }}>
                  Audio: public/{job.audio} — skor komedi + SFX disintesis offline dari naskah ini, ditambah dialog bersuara
                  (Gemini TTS / edge-tts) dan teks di layar; semuanya tertanam di MP4. Perintah di atas menjalankan
                  <code>templates/audio/studio_score.py</code> lebih dulu.
                </p>
              ) : (
                <p className="note" style={{ marginBottom: 0 }}>
                  Belum ada trek audio untuk naskah ini. Simpan ulang untuk membuat skor komedi, atau jalankan perintah render
                  (skor dibuat otomatis oleh <code>scripts/studio_render.mjs</code>).
                </p>
              )}
            </div>
          </div>
        )}

        <div className="panel">
          <h2><span className="dot" /> Naskah · {lib.scripts.length}</h2>
          <div className="list">
            {lib.scripts.map((s) => (
              <button key={s.id} className={`item${draft?.id === s.id ? " on" : ""}`}
                onClick={() => {
                  const c = { ...s, cast: s.cast.map((e) => ({ ...e, at: [...e.at] as [number, number] })) };
                  setDraft(c); setShown(filmFor(c, lib)); setJob(null); setMsg(""); setErr("");
                }}>
                <span className="thumb" style={{ alignItems: "center", fontSize: 14, fontWeight: 700, color: "#4a2f18" }}>N</span>
                <span>
                  <span className="nm">{s.title}</span>
                  <span className="mt">{s.seconds}s · {s.scenes?.length ? `${s.scenes.length} adegan` : `${s.cast.length} pemain`} · {locName(s.locationId)}</span>
                </span>
              </button>
            ))}
            {!lib.scripts.length && <div className="pad note">Belum ada naskah.</div>}
          </div>
        </div>
      </div>

      <div className="stagecol">
        <div className="panel">
          <h2><span className="dot" /> Pratinjau</h2>
          <div className="pad">
            <div className="playerbox" style={{ borderColor: film?.location.waktu === "pagi" ? "#7a5a33" : "#4a3520" }}>
              {film ? (
                <Player
                  key={JSON.stringify({
                    l: film.location.id, ls: film.locations?.map((l) => [l.id, l.props, l.waktu]), p: film.location.props,
                    w: film.location.waktu, s: film.script.seconds, sh: film.script.shots, c: film.script.cast,
                    sc: film.script.scenes, fz: film.script.freezeAt, k: film.script.title, set: film.script.set,
                    tw: film.script.twist, d: film.script.dialog, a: film.audio,
                  })}
                  component={StudioFilm}
                  durationInFrames={studioFrames(film)}
                  compositionWidth={1080}
                  compositionHeight={1920}
                  fps={30}
                  inputProps={film}
                  controls
                  loop={false}
                  clickToPlay
                  style={{ width: "100%", aspectRatio: "9 / 16" }}
                />
              ) : <div className="pad note">Belum ada lokasi.</div>}
            </div>
            <div className="statline" style={{ marginTop: 10 }}>
              <span><b>{Math.round(film?.script.seconds ?? 0)}s</b> durasi</span>
              <span><b>{film?.script.scenes?.length ?? film?.script.cast.length ?? 0}</b> {film?.script.scenes?.length ? "adegan" : "pemain"}</span>
              <span>{film?.locations?.length && film.locations.length > 1 ? `${film.locations.length} lokasi` : film?.location.name}</span>
            </div>
            <p className="note" style={{ marginBottom: 0 }}>
              {film?.script.scenes?.length
                ? film.script.scenes.map((s, i) => `#${i + 1} ${s.title || "adegan"} @${locName(s.locationId)} (${s.camera}${s.focusObject ? `·${s.focusObject}` : ""}) ${s.seconds}s${s.cast.length ? ` · ${s.cast.map((c) => `${castName(c.characterId)} ${c.action}`).join(", ")}` : ""}`).join("  /  ")
                : (film?.script.cast.length ? film.script.cast.map((c) => `${castName(c.characterId)} · ${actsOf(c).join(" → ")}`).join("  /  ") : "tanpa pemain")}
              {film?.script.twist ? `  ·  twist: ${castName(film.script.twist.characterId)} → ${film.script.twist.action} @${film.script.twist.at}s` : ""}
              {film?.script.dialog?.length ? `  ·  dialog: ${film.script.dialog.length} baris` : ""}
              {film?.audio ? `  ·  ♪ ${film.audio}` : "  ·  senyap"}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
