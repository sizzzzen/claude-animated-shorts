// Setting: the named voice/audio render style (locked for every film) and the dashboard's AI integration
// (Classai Router -> DeepSeek V4.1 Flash). Secrets stay in .env.local (git-ignored); the browser only ever sees
// whether a key is stored and a masked tail.
import React, { useCallback, useEffect, useState } from "react";
import { Field } from "./ui";
import { getSettings, saveAiSettings, setActiveVoiceStyle, testAI } from "./api";
import type { AiSettings, AiTestResult, SettingsResponse, VoiceCatalog } from "./api";

const TONE_NOTE: [string, string][] = [
  ["biasa", "nada dasar aktor (tanpa arahan tambahan)"],
  ["jual", "ceria, menjajakan, agak cepat"],
  ["kesal", "kesal, mengomel, suara naik, cepat"],
  ["usil", "nakal, menggoda, bersemangat"],
  ["takut", "gugup, defensif, ceplos cepat"],
  ["kaget", "kaget, tersentak, bersemangat"],
];

export const Setting: React.FC = () => {
  const [voice, setVoice] = useState<VoiceCatalog | null>(null);
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [loadErr, setLoadErr] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [testRes, setTestRes] = useState<AiTestResult | null>(null);
  const [testErr, setTestErr] = useState("");
  const [styleBusy, setStyleBusy] = useState("");

  const apply = useCallback((r: SettingsResponse) => {
    setVoice(r.voice);
    setAi(r.ai);
    setBaseUrl(r.ai.baseUrl);
    setModel(r.ai.model);
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await getSettings();
      apply(r);
      setLoadErr("");
    } catch (e) {
      setLoadErr(String(e instanceof Error ? e.message : e));
    }
  }, [apply]);

  useEffect(() => { void load(); }, [load]);

  const flash = (m: string) => { setMsg(m); setErr(""); };

  const saveAi = async () => {
    setBusy(true); setMsg(""); setErr("");
    try {
      const body: { baseUrl: string; model: string; apiKey?: string } = { baseUrl, model };
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      const r = await saveAiSettings(body);
      setAi(r.ai);
      setBaseUrl(r.ai.baseUrl); setModel(r.ai.model); setApiKey("");
      setTestRes(null); setTestErr("");
      flash(r.saved.length
        ? `Tersimpan ke ${r.ai.envFile} (${r.saved.join(", ")}).`
        : "Tidak ada perubahan untuk disimpan.");
    } catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
    setBusy(false);
  };

  const runTest = async () => {
    setTestBusy(true); setTestErr(""); setTestRes(null); setMsg(""); setErr("");
    try {
      const body: { baseUrl: string; model: string; apiKey?: string } = { baseUrl, model };
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      const r = await testAI(body);
      setTestRes(r);
    } catch (e) { setTestErr(String(e instanceof Error ? e.message : e)); }
    setTestBusy(false);
  };

  const useStyle = async (id: string) => {
    setStyleBusy(id); setMsg(""); setErr("");
    try {
      const r = await setActiveVoiceStyle(id);
      setVoice({ ...r.voice, style: r.voice.style || id });
      flash(`Style aktif sekarang: ${id}. Semua render berikutnya memakai style ini.`);
    } catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
    setStyleBusy("");
  };

  if (loadErr) {
    return <div className="warn"><b>Gagal memuat pengaturan.</b> {loadErr}</div>;
  }
  if (!voice || !ai) return <div className="note">Memuat pengaturan…</div>;

  const ov = voice.envOverrides;
  const overrides = ov ? [
    ov.tts ? `STUDIO_TTS=${ov.tts}` : "",
    ov.style ? `STUDIO_VOICE_STYLE=${ov.style}` : "",
    ov.model ? `GEMINI_TTS_MODEL=${ov.model}` : "",
    ov.maxPause ? `GEMINI_TTS_MAX_PAUSE=${ov.maxPause}` : "",
  ].filter(Boolean) : [];

  return (
    <div className="cols">
      <div>
        <div className="panel">
          <h2><span className="dot" /> Style suara render</h2>
          <div className="pad">
            {voice.error ? (
              <div className="warn">Katalog suara gagal dimuat: {voice.error}</div>
            ) : (
              <>
                <div className="note" style={{ marginBottom: 10 }}>
                  Style mengunci model TTS, suara tiap aktor, arahan gaya per nada, dan mix dialog. Render memakai style
                  aktif secara konsisten; style baru bisa ditambahkan di <span className="mono">templates/audio/voice_styles.json</span>.
                </div>
                {voice.styles.map((s) => (
                  <div key={s.id} className={`stylecard${s.active ? " on" : ""}`}>
                    <div className="row" style={{ alignItems: "flex-start" }}>
                      <div className="grow">
                        <h3>{s.label} <span className="mono" style={{ color: "var(--muted)" }}>· {s.id}</span></h3>
                        <div className="note">{s.description}</div>
                      </div>
                      {s.active
                        ? <span className="badge saved">aktif</span>
                        : <button className="btn sm" disabled={!!styleBusy} onClick={() => useStyle(s.id)}>
                          {styleBusy === s.id ? "…" : "Pakai"}
                        </button>}
                    </div>
                    <div className="chips" style={{ marginTop: 8 }}>
                      <span className="chip">model {s.model || "-"}</span>
                      <span className="chip">provider {s.provider}</span>
                    </div>
                  </div>
                ))}
                <div className="chips" style={{ marginTop: 10 }}>
                  <span className={`badge ${voice.provider === "gemini" ? "saved" : "draft"}`}>
                    TTS aktif: {voice.provider === "gemini" ? "Gemini TTS" : "edge-tts (fallback)"}
                  </span>
                  <span className={`badge ${voice.geminiKey ? "saved" : ""}`}>
                    GEMINI_API_KEY {voice.geminiKey
                      ? `terpasang${(voice.geminiKeys || 1) > 1 ? ` (${voice.geminiKeys} kunci)` : ""}`
                      : "belum ada"}
                  </span>
                </div>
                {voice.note && <div className="warn" style={{ marginTop: 10 }}>{voice.note}</div>}
                {overrides.length > 0 && (
                  <div className="warn" style={{ marginTop: 10 }}>
                    <b>Override di .env.local:</b> {overrides.join(" · ")}. Override ini menimpa style aktif.
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="panel">
          <h2><span className="dot" /> Arahan nada</h2>
          <div className="pad">
            <div className="note" style={{ marginBottom: 6 }}>
              Arahan gaya Gemini per nada dialog. Teks arahan di bawah digabung dengan gaya dasar aktor.
            </div>
            {TONE_NOTE.map(([tone, indo]) => (
              <div key={tone} style={{ marginTop: 8 }}>
                <div className="row" style={{ alignItems: "baseline" }}>
                  <b style={{ fontSize: 13 }}>{tone}</b>
                  <span className="note">{indo}</span>
                </div>
                <div className="mono" style={{ color: "#d8c49f" }}>{voice.tones?.[tone] || "(gaya dasar aktor saja)"}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div>
        <div className="panel">
          <h2><span className="dot" /> Integrasi AI · Classai Router</h2>
          <div className="pad">
            <div className="note" style={{ marginBottom: 12 }}>
              Dipakai untuk tombol <b>Buat dengan AI</b> di menu Karakter. Permintaan dikirim ke Classai Router
              (endpoint kompatibel OpenAI). Kunci API hanya disimpan di <span className="mono">{ai.envFile}</span>{" "}
              (di-git-ignore) dan tidak pernah dikirim balik ke browser setelah disimpan.
            </div>
            <div className="grid2">
              <Field label="Base URL">
                <input type="text" value={baseUrl} spellCheck={false} placeholder={ai.defaults.baseUrl}
                  onChange={(e) => { setBaseUrl(e.target.value); setMsg(""); }} />
              </Field>
              <Field label="Model">
                <input type="text" value={model} spellCheck={false} placeholder={ai.defaults.model}
                  onChange={(e) => { setModel(e.target.value); setMsg(""); }} />
              </Field>
              <Field label="API key Classai" span>
                <input type="password" value={apiKey} autoComplete="off" spellCheck={false}
                  placeholder={ai.keySet ? `Tersimpan: ${ai.keyMask} (isi baru untuk mengganti)` : "sk_live_… (belum ada)"}
                  onChange={(e) => { setApiKey(e.target.value); setMsg(""); }} />
              </Field>
            </div>
            <div className="row wrap" style={{ marginTop: 12 }}>
              <button className="btn primary" onClick={saveAi} disabled={busy}>{busy ? "Menyimpan…" : "Simpan ke .env.local"}</button>
              <button className="btn" onClick={runTest} disabled={testBusy}>{testBusy ? "Menghubungi…" : "Tes koneksi"}</button>
              <button className="btn ghost sm" onClick={() => { setBaseUrl(ai.defaults.baseUrl); setModel(ai.defaults.model); setMsg(""); }}>
                Isi default
              </button>
            </div>
            <div className="chips" style={{ marginTop: 10 }}>
              <span className={`badge ${ai.keySet ? "saved" : ""}`}>{ai.keySet ? `key tersimpan ${ai.keyMask}` : "key belum ada"}</span>
              <span className="chip">model aktif {ai.model}</span>
              <span className="chip">{ai.provider}</span>
            </div>
            {msg && <div className="ok" style={{ marginTop: 10 }}>{msg}</div>}
            {err && <div className="err" style={{ marginTop: 10 }}>{err}</div>}
            {testErr && <div className="err" style={{ marginTop: 10 }}>Tes gagal: {testErr}</div>}
            {testRes && (
              <div className="warn" style={{ marginTop: 10, borderColor: "#34502f", background: "#1b2619", color: "#cfe8c9" }}>
                <b>Koneksi berhasil.</b> Model menjawab "<span className="mono">{testRes.reply}</span>" dalam{" "}
                {(testRes.latencyMs / 1000).toFixed(1)} dtk · model {testRes.model} · {testRes.baseUrl}
              </div>
            )}
            <p className="note" style={{ marginBottom: 0, marginTop: 10 }}>
              Model default <span className="mono">{ai.defaults.model}</span> (DeepSeek V4.1 Flash di Classai Router).
              Isi API key dari dashboard Classai, lalu klik <b>Tes koneksi</b>. Pembaca prompt lokal tetap bekerja tanpa AI.
            </p>
          </div>
        </div>

        <div className="panel">
          <h2><span className="dot" /> Pemetaan suara aktor · {voice.styleLabel || voice.style || "-"}</h2>
          <div className="pad" style={{ padding: "4px 6px 8px", overflowX: "auto" }}>
            {voice.actors?.length ? (
              <table className="vtable">
                <thead>
                  <tr>
                    <th>Aktor</th><th>Peran</th><th>Suara Gemini</th><th>Gaya dasar</th><th>Model</th><th>Fallback edge-tts</th>
                  </tr>
                </thead>
                <tbody>
                  {voice.actors.map((a) => (
                    <tr key={a.key}>
                      <td><b>{a.label}</b><div className="mono" style={{ color: "var(--muted)" }}>{a.key}</div></td>
                      <td>{a.role}</td>
                      <td className="mono">{a.voice}</td>
                      <td>{a.style}</td>
                      <td className="mono">{a.model}</td>
                      <td className="mono" style={{ color: "var(--muted)" }}>{a.edgeVoice} {a.edgeRate} {a.edgePitch}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="note">Tidak ada data aktor.</div>}
            <p className="note" style={{ margin: "8px 10px 0" }}>
              Karakter bisa menimpa suara ini per karakter di menu <b>Karakter → Suara karakter</b> (aktor dasar, suara
              Gemini, atau gaya akting). Karakter tanpa override selalu mengikuti style aktif.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
