// Tiny client for the dev library API (vite.config.ts). Every document the dashboard saves is a file in
// public/library/<kind>/<id>.json, so the render CLI and the dashboard never drift apart.
import type { CharacterSpec, LibKind, LocationSpec, ScriptSpec } from "../../templates/studio/spec";

export type Library = {
  characters: CharacterSpec[]; locations: LocationSpec[]; scripts: ScriptSpec[];
  /** ids of scripts whose comedy score WAV already exists under public/library/audio */
  audio?: string[];
};
export type DocOf = { characters: CharacterSpec; locations: LocationSpec; scripts: ScriptSpec };

export type FilmJob = {
  propsFile: string; outFile: string; frames: number; command: string; audio?: string | null; scoreError?: string;
  /** the script as re-read after the score run (dialog lines carry their measured `dur`) */
  script?: ScriptSpec;
};

const call = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const r = await fetch(url, init);
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try { const j = await r.json() as { error?: string }; if (j.error) msg = j.error; } catch { /* text body */ }
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
};

const json = (body: unknown): RequestInit => ({
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

export const getLibrary = () => call<Library>("/api/library");

export const saveDoc = <K extends LibKind>(kind: K, doc: DocOf[K]) =>
  call<DocOf[K]>(`/api/library/${kind}`, json(doc));

export const deleteDoc = (kind: LibKind, id: string) =>
  call<{ deleted: string }>(`/api/library/${kind}/${encodeURIComponent(id)}`, { method: "DELETE" });

export const prepareFilm = (scriptId: string) => call<FilmJob>("/api/film", json({ id: scriptId }));
