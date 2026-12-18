// Tiny client for the dev library API (vite.config.ts). Every document the dashboard saves is a file in
// public/library/<kind>/<id>.json, so the render CLI and the dashboard never drift apart.
import type { AttributeRequest, CharacterSpec, LibKind, LocationSpec, ScriptSpec } from "../../templates/studio/spec";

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

// ---------------- Setting menu: voice style + AI integration ----------------
export type VoiceStyleInfo = { id: string; label: string; description: string; active: boolean; model: string; provider: string };
export type VoiceActorInfo = {
  key: string; label: string; role: string; voice: string; style: string; model: string;
  edgeVoice: string; edgeRate: string; edgePitch: string;
};
export type VoiceCatalog = {
  error?: string;
  style: string; styleLabel: string; description: string;
  provider: "gemini" | "edge" | string; note: string; model: string;
  styles: VoiceStyleInfo[]; actors: VoiceActorInfo[]; tones: Record<string, string>;
  geminiKey: boolean;
  geminiKeys?: number;
  envOverrides?: { model: string; style: string; tts: string; maxPause: string };
};
export type AiSettings = {
  provider: string; baseUrl: string; model: string; keySet: boolean; keyMask: string;
  defaults: { baseUrl: string; model: string }; endpointDocs: string;
  geminiKeySet: boolean; geminiKeys?: number; geminiModelEnv: string; voiceStyleEnv: string; envFile: string;
};
export type SettingsResponse = { ai: AiSettings; voice: VoiceCatalog };
export type AiTestResult = { ok: boolean; model: string; reply: string; latencyMs: number; baseUrl: string };
export type AiCharacterResult = { draft: CharacterSpec; model: string; latencyMs: number };
export type AttributeProposeResult = {
  request: AttributeRequest;
  model: string;
  latencyMs: number;
  /** repo-relative path of the saved brief (public/library/attribute-requests/<id>.json) */
  saved: string;
};

export type VoiceProfileInfo = {
  style: string; styleLabel: string; provider: "gemini" | "edge" | string;
  actorKey: string; actorLabel: string; autoActor: boolean;
  gemini: { voice: string; style: string; actorStyle: string; effectiveStyle: string; model: string };
  edge: { voice: string; rate: string; pitch: string };
  override: { voice: boolean; style: boolean; actor: boolean; provider: boolean };
  tone: string;
};
export type VoicePreviewResult = {
  ok: boolean; url: string; dur: number; provider: string; actorKey: string; actorLabel: string;
  voice: string; style: string; tone: string; warn?: string;
};

export const getSettings = () => call<SettingsResponse>("/api/settings");
export const saveAiSettings = (body: { baseUrl?: string; model?: string; apiKey?: string }) =>
  call<{ saved: string[]; ai: AiSettings }>("/api/settings/ai", json(body));
export const setActiveVoiceStyle = (style: string) =>
  call<{ active: string; voice: VoiceCatalog }>("/api/settings/voice-style", json({ style }));
export const testAI = (body: { baseUrl?: string; model?: string; apiKey?: string } = {}) =>
  call<AiTestResult>("/api/ai/test", json(body));
export const aiCharacter = (prompt: string) => call<AiCharacterResult>("/api/ai/character", json({ prompt }));
export const proposeAttribute = (body: {
  prompt: string; unsupported: string[]; characterName?: string; role?: string;
}) => call<AttributeProposeResult>("/api/attributes/propose", json(body));
export const getVoiceInfo = (character: CharacterSpec, tone: string) =>
  call<VoiceProfileInfo>("/api/voice/info", json({ character, tone }));
export const previewVoice = (character: CharacterSpec, tone: string, text: string) =>
  call<VoicePreviewResult>("/api/voice/preview", json({ character, tone, text }));
