// The studio's canonical data model. Everything the dashboard creates is stored as one of these three documents in
// library/ (characters, locations, scripts), and the renderer reads the same documents: a character is an exact
// Outfit + seed for toon.ts, so Pak Budi is byte-identical in every film that casts him.
import type { Outfit } from "./toon";

export type V3 = [number, number, number];
export type Build = "kid" | "adult" | "stout";
export type Waktu = "senja" | "pagi";
export type LocKind = "sawah" | "pasar" | "kamar" | "gang" | "sekolah" | "ruangguru";
export type Action = "berdiri" | "melambai" | "tertawa" | "menunjuk" | "berjalan" | "berlari"
  | "marah" | "kaget" | "takut" | "usil" | "malu" | "menawarkan"
  /** the panic pack: sleeping (overhead scenes), waking up, the alarm, the shower sprint, the collar-through-a-necktie dash, the finish line */
  | "tidur" | "bangun" | "panik" | "mandi" | "berpakaian" | "finish" | "tertunduk"
  /** the signal quest: holding the phone up high searching for bars (a running march when the scene gives a `to`),
   *  and recording a voice note into the phone held in front of the mouth */
  | "sinyal" | "pesan"
  /** the teacher-room comedy: sitting on the sofa, floating in, and the polite haunting of two very real parents */
  | "duduk" | "melayang" | "menghantui";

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
  { id: "tidur", label: "Tidur (kamera dari atas)" },
  { id: "bangun", label: "Bangun" },
  { id: "panik", label: "Panik" },
  { id: "mandi", label: "Mandi (kilat)" },
  { id: "berpakaian", label: "Berpakaian terburu-buru" },
  { id: "finish", label: "Finish (penuh kemenangan)" },
  { id: "tertunduk", label: "Tertunduk pasrah" },
  { id: "sinyal", label: "Cari sinyal (angkat HP)" },
  { id: "pesan", label: "Rekam voice note (HP)" },
  { id: "duduk", label: "Duduk (sofa)" },
  { id: "melayang", label: "Melayang" },
  { id: "menghantui", label: "Menghantui" },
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
  /** kamar: a wall clock over the bed (the story's "jam 06:55") */
  jam?: boolean;
  /** sekolah: painted school sign + name over the gate */
  papan?: boolean;
  /** sekolah: the iron gate leaves are shut across the drive (a Sunday / holiday school) */
  gerbangTutup?: boolean;
  /** ruangguru: the whiteboard behind the teacher's desk */
  papanTulis?: boolean;
  /** ruangguru: the parents' sofa against the back wall (the reveal) */
  sofa?: boolean;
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
/** optional per-shot actions: a shot list, one action per shot (the film splits its duration into `shotCount` shots) */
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

/** how a scene is framed: `auto` picks the set's house framing, `lebar` wide, `sedang` medium tracking,
 *  `dekat` close-up, `atas` top-down (sleeping), `zoom` push-in on a focus object (clock / gate), `depan` front-facing
 *  follow camera for someone running toward the lens */
export type CameraRecipe = "auto" | "lebar" | "sedang" | "dekat" | "atas" | "zoom" | "depan";

export const CAMERAS: { id: CameraRecipe; label: string }[] = [
  { id: "auto", label: "Otomatis (set)" },
  { id: "lebar", label: "Wide (lebar)" },
  { id: "sedang", label: "Medium" },
  { id: "dekat", label: "Close-up (dekat)" },
  { id: "atas", label: "Dari atas (atas)" },
  { id: "zoom", label: "Zoom objek (zoom)" },
  { id: "depan", label: "Depan, dikejar kamera (depan)" },
];

/** objects a `zoom` scene can push in on: the bedroom wall clock, the school gate, or the teacher room's sofa */
export type FocusObject = "jam" | "gerbang" | "sofa";

/** one character's blocking inside a scene. `at` is where they stand at the scene's first frame; `to` (optional)
 *  glides them to that ground point by the scene's last frame (a runner crossing the gang); `enter`/`leave` hide them
 *  outside a scene-local time window (seconds). */
export type SceneCast = {
  characterId: string;
  action: Action;
  at: [number, number];
  facing: 1 | -1;
  to?: [number, number];
  enter?: number;
  leave?: number;
  /** a storyboard prop the actor keeps in their right hand whatever they are playing (the phone with its airplane badge) */
  prop?: "phone";
};

/** a staged effect at scene-local time `at` (seconds): `ciprat` is a bucket of water flung across the runner,
 *  `poof` is the little smoke puff the two parents arrive in (optionally placed at x/z on the set) */
export type SceneFx = { kind: "ciprat" | "poof"; at: number; side?: -1 | 1; x?: number; z?: number };

/** one scene of a multi-location film: its own set (`locationId`), duration, camera recipe and cast. A film without
 *  `scenes` keeps the classic single-location behaviour (the shot list comes from `seconds` alone). */
export type SceneSpec = {
  id: string;
  title: string;
  locationId: string;
  seconds: number;
  camera: CameraRecipe;
  /** object a `zoom` scene pushes in on (defaults to the set's landmark: clock in a bedroom, gate at a school) */
  focusObject?: FocusObject;
  /** who the medium / close / front camera follows (default: the scene's first cast member) */
  focusCharacterId?: string;
  cast: SceneCast[];
  fx?: SceneFx[];
  note?: string;
};

export type ScriptSpec = {
  id: string;
  title: string;
  prompt: string;
  locationId: string;
  cast: CastEntry[];
  /** multi-location storyboard: when present it is the film's timeline (one scene = one shot, in order), and each
   *  scene casts its own characters on its own set. `cast` then lists everyone in the film for props + dialogue. */
  scenes?: SceneSpec[];
  /** film time (s) the last scene freezes into a still (the comedy button); captions + audio keep running */
  freezeAt?: number;
  set?: SetPiece[];
  /** a mid-shot turn for one character: from `at` seconds on they play `action` instead of the shot's action.
   *  The comedy "plot twist" lives here — the angry vendor suddenly starts offering a discount. */
  twist?: Twist;
  /** spoken lines: synthesized to a voice track by templates/audio/studio_score.py and shown as captions in StudioFilm.
   *  `tone` picks the delivery style: jual = salesy, kesal = scolding, usil = cheeky, takut, kaget, biasa. */
  dialog?: DialogLine[];
  /** film length; the shots split it evenly (3 shots up to 18 s, up to 8 shots for longer films) */
  seconds: number;
  /** locked per-scene frame lengths (the score reads this list to land cues on the picture; omitted = derived from
   *  the scene seconds). Written by the dashboard / scorer when a storyboard is saved. */
  shots?: number[];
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
  /** primary location (the only set of a single-location film, or the first scene's set) */
  location: LocationSpec;
  /** every set a multi-scene film uses, so each scene can render its own location (defaults to [location]) */
  locations?: LocationSpec[];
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
export const SKINS = ["#ebbb92", "#f5c9a0", "#ecd0b6", "#c99067", "#e8ddcc"] as const;
export const SKIN_LABEL: Record<string, string> = {
  "#ebbb92": "sawo matang",
  "#f5c9a0": "langsat",
  "#ecd0b6": "putih",
  "#c99067": "gelap",
  "#e8ddcc": "pucat (hantu)",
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
  // an SMA student: grey/white uniform, black curly hair, a backpack (the black BIMA short's hero)
  pelajar: { role: "pelajar", build: "adult", scale: 0.97, outfit: { jacket: "#e6e4de", pants: "#8e9199", boots: "#2a2320", hat: "hair", hair: "#1b181a", buttons: "#3a3f4a", shorts: false } },
  // a teacher in a batik shirt and glasses (the teacher-room comedy)
  guru: { role: "guru", build: "adult", scale: 1, outfit: { jacket: "#8a6a4a", pants: "#3b4a63", boots: "#2a2320", hat: "hair", hair: "#2a2320", batik: "#e6c68e", glasses: true, moustache: "#3a2a20" } },
};

export const defaultFlags = (kind: LocKind): LocationFlags =>
  kind === "sawah"
    ? { padi: true, warung: true, bendera: true, rumah: 3, los: 0, palem: 7 }
    : kind === "kamar"
      ? { padi: false, warung: false, bendera: false, rumah: 0, los: 0, palem: 0, jam: true }
      : kind === "gang"
        ? { padi: false, warung: true, bendera: true, rumah: 5, los: 0, palem: 2 }
        : kind === "sekolah"
          ? { padi: false, warung: false, bendera: true, rumah: 1, los: 0, palem: 3, papan: true }
          : kind === "ruangguru"
            ? { padi: false, warung: false, bendera: false, rumah: 0, los: 0, palem: 0, jam: true, papanTulis: true, sofa: true }
            : { padi: false, warung: false, bendera: true, rumah: 2, los: 8, palem: 5 };

export const defaultWaktu = (kind: LocKind): Waktu => (kind === "sawah" ? "senja" : "pagi");

/** how many shots a film of `seconds` has: short films keep the three-shot recipe, long ones get one shot per story beat */
export const SHORT_SHOTS = 3;
export const shotCountOf = (seconds: number) => (seconds <= 18 ? SHORT_SHOTS : Math.min(8, Math.round(seconds / 7.5)));

/** shot lengths in frames: equal shares of the film, the remainder spread over the last shots (sums exactly to the film) */
export const shotFrames = (seconds: number) => {
  const n = shotCountOf(seconds), total = Math.round(seconds * 30), base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => base + (i >= n - (total - base * n) ? 1 : 0));
};

/** the beats inside each shot are fractions of that shot (mirrored by story.ts and the score later) */
export const shotLength = (seconds: number) => shotFrames(seconds)[0];

/** the frame length of every scene of a storyboard: rounded scene seconds, with the last scene absorbing the rounding
 *  so the scenes add up to exactly round(seconds * 30) frames (what the score's `shots` list stores) */
export const sceneFrames = (scenes: { seconds: number }[], seconds: number): number[] => {
  const total = Math.round(seconds * 30);
  if (!scenes.length) return [];
  const out = scenes.map((s, i) => (i < scenes.length - 1 ? Math.max(1, Math.round(s.seconds * 30)) : 0));
  const rest = total - out.slice(0, -1).reduce((a, b) => a + b, 0);
  out[out.length - 1] = Math.max(1, rest);
  return out;
};
