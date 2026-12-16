// The studio's canonical data model. Everything the dashboard creates is stored as one of these three documents in
// library/ (characters, locations, scripts), and the renderer reads the same documents: a character is an exact
// Outfit + seed for toon.ts, so Pak Budi is byte-identical in every film that casts him.
import type { Outfit } from "./toon";

export type V3 = [number, number, number];
export type Build = "kid" | "adult" | "stout";
export type Waktu = "senja" | "pagi";
export type LocKind = "sawah" | "pasar";
export type Action = "berdiri" | "melambai" | "tertawa" | "menunjuk" | "berjalan" | "berlari"
  | "marah" | "kaget" | "takut" | "usil" | "malu" | "menawarkan";

export const ACTIONS: { id: Action; label: string }[] = [
  { id: "berdiri", label: "Berdiri" },
  { id: "melambai", label: "Melambai" },
  { id: "tertawa", label: "Tertawa" },
  { id: "menunjuk", label: "Menunjuk" },
  { id: "berjalan", label: "Berjalan" },
  { id: "berlari", label: "Berlari" },
  { id: "marah", label: "Marah" },
  { id: "kaget", label: "Kaget" },
  { id: "takut", label: "Takut" },
  { id: "usil", label: "Usil" },
  { id: "malu", label: "Malu" },
  { id: "menawarkan", label: "Menawarkan" },
];

/** per-character voice overrides read by studio_score.py's voice_profile(); absent fields fall back to the active
 *  named voice style (templates/audio/voice_styles.json) and the role preset. */
export type CharacterVoice = {
  /** base actor preset key (muslimah, ibu, pemudi, nenek, anak, bapak, kakek, pria, wanita) */
  actor?: string;
  provider?: "gemini" | "edge";
  gemini?: { voice?: string; style?: string; model?: string; gain?: number };
  /** edge-tts fallback overrides */
  voice?: string;
  rate?: number;
  pitch?: number;
  gain?: number;
};

export type CharacterSpec = {
  id: string;
  name: string;
  role: string;
  prompt: string;
  /** the render spec: toon.ts draws exactly this */
  outfit: Outfit;
  /** head shape seed — 1..7 like the packs; keeps a face recognisable */
  seed: number;
  /** world scale: 0.8 for a child, 1 for an adult */
  scale: number;
  prop?: "spool" | null;
  /** optional voice overrides (actor preset / Gemini voice + acting style / edge fallback); absent = style preset */
  voice?: CharacterVoice;
  /** what the parser did not understand, shown in the UI instead of being silently dropped */
  unsupported?: string[];
  /** attribute requests dismissed with "Abaikan" - never reported as unsupported again */
  dismissed?: string[];
  createdAt: string;
};

/** Gemini voices offered by the dashboard (Indonesian prebuilt voices from the Gemini TTS voice library); any other
 *  id (e.g. a Voice-design id like voice_txizqu7q7dyx) can still be typed in the custom field. */
export const GEMINI_VOICES: { id: string; label: string }[] = [
  { id: "id-id-podcaster-1", label: "id-id-podcaster-1 · pria, tenang" },
  { id: "id-id-podcaster-2", label: "id-id-podcaster-2 · wanita, lincah (Bu Dwi)" },
  { id: "id-id-podcaster-3", label: "id-id-podcaster-3 · pria, hangat" },
  { id: "id-id-storyteller-1", label: "id-id-storyteller-1 · wanita, bercerita (Bu Susi)" },
  { id: "id-id-assistant-1", label: "id-id-assistant-1 · netral" },
  { id: "id-id-tutor-1", label: "id-id-tutor-1 · wanita, ramah" },
  { id: "id-id-education-1", label: "id-id-education-1 · edukasi" },
];

/** voice actors a character can borrow as its base preset (mirrors studio_score.py VOICE_ACTORS keys) */
export const VOICE_ACTORS: { key: string; label: string }[] = [
  { key: "muslimah", label: "muslimah (Bu Dwi)" },
  { key: "ibu", label: "ibu (Bu Susi)" },
  { key: "pemudi", label: "pemudi" },
  { key: "nenek", label: "nenek" },
  { key: "anak", label: "anak (Joko)" },
  { key: "bapak", label: "bapak" },
  { key: "kakek", label: "kakek" },
  { key: "pria", label: "pria" },
  { key: "wanita", label: "wanita" },
];

/** A request to extend the fixed drawing engine (toon.ts) with a new Outfit attribute. The dashboard's AI drafts
 *  the brief; a coding agent then implements it in toon.ts + the parser and verifies it with typecheck/stills. */
export type AttributeProposal = {
  /** new camelCase Outfit field, e.g. "crown" */
  key: string;
  label: string;
  kind: "color" | "boolean" | "enum";
  /** allowed values when kind = enum */
  values?: string[];
  /** Indonesian prompt words that should select this attribute in the offline parser */
  keywords: string[];
  placement: "head" | "face" | "torso" | "waist" | "hands" | "feet" | "back";
  /** the unsupported phrase from the character prompt this proposal answers */
  target: string;
  summary: string;
  /** concrete drawing/implementation brief for the coding agent */
  implementation: string;
  /** which dashboard control to add */
  ui: string;
  /** valid example value for the new field */
  example: string | boolean | string[] | null;
};

export type AttributeRequest = {
  id: string;
  createdAt: string;
  status: "pending" | "applied" | "rejected";
  prompt: string;
  characterName: string;
  needs: string[];
  proposal: AttributeProposal;
  model: string;
};

export type LocationFlags = {
  /** the field itself: flooded paddies + bunds (sawah only) */
  padi: boolean;
  warung: boolean;
  bendera: boolean;
  /** how many stilt houses / market stalls / palms to build */
  rumah: number;
  los: number;
  palem: number;
};

export type LocationSpec = {
  id: string;
  name: string;
  kind: LocKind;
  prompt: string;
  waktu: Waktu;
  seed: number;
  props: LocationFlags;
  unsupported?: string[];
  createdAt: string;
};

export type CastEntry = {
  characterId: string;
  /** the default action, used by every shot when `actions` is absent (old documents) */
  action: Action;
  /** optional per-shot actions: the studio film has three shots, so a character can arrive, do something, then react */
  actions?: Action[];
  /** ground position on the set, metres */
  at: [number, number];
  facing: 1 | -1;
};

/** a set piece the script brings to a location. A lapak is placed in front of the first cast member (the vendor). */
export type SetPiece = {
  kind: "lapak-ayam";
  /** the seller the stall stands in front of; omitted = the first cast member */
  characterId?: string;
  /** seconds into the film when the goods are knocked over; omitted = the stall stays tidy */
  knockAt?: number;
};

export type ScriptSpec = {
  id: string;
  title: string;
  prompt: string;
  locationId: string;
  cast: CastEntry[];
  set?: SetPiece[];
  /** a mid-shot turn for one character: from `at` seconds on they play `action` instead of the shot's action.
   *  The comedy "plot twist" lives here — the angry vendor suddenly starts offering a discount. */
  twist?: Twist;
  /** spoken lines: synthesized to a voice track by templates/audio/studio_score.py and shown as captions in StudioFilm.
   *  `tone` picks the delivery style: jual = salesy, kesal = scolding, usil = cheeky, takut, kaget, biasa. */
  dialog?: DialogLine[];
  /** film length; three shots share it evenly */
  seconds: 12 | 15 | 18;
  createdAt: string;
};

export type Twist = {
  characterId: string;
  action: Action;
  /** film time in seconds when the turn lands */
  at: number;
};

export type DialogTone = "biasa" | "jual" | "kesal" | "usil" | "takut" | "kaget";

export type DialogLine = {
  characterId: string;
  /** film time in seconds when the line starts */
  at: number;
  text: string;
  tone?: DialogTone;
  /** optional per-line pacing multiplier (default 1.0; atempo keeps pitch and timbre, only the speed changes) */
  tempo?: number;
  /** measured spoken length in seconds, written back by studio_score.py after synthesis; captions follow it */
  dur?: number;
};

export const TONES: { id: DialogTone; label: string }[] = [
  { id: "biasa", label: "Biasa" },
  { id: "jual", label: "Jualan" },
  { id: "kesal", label: "Kesal" },
  { id: "usil", label: "Usil" },
  { id: "takut", label: "Takut" },
  { id: "kaget", label: "Kaget" },
];

export type FilmProps = {
  location: LocationSpec;
  characters: CharacterSpec[];
  script: ScriptSpec;
  /** optional studio score + dialogue, a path under public/ (e.g. "library/audio/<id>.wav"); silent when absent */
  audio?: string;
};

export type LibKind = "characters" | "locations" | "scripts";

export const slug = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "tanpa-nama";

export const uid = () => Math.random().toString(36).slice(2, 8);

export const newId = (name: string, taken: string[]) => {
  const base = slug(name);
  if (!taken.includes(base)) return base;
  for (let k = 2; k < 999; k++) if (!taken.includes(`${base}-${k}`)) return `${base}-${k}`;
  return `${base}-${uid()}`;
};

export const now = () => new Date().toISOString();

/** skins used across the packs (the default sawo matang is toon.ts SKIN) */
export const SKINS = ["#ebbb92", "#f5c9a0", "#ecd0b6", "#c99067"] as const;
export const SKIN_LABEL: Record<string, string> = {
  "#ebbb92": "sawo matang",
  "#f5c9a0": "langsat",
  "#ecd0b6": "putih",
  "#c99067": "gelap",
};

/** colours the prompt parser knows, Indonesian name -> hex */
export const COLORS: Record<string, string> = {
  merah: "#c0392b", merah_tua: "#8e2b23", marun: "#7b2d33",
  biru: "#2f5fa8", biru_muda: "#6fa8dc", navy: "#26324a", tosca: "#2f8f8a",
  hijau: "#3f7a4a", hijau_muda: "#7aa85c", hijau_tua: "#2c5a3a",
  kuning: "#efc23f", emas: "#d9a441", oranye: "#e07b2a", jingga: "#e07b2a",
  putih: "#efe7d6", krem: "#e8d6b3", hitam: "#2a2320", abu: "#8b8b8b",
  coklat: "#8a5a34", cokelat: "#8a5a34", ungu: "#6b4a8f", pink: "#d9738f", merah_muda: "#d9738f",
};

/** outfit presets a prompt can lean on ("seragam", "kebaya", "batik") */
export const ROLE_PRESETS: Record<string, { role: string; build: Build; outfit: Partial<Outfit>; scale: number }> = {
  bapak: { role: "bapak", build: "adult", scale: 1, outfit: { jacket: "#77875c", pants: "#2f3a46", boots: "#3a2a20", hat: "peci", batik: "#e8cf98" } },
  ibu: { role: "ibu", build: "adult", scale: 1, outfit: { jacket: "#c05a6e", pants: "#4a2f3a", boots: "#3a2a20", hat: "hair", hair: "#2a1d1a", batik: "#e3b8a0" } },
  anak: { role: "anak", build: "kid", scale: 0.8, outfit: { jacket: "#efc23f", pants: "#2f5fa8", boots: "#8a5a3c", hat: "hair", hair: "#221d20", shorts: true } },
  kakek: { role: "kakek", build: "stout", scale: 1, outfit: { jacket: "#6f6a55", pants: "#33302a", boots: "#2a201a", hat: "peci", batik: "#cfc2a0", moustache: "#d8d4cc" } },
  nenek: { role: "nenek", build: "stout", scale: 1, outfit: { jacket: "#8b5d63", pants: "#4a3a3c", boots: "#2a201a", hat: "hair", hair: "#c9c4bc", batik: "#e3c9a8" } },
  pedagang: { role: "pedagang", build: "adult", scale: 1, outfit: { jacket: "#6a7f52", pants: "#3b3f52", boots: "#3a2a20", hat: "peci", batik: "#d8bb84" } },
  tentara: { role: "tentara", build: "adult", scale: 1, outfit: { jacket: "#357650", pants: "#3d4440", boots: "#2a2320", hat: "shako", belt: "#f1efe6", rifle: true } },
  pemuda: { role: "pemuda", build: "adult", scale: 1, outfit: { jacket: "#4f7a8a", pants: "#3b4a63", boots: "#e8e2d4", hat: "hair", hair: "#221d20" } },
  pemudi: { role: "pemudi", build: "adult", scale: 1, outfit: { jacket: "#c9788d", pants: "#4d4a63", boots: "#e8e2d4", hat: "hair", hair: "#2a1d1a" } },
  muslimah: { role: "muslimah", build: "adult", scale: 1, outfit: { jacket: "#5b4268", pants: "#4a3a4c", boots: "#3a2a20", hat: "bonnet", hijab: "#e9cf8f", dress: "#7d5a86" } },
};

export const defaultFlags = (kind: LocKind): LocationFlags =>
  kind === "pasar"
    ? { padi: false, warung: false, bendera: true, rumah: 2, los: 8, palem: 5 }
    : { padi: true, warung: true, bendera: true, rumah: 3, los: 0, palem: 7 };

export const defaultWaktu = (kind: LocKind): Waktu => (kind === "pasar" ? "pagi" : "senja");

/** three equal shots; the beats inside each are fractions of `seconds` (mirrored by story.ts and the score later) */
export const shotLength = (seconds: number) => Math.round((seconds * 30) / 3);
