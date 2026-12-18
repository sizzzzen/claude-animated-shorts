import React, { useEffect, useMemo, useState } from "react";
import { Player } from "@remotion/player";
import { StudioFilm, studioFrames } from "../../templates/studio/StudioFilm";
import { defaultFlags, defaultWaktu, now } from "../../templates/studio/spec";
import type { FilmProps, LocKind, LocationSpec, ScriptSpec, Waktu } from "../../templates/studio/spec";
import { Field } from "./ui";

const KINDS: { id: LocKind; label: string }[] = [
  { id: "sawah", label: "sawah / kampung" },
  { id: "pasar", label: "pasar" },
  { id: "kamar", label: "kamar tidur" },
  { id: "gang", label: "gang komplek" },
  { id: "sekolah", label: "sekolah / gerbang" },
  { id: "ruangguru", label: "ruang guru" },
];
import { idFor, parseLocation } from "./parse";
import type { Library } from "./api";
import { deleteDoc, saveDoc } from "./api";
import { keep } from "./keep";

const previewScript = (loc: LocationSpec, actorId: string): ScriptSpec => ({
  id: "pratinjau", title: "Pratinjau lokasi", prompt: "", locationId: loc.id,
  cast: actorId ? [{ characterId: actorId, action: "berdiri", at: [0, 1.6], facing: 1 }] : [],
  seconds: 12, createdAt: now(),
});

export const Lokasi: React.FC<{ lib: Library; reload: () => Promise<void> }> = ({ lib, reload }) => {
  const [draftState, setDraftState] = useState<LocationSpec | null>(keep.lokasi);
  const setDraft: React.Dispatch<React.SetStateAction<LocationSpec | null>> = (v) => setDraftState((prev) => {
    const next = typeof v === "function" ? (v as (p: LocationSpec | null) => LocationSpec | null)(prev) : v;
    keep.lokasi = next;
    return next;
  });
  const draft = draftState;
  const [prompt, setPrompt] = useState("Pasar pagi dengan los tenda terpal, keranjang sayur, karung beras, dan lampu sepanjang gang");
  const [actorId, setActorIdState] = useState(keep.actorId);
  const setActorId = (id: string) => { keep.actorId = id; setActorIdState(id); };
  const [shown, setShown] = useState<{ loc: LocationSpec; actorId: string } | null>(
    () => (keep.lokasi ? { loc: keep.lokasi, actorId: keep.actorId } : null),
  );
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!draft && lib.locations.length) setDraft({ ...lib.locations[0], props: { ...lib.locations[0].props } });
  }, [draft, lib.locations]);
  useEffect(() => {
    if (!actorId && lib.characters.length) setActorId(lib.characters[0].id);
  }, [actorId, lib.characters]);
  useEffect(() => {
    if (!shown && lib.locations.length) setShown({ loc: lib.locations[0], actorId: lib.characters[0]?.id ?? "" });
  }, [shown, lib.locations, lib.characters]);

  const film = useMemo<FilmProps | null>(() => {
    if (!shown) return null;
    const actor = lib.characters.find((c) => c.id === shown.actorId);
    return { location: shown.loc, characters: actor ? [actor] : [], script: previewScript(shown.loc, actor?.id ?? "") };
  }, [shown, lib.characters]);

  const set = (patch: Partial<LocationSpec>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setFlag = (patch: Partial<LocationSpec["props"]>) => setDraft((d) => (d ? { ...d, props: { ...d.props, ...patch } } : d));
  const touch = () => { setMsg(""); setErr(""); };
  const refresh = () => { if (draft) setShown({ loc: { ...draft, props: { ...draft.props } }, actorId }); };

  const parse = () => {
    if (!prompt.trim()) return;
    const spec = parseLocation(prompt);
    setDraft(spec);
    setShown({ loc: { ...spec, props: { ...spec.props } }, actorId });
    setMsg("Draf dari prompt — periksa lalu simpan.");
    setErr("");
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true); setErr("");
    try {
      const doc: LocationSpec = {
        ...draft, id: draft.id || idFor(draft.name, lib.locations.map((l) => l.id)), createdAt: draft.createdAt || now(),
      };
      await saveDoc("locations", doc);
      await reload();
      setDraft(doc);
      setShown({ loc: doc, actorId });
      setMsg(`Tersimpan: public/library/locations/${doc.id}.json`);
    } catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
    setBusy(false);
  };

  const remove = async () => {
    if (!draft?.id) return;
    if (!confirm(`Hapus ${draft.name}? Naskah yang memakai lokasi ini tidak bisa dirender sampai lokasinya diganti.`)) return;
    setBusy(true); setErr("");
    try {
      await deleteDoc("locations", draft.id);
      await reload();
      setDraft(null); setShown(null);
      setMsg("Lokasi dihapus.");
    } catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
    setBusy(false);
  };

  const pas = draft?.kind === "pasar";

  return (
    <div className="cols">
      <div>
        <div className="panel">
          <h2><span className="dot" /> Dari kalimat</h2>
          <div className="pad">
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)}
              placeholder="Contoh: Sawah terasering saat senja, ada warung kopi dan gunung di kejauhan" />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={parse} disabled={!prompt.trim()}>Baca prompt</button>
              <button className="btn ghost" onClick={refresh} disabled={!draft}>Pratinjau</button>
            </div>
            <p className="note" style={{ margin: "8px 0 0" }}>
              Yang dikenali: jenis tempat (sawah / pasar), waktu (senja / pagi), warung, rumah, los, palem, bendera.
            </p>
          </div>
        </div>

        <div className="panel">
          <h2><span className="dot" /> Perpustakaan · {lib.locations.length}</h2>
          <div className="list">
            {lib.locations.map((l) => (
              <button key={l.id} className={`item${draft?.id === l.id ? " on" : ""}`}
                onClick={() => { const c = { ...l, props: { ...l.props } }; setDraft(c); setShown({ loc: c, actorId }); setMsg(""); setErr(""); }}>
                <span className={`thumb${l.waktu === "pagi" ? " pagi" : ""}`} style={{ alignItems: "center", fontSize: 15, fontWeight: 700, color: "#4a2f18" }}>
                  {l.kind === "pasar" ? "P" : l.kind === "ruangguru" ? "R" : "S"}
                </span>
                <span>
                  <span className="nm">{l.name}</span>
                  <span className="mt">{l.kind} · {l.waktu} · los {l.props.los} · rumah {l.props.rumah}</span>
                </span>
              </button>
            ))}
            {!lib.locations.length && <div className="pad note">Belum ada lokasi.</div>}
          </div>
        </div>
      </div>

      <div className="panel work">
        {!draft ? (
          <div className="pad note">Tulis kalimat di kiri lalu tekan <b>Baca prompt</b>, atau pilih lokasi dari perpustakaan.</div>
        ) : (
          <>
            <div className="workhead">
              <div>
                <h1>{draft.name || "Lokasi baru"}</h1>
                <div className="sub">{draft.id ? `public/library/locations/${draft.id}.json` : "draf belum disimpan"}</div>
              </div>
              <div className="row">
                <span className="badge" style={{ color: "#c8b39a" }}>{draft.kind} · {draft.waktu}</span>
                {draft.id ? <span className="badge saved">tersimpan</span> : <span className="badge draft">draf</span>}
              </div>
            </div>

            <div className="split" style={{ gridTemplateColumns: "minmax(0, 1fr) 300px" }}>
              <div>
                <div className="grid2">
                  <Field label="Nama"><input type="text" value={draft.name} onChange={(e) => { touch(); set({ name: e.target.value }); }} /></Field>
                  <Field label="Jenis">
                    <select value={draft.kind} onChange={(e) => {
                      const kind = e.target.value as LocKind;
                      touch();
                      set({
                        kind,
                        waktu: defaultWaktu(kind),
                        props: defaultFlags(kind),
                      });
                    }}>
                      {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Waktu">
                    <select value={draft.waktu} onChange={(e) => { touch(); set({ waktu: e.target.value as Waktu }); }}>
                      <option value="senja">senja</option><option value="pagi">pagi</option>
                    </select>
                  </Field>
                  <Field label={`Variasi · ${draft.seed}`}>
                    <input type="range" min={1} max={9} step={1} value={draft.seed} onChange={(e) => { touch(); set({ seed: Number(e.target.value) }); }} />
                  </Field>
                </div>

                <div className="hr" />
                <div className="lbl" style={{ marginBottom: 8 }}>Isi set</div>
                <div className="row wrap">
                  {draft.kind === "sawah" && (
                    <label className="chip" style={{ cursor: "pointer" }}>
                      <input type="checkbox" checked={draft.props.padi}
                        onChange={(e) => { touch(); setFlag({ padi: e.target.checked }); }} /> padi
                    </label>
                  )}
                  {(draft.kind === "sawah" || draft.kind === "pasar" || draft.kind === "gang") && (
                    <label className="chip" style={{ cursor: "pointer" }}>
                      <input type="checkbox" checked={draft.props.warung}
                        onChange={(e) => { touch(); setFlag({ warung: e.target.checked }); }} /> warung
                    </label>
                  )}
                  {draft.kind !== "kamar" && draft.kind !== "ruangguru" && (
                    <label className="chip" style={{ cursor: "pointer" }}>
                      <input type="checkbox" checked={draft.props.bendera}
                        onChange={(e) => { touch(); setFlag({ bendera: e.target.checked }); }} /> bendera
                    </label>
                  )}
                  {(draft.kind === "sawah" || draft.kind === "kamar" || draft.kind === "ruangguru") && (
                    <label className="chip" style={{ cursor: "pointer" }}>
                      <input type="checkbox" checked={draft.props.jam !== false}
                        onChange={(e) => { touch(); setFlag({ jam: e.target.checked }); }} /> jam dinding
                    </label>
                  )}
                  {draft.kind === "sekolah" && (
                    <label className="chip" style={{ cursor: "pointer" }}>
                      <input type="checkbox" checked={draft.props.papan !== false}
                        onChange={(e) => { touch(); setFlag({ papan: e.target.checked }); }} /> papan nama
                    </label>
                  )}
                  {draft.kind === "ruangguru" && (<>
                    <label className="chip" style={{ cursor: "pointer" }}>
                      <input type="checkbox" checked={draft.props.papanTulis !== false}
                        onChange={(e) => { touch(); setFlag({ papanTulis: e.target.checked }); }} /> papan tulis
                    </label>
                    <label className="chip" style={{ cursor: "pointer" }}>
                      <input type="checkbox" checked={draft.props.sofa !== false}
                        onChange={(e) => { touch(); setFlag({ sofa: e.target.checked }); }} /> sofa
                    </label>
                  </>)}
                </div>

                <div className="grid2" style={{ marginTop: 14 }}>
                  {draft.kind !== "kamar" && draft.kind !== "pasar" && draft.kind !== "ruangguru" && (
                    <Field label={`${draft.kind === "gang" ? "Rumah di gang" : draft.kind === "sekolah" ? "Rumah warga" : "Rumah panggung"} · ${draft.props.rumah}`}>
                      <input type="range" min={0} max={draft.kind === "gang" ? 9 : 4} step={1} value={draft.props.rumah}
                        onChange={(e) => { touch(); setFlag({ rumah: Number(e.target.value) }); }} />
                    </Field>
                  )}
                  {draft.kind === "pasar" && (
                    <Field label={`Los pasar · ${draft.props.los}`}>
                      <input type="range" min={0} max={12} step={1} value={draft.props.los}
                        onChange={(e) => { touch(); setFlag({ los: Number(e.target.value) }); }} />
                    </Field>
                  )}
                  {(draft.kind === "sekolah" || draft.kind === "gang" || draft.kind === "sawah") && (
                    <Field label={`Palem · ${draft.props.palem}`}>
                      <input type="range" min={0} max={10} step={1} value={draft.props.palem}
                        onChange={(e) => { touch(); setFlag({ palem: Number(e.target.value) }); }} />
                    </Field>
                  )}
                  <Field label="Pemeran pratinjau">
                    <select value={actorId} onChange={(e) => { setActorId(e.target.value); setShown((s) => (s ? { ...s, actorId: e.target.value } : s)); }}>
                      <option value="">tanpa pemain</option>
                      {lib.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </Field>
                </div>

                {!!draft.unsupported?.length && (
                  <div className="warn" style={{ marginTop: 12 }}>
                    <b>Belum dipahami:</b> {draft.unsupported.join(" · ")}.
                  </div>
                )}

                <div className="hr" />
                <div className="row wrap">
                  <button className="btn primary" onClick={save} disabled={busy || !draft.name.trim()}>{draft.id ? "Simpan perubahan" : "Simpan ke perpustakaan"}</button>
                  <button className="btn ghost" onClick={refresh}>Perbarui pratinjau</button>
                  {draft.id && <button className="btn danger" onClick={remove} disabled={busy}>Hapus</button>}
                  <span className="grow" />
                  {msg && <span className="ok">{msg}</span>}
                  {err && <span className="err">{err}</span>}
                </div>
                <p className="note" style={{ marginBottom: 0 }}>
                  Pratinjau dirender lewat komposisi film yang sama (kamera, cahaya, DOF, warna) — bukan gambar statis.
                </p>
              </div>

              <div className="stagecol">
                <div className={`playerbox${pas ? " pagi" : ""}`}>
                  {film && (
                    <Player
                      key={`${shown?.loc.id}-${JSON.stringify(shown?.loc.props)}-${shown?.loc.waktu}-${shown?.actorId}`}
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
                  )}
                </div>
                <p className="note">
                  Pratinjau memperlihatkan shot pembuka (wide). Tekan play untuk melihat medium dan crane.
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
