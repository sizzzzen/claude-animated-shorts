// Studio Kampung: the dashboard over the Remotion/three engine. Three menus (characters, locations, scripts) read and
// write the same JSON library the render CLI uses; every preview runs through the real StudioFilm composition.
import React, { useCallback, useEffect, useState } from "react";
import "./studio/studio.css";
import { getLibrary } from "./studio/api";
import type { Library } from "./studio/api";
import { Karakter } from "./studio/Karakter";
import { Lokasi } from "./studio/Lokasi";
import { Naskah } from "./studio/Naskah";
import { Setting } from "./studio/Setting";

type Tab = "karakter" | "lokasi" | "naskah" | "setting";

const TABS: [Tab, string][] = [["karakter", "Karakter"], ["lokasi", "Lokasi"], ["naskah", "Naskah"], ["setting", "Setting"]];

export function App() {
  const [lib, setLib] = useState<Library | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("karakter");

  const reload = useCallback(async () => {
    const next = await getLibrary();
    setLib(next);
    setErr("");
  }, []);

  useEffect(() => {
    getLibrary().then(setLib).catch((e) => setErr(String(e instanceof Error ? e.message : e)));
  }, []);

  return (
    <div className="shell">
      <header className="top">
        <div className="brand"><b>Studio Kampung</b><span>satu mesin, banyak film</span></div>
        <nav className="tabs">
          {TABS.map(([id, label]) => (
            <button key={id} className={`tab${tab === id ? " on" : ""}`} onClick={() => setTab(id)}>{label}</button>
          ))}
        </nav>
        <div className="counts">
          {lib ? `${lib.characters.length} karakter · ${lib.locations.length} lokasi · ${lib.scripts.length} naskah` : "memuat perpustakaan…"}
        </div>
      </header>

      <main className="main">
        {err && (
          <div className="warn" style={{ marginBottom: 14 }}>
            <b>API perpustakaan tidak menjawab.</b> {err}. Jalankan <b>npm run dev</b> (bukan file statis) supaya
            dokumen bisa dibaca dan disimpan ke public/library.
          </div>
        )}
        {!lib ? (
          <div className="note">Memuat…</div>
        ) : tab === "karakter" ? (
          <Karakter lib={lib} reload={reload} />
        ) : tab === "lokasi" ? (
          <Lokasi lib={lib} reload={reload} />
        ) : tab === "naskah" ? (
          <Naskah lib={lib} reload={reload} />
        ) : (
          <Setting />
        )}
      </main>
    </div>
  );
}

export default App;
