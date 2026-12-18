import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { SEED_CHARACTERS, SEED_LOCATIONS, SEED_SCRIPTS } from "./templates/studio/seed";
import { ROLE_PRESETS } from "./templates/studio/spec";
import type {
  AttributeProposal, AttributeRequest, CharacterSpec, CharacterVoice, FilmProps, LocationSpec, Outfit, ScriptSpec,
} from "./templates/studio/spec";
import { parseCharacter } from "./src/studio/parse";

// ---------------------------------------------------------------------------------------------------------------
// the studio library: documents on disk under public/library, so the dashboard (dev server) and the Remotion CLI
// (render) read the same JSON. The API is dev-only; a build ships whatever is on disk as static files.
// ---------------------------------------------------------------------------------------------------------------
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LIB = path.join(ROOT, "public", "library");
const KINDS = ["characters", "locations", "scripts"] as const;
type Kind = (typeof KINDS)[number];
const isKind = (s: string | undefined): s is Kind => KINDS.includes(s as Kind);

const SEEDS: Record<Kind, { id: string }[]> = {
  characters: SEED_CHARACTERS,
  locations: SEED_LOCATIONS,
  scripts: SEED_SCRIPTS,
};
const dirOf = (k: Kind) => path.join(LIB, k);
const fileOf = (k: Kind, id: string) => path.join(dirOf(k), `${id}.json`);

/** first run: the library opens with a small, consistent company (the seed docs in templates/studio/seed.ts) */
const ensureLibrary = () => {
  fs.mkdirSync(path.join(LIB, "films"), { recursive: true });
  fs.mkdirSync(path.join(LIB, "audio"), { recursive: true });
  for (const k of KINDS) {
    fs.mkdirSync(dirOf(k), { recursive: true });
    if (fs.readdirSync(dirOf(k)).some((f) => f.endsWith(".json"))) continue;
    for (const doc of SEEDS[k]) fs.writeFileSync(fileOf(k, doc.id), `${JSON.stringify(doc, null, 2)}\n`);
  }
};

const readKind = <T,>(k: Kind): T[] =>
  fs.existsSync(dirOf(k))
    ? fs.readdirSync(dirOf(k)).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dirOf(k), f), "utf8")) as T)
    : [];

/** synthesize the script's comedy score (templates/audio/studio_score.py) into public/library/audio/<id>.wav */
const scoreAudio = (id: string) => {
  const py = process.env.PYTHON || "python";
  const r = spawnSync(py, [path.join("templates", "audio", "studio_score.py"), id], { cwd: ROOT, encoding: "utf8" });
  const wav = path.join(LIB, "audio", `${id}.wav`);
  if (r.status !== 0 || !fs.existsSync(wav)) {
    return { audio: undefined as string | undefined, error: (r.stderr || r.stdout || "skor gagal").trim().split(/\r?\n/).slice(-4).join(" | ") };
  }
  return { audio: `library/audio/${id}.wav`, error: "" };
};

const readBody = (req: import("node:http").IncomingMessage) => new Promise<Record<string, unknown>>((done, fail) => {
  let s = "";
  req.on("data", (c) => { s += c; if (s.length > 2_000_000) fail(new Error("body too large")); });
  req.on("end", () => { try { done(JSON.parse(s || "{}")); } catch (e) { fail(e); } });
  req.on("error", fail);
});

const send = (res: import("node:http").ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
};

const filmCommand = (id: string) =>
  `npx remotion render src/remotion.tsx StudioFilm out/naskah/${id}.mp4 --props=public/library/films/${id}.json --gl=angle --concurrency 3`;

// ---------------------------------------------------------------------------------------------------------------
// Setting menu: named voice style (templates/audio/voice_styles.json) + AI integration (Classai Router / DeepSeek).
// Secrets live only in .env.local (git-ignored); the browser only ever sees whether a key is set and a masked tail.
// ---------------------------------------------------------------------------------------------------------------
const ENV_FILE = path.join(ROOT, ".env.local");
const STYLE_FILE = path.join(ROOT, "templates", "audio", "voice_styles.json");
const VOICE_DIR = path.join(LIB, "audio", "voice");
const ATTR_DIR = path.join(LIB, "attribute-requests");
const AI_DEFAULTS = { baseUrl: "https://router.classai.id/v1", model: "deepseek-v4.1-flash" };

const readEnvLocal = (): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!fs.existsSync(ENV_FILE)) return out;
  for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
};

/** update keys in .env.local, keeping comments and other lines; null removes the key */
const patchEnvLocal = (updates: Record<string, string | null>) => {
  const lines = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, "utf8").replace(/\r\n/g, "\n").split("\n") : [];
  const todo = new Map(Object.entries(updates));
  const quote = (v: string) => (/[\s#"']/.test(v) ? `"${v.replace(/"/g, '\\"')}"` : v);
  const next: string[] = [];
  for (const line of lines) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m && todo.has(m[1])) {
      const v = todo.get(m[1]);
      todo.delete(m[1]);
      if (v !== null) next.push(`${m[1]}=${quote(v)}`);
    } else next.push(line);
  }
  while (next.length && next[next.length - 1] === "") next.pop();
  for (const [k, v] of todo) if (v !== null) next.push(`${k}=${quote(v)}`);
  fs.writeFileSync(ENV_FILE, `${next.join("\n")}\n`);
};

const maskKey = (key: string) => {
  if (!key) return "";
  if (key.length <= 10) return "••••••";
  return `${key.slice(0, 5)}…${key.slice(-4)}`;
};

/** ordered Gemini TTS keys from GEMINI_API_KEYS, GEMINI_API_KEY and GEMINI_API_KEY_<n> (values never leave .env.local) */
const geminiKeys = (env: Record<string, string>): string[] => {
  const keys: string[] = [];
  const add = (raw?: string) => {
    for (const part of String(raw || "").split(/[,;\s]+/)) if (part && !keys.includes(part)) keys.push(part);
  };
  add(env.GEMINI_API_KEYS);
  add(env.GEMINI_API_KEY);
  Object.keys(env)
    .filter((k) => /^GEMINI_API_KEY_\d+$/.test(k))
    .sort((a, b) => Number(a.replace(/\D/g, "")) - Number(b.replace(/\D/g, "")))
    .forEach((k) => add(env[k]));
  return keys;
};

type AiCfg = { baseUrl: string; model: string; apiKey: string };
const readAiConfig = (): AiCfg => {
  const env = readEnvLocal();
  return {
    baseUrl: (env.CLASSAI_BASE_URL || AI_DEFAULTS.baseUrl).replace(/\/+$/, ""),
    model: (env.CLASSAI_MODEL || AI_DEFAULTS.model).trim(),
    apiKey: (env.CLASSAI_API_KEY || "").trim(),
  };
};

const publicAiConfig = () => {
  const c = readAiConfig();
  const env = readEnvLocal();
  const gkeys = geminiKeys(env);
  return {
    provider: "Classai Router (OpenAI-compatible)",
    baseUrl: c.baseUrl, model: c.model, keySet: !!c.apiKey, keyMask: maskKey(c.apiKey),
    defaults: AI_DEFAULTS, endpointDocs: "https://router.classai.id/docs/endpoint",
    geminiKeySet: gkeys.length > 0, geminiKeys: gkeys.length,
    geminiModelEnv: (env.GEMINI_TTS_MODEL || "").trim(),
    voiceStyleEnv: (env.STUDIO_VOICE_STYLE || "").trim(),
    envFile: ".env.local",
  };
};

const runPyJson = (script: string, args: string[], input?: string, timeoutMs = 180000): Record<string, unknown> => {
  const py = process.env.PYTHON || "python";
  const r = spawnSync(py, [path.join("templates", "audio", script), ...args], {
    cwd: ROOT, encoding: "utf8", input: input ?? "", timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024,
  });
  const out = (r.stdout || "").trim();
  const lastLine = out.split(/\r?\n/).filter(Boolean).pop() || "";
  try {
    return JSON.parse(lastLine) as Record<string, unknown>;
  } catch {
    throw new Error((r.stderr || out || `${script} gagal dijalankan`).trim().split(/\r?\n/).slice(-4).join(" | "));
  }
};

const voiceCatalog = () => {
  try {
    const data = runPyJson("studio_voice.py", ["catalog"], undefined, 60000);
    const env = readEnvLocal();
    return {
      ...data,
      envOverrides: {
        model: (env.GEMINI_TTS_MODEL || "").trim(),
        style: (env.STUDIO_VOICE_STYLE || "").trim(),
        tts: (env.STUDIO_TTS || "").trim(),
        maxPause: (env.GEMINI_TTS_MAX_PAUSE || "").trim(),
      },
    };
  } catch (e) {
    return { error: String(e instanceof Error ? e.message : e) };
  }
};

const voiceInfoCache = new Map<string, unknown>();
const voiceInfo = (character: CharacterSpec, tone: string) => {
  const key = createHash("sha1").update(JSON.stringify({ character, tone })).digest("hex");
  if (voiceInfoCache.has(key)) return voiceInfoCache.get(key);
  const info = runPyJson("studio_voice.py", ["info"], JSON.stringify({ character, tone }), 60000);
  if (voiceInfoCache.size > 200) voiceInfoCache.clear();
  voiceInfoCache.set(key, info);
  return info;
};

const voicePreview = (character: CharacterSpec, tone: string, text: string) => {
  fs.mkdirSync(VOICE_DIR, { recursive: true });
  const hash = createHash("sha1").update(JSON.stringify({ character, tone, text })).digest("hex").slice(0, 12);
  const outPath = path.join(VOICE_DIR, `pv-${hash}.wav`);
  const res = runPyJson("studio_voice.py", ["preview", outPath], JSON.stringify({ character, tone, text }), 180000);
  if (res.ok === false) return res;
  const stat = fs.statSync(outPath);
  return { ...res, url: `/library/audio/voice/pv-${hash}.wav?v=${Math.round(stat.mtimeMs)}` };
};

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
const callAI = async (messages: ChatMessage[], opt: { json?: boolean; maxTokens?: number; temperature?: number; cfg?: AiCfg } = {}) => {
  const cfg = opt.cfg ?? readAiConfig();
  if (!cfg.apiKey) throw new Error("API key Classai belum diisi. Buka menu Setting → Integrasi AI, tempel API key, lalu klik Simpan.");
  const url = `${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const bodyBase = { model: cfg.model, messages, temperature: opt.temperature ?? 0.2, max_tokens: opt.maxTokens ?? 1200 };
  const once = async (jsonMode: boolean) => {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify(jsonMode ? { ...bodyBase, response_format: { type: "json_object" } } : bodyBase),
      signal: AbortSignal.timeout(90_000),
    });
    const text = await r.text();
    let data: Record<string, unknown> | null = null;
    try { data = JSON.parse(text) as Record<string, unknown>; } catch { /* non-JSON gateway page */ }
    return { ok: r.ok, status: r.status, statusText: r.statusText, data, text };
  };
  let res = await once(!!opt.json);
  // some OpenAI-compatible routes reject response_format: retry once without it
  if (!res.ok && opt.json && res.status === 400) res = await once(false);
  if (!res.ok) {
    const err = (res.data?.error as { message?: string } | undefined)?.message
      ?? (typeof res.data?.message === "string" ? res.data.message : "")
      ?? "";
    throw new Error(`Classai ${res.status}: ${err || res.text.slice(0, 240) || res.statusText}`);
  }
  const choices = res.data?.choices as { message?: { content?: unknown } }[] | undefined;
  const raw = choices?.[0]?.message?.content;
  const content = typeof raw === "string" ? raw
    : Array.isArray(raw) ? raw.map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text?: unknown }).text ?? "") : "")).join("")
      : "";
  const model = typeof res.data?.model === "string" ? res.data.model : cfg.model;
  return { content, model, usage: res.data?.usage ?? null };
};

/** validate + normalise the JSON a model returns for a character sheet; unknown / malformed fields are ignored */
const HEX = /^#[0-9a-fA-F]{6}$/;
const AI_ROLES = Object.keys(ROLE_PRESETS);
const AI_ACTORS = ["muslimah", "ibu", "pemudi", "nenek", "anak", "bapak", "kakek", "pria", "wanita"];
const AI_HATS = ["peci", "cap", "hair", "tophat", "bonnet", "caping", "shako", "shako_tall"];
const hexOr = (v: unknown): string | undefined => (typeof v === "string" && HEX.test(v.trim()) ? v.trim().toLowerCase() : undefined);
const strOr = (v: unknown, max = 120): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

const characterFromAI = (prompt: string, rawText: string) => {
  let cleaned = rawText.trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) cleaned = fence[1].trim();
  const a = cleaned.indexOf("{"), b = cleaned.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("Jawaban AI bukan JSON; coba lagi.");
  let obj: Record<string, unknown>;
  try { obj = JSON.parse(cleaned.slice(a, b + 1)) as Record<string, unknown>; } catch { throw new Error("JSON dari AI tidak bisa dibaca; coba lagi."); }
  const notes: string[] = [];
  const base = parseCharacter(prompt);
  const role = typeof obj.role === "string" && AI_ROLES.includes(obj.role) ? obj.role : base.role;
  const pres = ROLE_PRESETS[role] ?? ROLE_PRESETS.bapak;
  if (typeof obj.role === "string" && !AI_ROLES.includes(obj.role)) notes.push(`peran "${obj.role}" tidak dikenal`);
  type BuildLite = "adult" | "stout" | "kid";
  const build: BuildLite = obj.build === "kid" || obj.build === "stout" ? obj.build : obj.build === "adult" ? "adult" : (role === base.role ? base.outfit.build ?? pres.build : pres.build);
  const scaleRaw = typeof obj.scale === "number" && Number.isFinite(obj.scale) ? obj.scale : undefined;
  let scale = scaleRaw !== undefined ? Math.max(0.7, Math.min(1.2, scaleRaw)) : (build === "kid" ? 0.8 : role === base.role ? base.scale : pres.scale);
  if (build === "kid" && scale > 0.9) scale = 0.8;
  if (build !== "kid" && scale < 0.9) scale = 1;
  const seed = typeof obj.seed === "number" && Number.isFinite(obj.seed) ? Math.max(1, Math.min(7, Math.round(obj.seed))) : base.seed;
  const outfit: Outfit = {
    skin: "#ebbb92", build, ...pres.outfit,
    ...(role === base.role ? base.outfit : {}),
  } as Outfit;
  outfit.build = build;
  const o = obj.outfit && typeof obj.outfit === "object" ? obj.outfit as Record<string, unknown> : {};
  for (const k of ["jacket", "pants", "boots", "cap", "hair", "hijab"] as const) {
    const v = hexOr(o[k]);
    if (v) (outfit as unknown as Record<string, string>)[k] = v;
  }
  if ("hat" in o) {
    if (o.hat === null || o.hat === "") outfit.hat = null;
    else if (typeof o.hat === "string" && AI_HATS.includes(o.hat)) outfit.hat = o.hat;
    else if (o.hat !== undefined) notes.push(`topi "${String(o.hat)}" tidak didukung`);
  }
  for (const k of ["dress", "batik", "moustache", "beard", "apron", "crown"] as const) {
    if (!(k in o)) continue;
    const v = hexOr(o[k]);
    if (v) (outfit as unknown as Record<string, string | undefined>)[k] = v;
    else if (o[k] === null || o[k] === "") (outfit as unknown as Record<string, string | undefined>)[k] = undefined;
  }
  const skinChoice = ["#ebbb92", "#f5c9a0", "#ecd0b6", "#c99067"];
  if (hexOr(o.skin) && skinChoice.includes(hexOr(o.skin)!)) outfit.skin = hexOr(o.skin);
  if (typeof o.glasses === "boolean") outfit.glasses = o.glasses;
  if (typeof o.shorts === "boolean") outfit.shorts = o.shorts;
  if (outfit.hat === "cap" || outfit.hat === "caping") outfit.cap = outfit.cap ?? "#c8a35a";
  if (outfit.hat === "hair") outfit.hair = outfit.hair ?? "#221d20";
  if (outfit.hat === "bonnet") outfit.hijab = outfit.hijab ?? "#e9cf8f";
  // voice suggestion (optional): only known actors / safe ids
  const voice: CharacterVoice = {};
  if (obj.voice && typeof obj.voice === "object") {
    const v = obj.voice as Record<string, unknown>;
    if (typeof v.actor === "string" && AI_ACTORS.includes(v.actor)) voice.actor = v.actor;
    const g = v.gemini && typeof v.gemini === "object" ? v.gemini as Record<string, unknown> : null;
    if (g) {
      const gem: NonNullable<CharacterVoice["gemini"]> = {};
      const gv = strOr(g.voice, 64);
      if (gv && /^[A-Za-z0-9_-]{2,64}$/.test(gv)) gem.voice = gv;
      const gs = strOr(g.style, 160);
      if (gs) gem.style = gs;
      if (Object.keys(gem).length) voice.gemini = gem;
    }
    if (v.provider === "gemini" || v.provider === "edge") voice.provider = v.provider;
  }
  const nameRaw = strOr(obj.name, 40);
  // keep the honorific if the prompt gave one and the model dropped it
  let name = nameRaw || base.name;
  const honor = prompt.match(/\b(Pak|Bapak|Bu|Ibu|Mas|Mbak|Kak|Nenek|Kakek)\s+([A-Z][a-z]+)/);
  if (honor && !new RegExp(`^(${honor[1]}|${honor[1] === "Bu" ? "Ibu" : honor[1] === "Ibu" ? "Bu" : honor[1]}|${honor[1] === "Pak" ? "Bapak" : honor[1] === "Bapak" ? "Pak" : honor[1]})\\b`, "i").test(name)) {
    const first = name.replace(/^(Bu|Ibu|Pak|Bapak|Mas|Mbak|Kak|Nenek|Kakek)\s+/i, "");
    name = `${honor[1]} ${first}`.slice(0, 40);
  }
  const aiNote = strOr(obj.notes, 240);
  // models sometimes answer "tidak ada permintaan khusus" or explain what WAS mapped in `notes`; neither is an
  // unsupported attribute, and the second one even hides real ones behind a false "belum dipahami" warning
  const metaNote = !aiNote
    || /^(tidak|tak)\s+ada\b/i.test(aiNote)
    || /^none\b/i.test(aiNote)
    || /^(semua|seluruh)\b.*\b(didukung|dipahami|bisa|tertangani)\b/i.test(aiNote)
    || /\b(didukung|dipetakan ke|sudah diisi|dikenali|diwakili|digambar)\b/i.test(aiNote);
  if (aiNote && !metaNote) notes.push(aiNote);
  const unsupported = Array.from(new Set([...(base.unsupported ?? []), ...notes])).slice(0, 8);
  const draft: CharacterSpec = {
    id: "", name, role, prompt: strOr(obj.prompt, 400) || base.prompt, outfit, seed, scale,
    ...(Object.keys(voice).length ? { voice } : {}),
    unsupported, createdAt: "",
  };
  return draft;
};

// `notes` hanya untuk hal yang TIDAK bisa digambar; jangan menjelaskan yang sudah dipetakan (isi "tidak ada" bila
// semuanya tertangani) dan jangan menyalin ulang daftar "belum dipahami".
const AI_SYSTEM = `
Kamu adalah perancang karakter untuk "Studio Kampung", film kartun 2D Indonesia.
Karakter digambar oleh mesin tetap (toon.ts) dengan atribut terbatas di bawah. Jangan mengarang atribut di luar daftar.
Balas HANYA satu objek JSON valid (tanpa teks lain) dengan bentuk:
{
  "name": string,            // nama panggilan dalam bahasa Indonesia; WAJIB pertahankan sapaan (Bu, Ibu, Pak, Bapak, Mas, Mbak, Kak, Nenek, Kakek) bila ada di prompt, mis. "Bu Dwi"
  "role": "bapak"|"ibu"|"anak"|"kakek"|"nenek"|"pedagang"|"tentara"|"pemuda"|"pemudi"|"muslimah",
  "prompt": string,          // satu kalimat ringkas bahasa Indonesia tentang rupa & pakaiannya
  "build": "adult"|"stout"|"kid",   // kid = anak-anak
  "scale": number,           // 0.8 untuk anak, 1 untuk dewasa
  "seed": integer 1..7,      // bentuk kepala, pilih yang cocok
  "outfit": {
    "skin": "#ebbb92"|"#f5c9a0"|"#ecd0b6"|"#c99067",
    "jacket": "#rrggbb",     // warna kemeja/kebaya/baju
    "pants": "#rrggbb",      // warna celana/rok
    "boots": "#rrggbb",      // warna sepatu/sandal
    "hat": null|"peci"|"cap"|"hair"|"tophat"|"bonnet"|"caping"|"shako"|"shako_tall",  // bonnet = kerudung/hijab, hair = rambut terlihat, caping = topi jerami
    "cap": "#rrggbb",        // warna topi bila hat cap/caping
    "hair": "#rrggbb",       // warna rambut bila hat hair
    "hijab": "#rrggbb",      // warna kerudung bila hat bonnet
    "dress": "#rrggbb"|null, // warna gamis/gaun panjang (null bila tidak memakai)
    "batik": "#rrggbb"|null, // warna motif batik (null bila tidak ada)
    "moustache": "#rrggbb"|null,
    "beard": "#rrggbb"|null, // jenggot/brewok
    "apron": "#rrggbb"|null, // celemek
    "crown": "#rrggbb"|null, // mahkota (dipakai di atas topi apa pun)
    "glasses": boolean,      // kacamata
    "shorts": boolean        // celana pendek
  },
  "voice": {                 // opsional; isi hanya bila prompt menyebut suara atau aktor yang jelas cocok
    "actor": "muslimah"|"ibu"|"pemudi"|"nenek"|"anak"|"bapak"|"kakek"|"pria"|"wanita",
    "gemini": { "voice": string, "style": string }   // voice mis. "id-id-podcaster-2"; style 2-5 kata Inggris (mis. "warm, lively, expressive")
  },
  "notes": string            // catatan singkat bila ada permintaan yang tidak didukung mesin (mis. kumis melintir, baju terbang)
}
Aturan penting:
- Warna HARUS hex "#rrggbb" yang enak dipandang untuk kartun; nurut warna yang disebut prompt.
- "anak"/"kid": build "kid", scale 0.8.
- "kakek"/"nenek": build "stout".
- Jangan menyalin atribut yang tidak disebut; pilih default wajar sesuai peran.
- Jika prompt menyebut nama tanpa sapaan (mis. "Sari"), pakai nama itu; jika tanpa nama, pakai sapaan peran ("Bapak", "Ibu", dst.).
- Balas JSON murni, tanpa blok kode.`;

const validateCharacterDoc = (doc: unknown): string => {
  if (!doc || typeof doc !== "object") return "dokumen tidak valid";
  const d = doc as Partial<CharacterSpec>;
  if (typeof d.name !== "string" || !d.name.trim()) return "nama karakter wajib diisi";
  if (d.name.length > 60) return "nama karakter terlalu panjang";
  if (typeof d.role !== "string" || !d.role.trim()) return "peran karakter wajib diisi";
  const o = d.outfit as Partial<Outfit> | undefined;
  if (!o || typeof o !== "object") return "outfit karakter wajib ada";
  for (const k of ["jacket", "pants", "boots"] as const) {
    if (typeof o[k] !== "string" || !HEX.test(o[k] as string)) return `warna ${k} harus hex #rrggbb`;
  }
  for (const k of ["skin", "cap", "hair", "hijab", "dress", "batik", "moustache", "beard", "apron", "crown"] as const) {
    if (o[k] !== undefined && o[k] !== null && (typeof o[k] !== "string" || !HEX.test(o[k] as string))) return `warna ${k} harus hex #rrggbb`;
  }
  if (o.build && !["adult", "stout", "kid"].includes(o.build)) return "build tidak dikenal";
  if (typeof d.seed !== "number" || d.seed < 1 || d.seed > 7) return "seed harus 1..7";
  if (typeof d.scale !== "number" || d.scale < 0.7 || d.scale > 1.2) return "skala harus 0.7..1.2";
  if (d.voice && typeof d.voice === "object") {
    const v = d.voice as CharacterVoice;
    if (v.gemini?.voice && !/^[A-Za-z0-9_-]{2,64}$/.test(v.gemini.voice)) return "id suara Gemini tidak valid";
  }
  return "";
};

// ---- "atribut baru" requests: the dashboard asks AI for a brief, a coding agent implements it in toon.ts ----
const ATTR_FIELDS = new Set([
  "jacket", "pants", "boots", "hat", "belt", "buttons", "rifle", "sash", "sword", "moustache", "skin", "head",
  "cap", "hair", "dress", "hijab", "build", "batik", "shorts", "glasses", "beard", "apron", "crown",
]);
const ATTR_PLACEMENTS = ["head", "face", "torso", "waist", "hands", "feet", "back"] as const;
const ATTR_KINDS = ["color", "boolean", "enum"] as const;

const jsonObject = (rawText: string): Record<string, unknown> => {
  let cleaned = rawText.trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) cleaned = fence[1].trim();
  const a = cleaned.indexOf("{"), b = cleaned.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("Jawaban AI bukan JSON; coba lagi.");
  try { return JSON.parse(cleaned.slice(a, b + 1)) as Record<string, unknown>; } catch {
    throw new Error("JSON dari AI tidak bisa dibaca; coba lagi.");
  }
};

const attributeFromAI = (needs: string[], rawText: string): AttributeProposal => {
  const obj = jsonObject(rawText);
  const key = strOr(obj.key, 32);
  if (!key || !/^[a-z][A-Za-z0-9]{1,31}$/.test(key)) throw new Error("AI mengusulkan key atribut yang tidak valid; coba lagi.");
  if (ATTR_FIELDS.has(key)) throw new Error(`AI mengusulkan field yang sudah ada (${key}); coba lagi.`);
  const kind = ATTR_KINDS.find((k) => k === obj.kind);
  if (!kind) throw new Error("AI tidak menyebut jenis atribut (color/boolean/enum); coba lagi.");
  const placement = ATTR_PLACEMENTS.find((p) => p === obj.placement);
  if (!placement) throw new Error("AI tidak menyebut letak atribut; coba lagi.");
  const keywords = Array.isArray(obj.keywords)
    ? Array.from(new Set(obj.keywords
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.toLowerCase().replace(/\s+/g, " ").trim())
      .filter((v) => v.length >= 2 && v.length <= 40)))
      .slice(0, 10)
    : [];
  if (!keywords.length) throw new Error("AI tidak memberi kata pemicu untuk atribut ini; coba lagi.");
  const values = kind === "enum" && Array.isArray(obj.values)
    ? obj.values.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean).slice(0, 12)
    : undefined;
  if (kind === "enum" && (!values || values.length < 2)) throw new Error("Atribut enum butuh minimal dua pilihan; coba lagi.");
  let example: AttributeProposal["example"];
  if (kind === "color") example = hexOr(obj.example) ?? "#d9a441";
  else if (kind === "boolean") example = typeof obj.example === "boolean" ? obj.example : true;
  else example = values?.includes(String(obj.example)) ? String(obj.example) : values![0];
  const wanted = String(obj.target ?? "").toLowerCase().trim();
  const target = (wanted && needs.find((n) => n.toLowerCase() === wanted))
    || (wanted && needs.find((n) => n.toLowerCase().includes(wanted) || wanted.includes(n.toLowerCase())))
    || (wanted && needs.find((n) => {
      const words = wanted.split(/\s+/).filter((w) => w.length > 3);
      return words.some((w) => n.toLowerCase().includes(w));
    }))
    || needs[0];
  return {
    key, label: strOr(obj.label, 60) ?? key, kind, ...(values ? { values } : {}), keywords, placement, target,
    summary: strOr(obj.summary, 400) ?? "", implementation: strOr(obj.implementation, 1600) ?? "",
    ui: strOr(obj.ui, 400) ?? "", example,
  };
};

const ATTRIBUTE_SYSTEM = `Kamu adalah perancang atribut visual untuk "Studio Kampung", film kartun 2D Indonesia yang digambar oleh mesin tetap (templates/studio/toon.ts).
Tugasmu: usulkan SATU atribut Outfit baru untuk permintaan yang belum didukung mesin.

Konteks mesin gambar:
- kanvas 2D 600x1000; telapak kaki di y=975; tinggi kepala/badan tergantung build (adult/kid/stout), jadi jelaskan posisi relatif terhadap tubuh, bukan koordinat mati.
- gaya: kartun flat, outline tinta tebal, warna hangat; digambar tampak depan (bodyFront) dan tampak samping (bodySide).
- atribut harus bisa digambar dari kedua sudut, atau jelaskan bila hanya terlihat dari depan.
- field Outfit yang SUDAH ada (jangan diusulkan lagi): ${Array.from(ATTR_FIELDS).join(", ")}.

Balas HANYA satu objek JSON valid (tanpa blok kode, tanpa teks lain):
{
  "key": "camelCase unik, mis. crown",
  "label": "nama atribut dalam bahasa Indonesia",
  "kind": "color" | "boolean" | "enum",
  "values": ["..."],              // hanya untuk enum, minimal 2
  "keywords": ["mahkota", "tiara", "..."],  // kata/frasa bahasa Indonesia yang mungkin ditulis pengguna
  "placement": "head" | "face" | "torso" | "waist" | "hands" | "feet" | "back",
  "target": "salin PERSIS salah satu frasa dari daftar belum dipahami",
  "summary": "satu-dua kalimat tentang bentuk dan kesannya",
  "implementation": "brief gambar konkret untuk coding agent: bentuk, posisi relatif, layer, warna default, tampak depan/samping",
  "ui": "kontrol dashboard yang perlu ditambahkan (toggle/warna/pilihan) dan labelnya",
  "example": "nilai contoh yang valid: #rrggbb untuk color, true/false untuk boolean, salah satu values untuk enum"
}

Aturan:
- Pilih satu atribut visual yang paling penting dari daftar belum dipahami; "target" boleh frasa dari deskripsi asli
  asalkan frasa itu masih termasuk salah satu entri daftar (mis. daftar "raja mahkota" -> target "mahkota emas").
- Warna harus hex "#rrggbb"; jangan mengusulkan atribut yang sudah ada.
- Kata pemicu harus unik dan tidak bentrok dengan kata yang sudah dipakai parser (mis. jangan "topi" untuk mahkota).
- Ringkas, konkret, dan bisa langsung dijadikan patch toon.ts + parse.ts.`;

const saveAttributeRequest = (request: AttributeRequest) => {
  fs.mkdirSync(ATTR_DIR, { recursive: true });
  const file = path.join(ATTR_DIR, `${request.id}.json`);
  fs.writeFileSync(file, `${JSON.stringify(request, null, 2)}\n`);
  return file;
};

const studioLibrary = () => ({
  name: "studio-library",
  buildStart() { ensureLibrary(); },
  configureServer(server: { middlewares: { use: (p: string, h: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, next: () => void) => void) => void } }) {
    ensureLibrary();
    server.middlewares.use("/api", (req, res, next) => {
      const url = new URL(req.url ?? "/", "http://studio.local");
      const parts = url.pathname.split("/").filter(Boolean);
      const fail = (e: unknown) => send(res, 500, { error: String(e instanceof Error ? e.message : e) });
      void (async () => {
        try {
          if (parts[0] === "library" && parts.length === 1 && req.method === "GET") {
            return send(res, 200, {
              characters: readKind<CharacterSpec>("characters"),
              locations: readKind<LocationSpec>("locations"),
              scripts: readKind<ScriptSpec>("scripts"),
              // scripts whose comedy score has been synthesized (so the dashboard preview can play it)
              audio: fs.existsSync(path.join(LIB, "audio"))
                ? fs.readdirSync(path.join(LIB, "audio")).filter((f) => f.endsWith(".wav")).map((f) => f.slice(0, -4))
                : [],
            });
          }
          if (parts[0] === "library" && isKind(parts[1])) {
            const kind = parts[1];
            const id = parts[2];
            if (!id && req.method === "POST") {
              const doc = await readBody(req) as { id?: string };
              if (!doc || typeof doc.id !== "string" || !/^[a-z0-9-]{1,64}$/.test(doc.id)) return send(res, 400, { error: "dokumen tanpa id yang sah" });
              if (kind === "characters") {
                const bad = validateCharacterDoc(doc);
                if (bad) return send(res, 400, { error: bad });
              }
              fs.writeFileSync(fileOf(kind, doc.id), `${JSON.stringify(doc, null, 2)}\n`);
              return send(res, 200, doc);
            }
            if (id && req.method === "DELETE") {
              if (fs.existsSync(fileOf(kind, id))) fs.unlinkSync(fileOf(kind, id));
              return send(res, 200, { deleted: id });
            }
          }
          if (parts[0] === "film" && req.method === "POST") {
            const { id } = await readBody(req);
            const script = readKind<ScriptSpec>("scripts").find((s) => s.id === id);
            if (!script) return send(res, 404, { error: "naskah tidak ada" });
            const allLocations = readKind<LocationSpec>("locations");
            const sceneLocIds = (script.scenes ?? []).map((s) => s.locationId);
            const location = allLocations.find((l) => l.id === script.locationId) ?? allLocations.find((l) => l.id === sceneLocIds[0]);
            if (!location) return send(res, 404, { error: "lokasi naskah tidak ada" });
            const locations = [location, ...allLocations.filter((l) => l.id !== location.id && sceneLocIds.includes(l.id))];
            const castIds = new Set(script.cast.map((e) => e.characterId));
            for (const s of script.scenes ?? []) for (const c of s.cast) castIds.add(c.characterId);
            const characters = readKind<CharacterSpec>("characters").filter((c) => castIds.has(c.id));
            // synthesize the comedy score next to the payload so the preview player has sound too
            const { audio, error: scoreError } = scoreAudio(script.id);
            // re-read after scoring: studio_score.py stores dialog[].dur (measured line lengths) in the script file, so
            // both the payload and the dashboard preview pick up caption timings that match the synthesized voices
            const scored = readKind<ScriptSpec>("scripts").find((s) => s.id === id) ?? script;
            const props: FilmProps = { script: scored, location, locations, characters, ...(audio ? { audio } : {}) };
            fs.mkdirSync(path.join(LIB, "films"), { recursive: true });
            fs.writeFileSync(path.join(LIB, "films", `${script.id}.json`), `${JSON.stringify(props, null, 2)}\n`);
            return send(res, 200, {
              propsFile: `public/library/films/${script.id}.json`,
              outFile: `out/naskah/${script.id}.mp4`,
              frames: Math.round(script.seconds * 30),
              audio: audio ?? null,
              scoreError: scoreError || undefined,
              script: scored,
              command: filmCommand(script.id),
            });
          }
          // ---- Setting menu: named voice style, AI integration (Classai Router / DeepSeek) ----
          if (parts[0] === "settings" && parts.length === 1 && req.method === "GET") {
            return send(res, 200, { ai: publicAiConfig(), voice: voiceCatalog() });
          }
          if (parts[0] === "settings" && parts[1] === "ai" && req.method === "POST") {
            const body = await readBody(req);
            const updates: Record<string, string | null> = {};
            let baseUrl = readAiConfig().baseUrl, model = readAiConfig().model;
            if (typeof body.baseUrl === "string") {
              const raw = body.baseUrl.trim().replace(/\/+$/, "") || AI_DEFAULTS.baseUrl;
              let u: URL;
              try { u = new URL(raw); } catch { return send(res, 400, { error: "Base URL tidak valid (contoh: https://router.classai.id/v1)" }); }
              if (u.protocol !== "https:" && u.protocol !== "http:") return send(res, 400, { error: "Base URL harus http/https" });
              baseUrl = raw;
              updates.CLASSAI_BASE_URL = raw;
            }
            if (typeof body.model === "string") {
              const m = body.model.trim() || AI_DEFAULTS.model;
              if (!/^[A-Za-z0-9._:\/-]{1,80}$/.test(m)) return send(res, 400, { error: "Nama model tidak valid" });
              model = m;
              updates.CLASSAI_MODEL = m;
            }
            if (typeof body.apiKey === "string" && body.apiKey.trim()) {
              const k = body.apiKey.trim();
              if (!/^[A-Za-z0-9._-]{8,200}$/.test(k)) return send(res, 400, { error: "Format API key tidak dikenali (hanya huruf, angka, titik, minus, garis bawah)" });
              updates.CLASSAI_API_KEY = k;
            }
            if (Object.keys(updates).length) patchEnvLocal(updates);
            return send(res, 200, { saved: Object.keys(updates), ai: publicAiConfig() });
          }
          if (parts[0] === "settings" && parts[1] === "voice-style" && req.method === "POST") {
            const body = await readBody(req);
            if (typeof body.style !== "string" || !/^[a-z0-9_-]{1,40}$/.test(body.style)) return send(res, 400, { error: "nama style tidak valid" });
            if (!fs.existsSync(STYLE_FILE)) return send(res, 404, { error: "templates/audio/voice_styles.json tidak ada" });
            const data = JSON.parse(fs.readFileSync(STYLE_FILE, "utf8")) as { active?: string; styles?: Record<string, unknown> };
            if (!data.styles || !(body.style in data.styles)) return send(res, 404, { error: `style "${body.style}" tidak ada di voice_styles.json` });
            data.active = body.style;
            fs.writeFileSync(STYLE_FILE, `${JSON.stringify(data, null, 2)}\n`);
            voiceInfoCache.clear();
            return send(res, 200, { active: body.style, voice: voiceCatalog() });
          }
          // ---- AI test + character draft through Classai Router (DeepSeek V4.1 Flash default) ----
          if (parts[0] === "ai" && parts[1] === "test" && req.method === "POST") {
            const body = await readBody(req);
            let cfg = readAiConfig();
            if (typeof body.baseUrl === "string" && body.baseUrl.trim()) cfg = { ...cfg, baseUrl: body.baseUrl.trim().replace(/\/+$/, "") };
            if (typeof body.model === "string" && body.model.trim()) cfg = { ...cfg, model: body.model.trim() };
            if (typeof body.apiKey === "string" && body.apiKey.trim()) cfg = { ...cfg, apiKey: body.apiKey.trim() };
            try { new URL(cfg.baseUrl); } catch { return send(res, 400, { error: "Base URL tidak valid" }); }
            const t0 = Date.now();
            const r = await callAI([
              { role: "system", content: "Kamu asisten yang menjawab sangat singkat." },
              { role: "user", content: "Balas hanya dengan satu kata: OK" },
            ], { maxTokens: 16, temperature: 0, cfg });
            const raw = r.content.trim();
            let reply = raw;
            if (!reply) reply = "(jawaban kosong)";
            return send(res, 200, { ok: true, model: r.model, reply: reply.slice(0, 120), latencyMs: Date.now() - t0, baseUrl: cfg.baseUrl, usage: r.usage });
          }
          if (parts[0] === "ai" && parts[1] === "character" && req.method === "POST") {
            const body = await readBody(req);
            const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 1200) : "";
            if (!prompt) return send(res, 400, { error: "Tulis deskripsi karakter dulu." });
            const taken = readKind<CharacterSpec>("characters").map((c) => c.name);
            const t0 = Date.now();
            const r = await callAI([
              { role: "system", content: AI_SYSTEM },
              { role: "user", content: `Nama yang sudah ada di perpustakaan (jangan dipakai ulang bila memungkinkan): ${taken.join(", ") || "-"}\n\nDeskripsi karakter yang diminta:\n${prompt}` },
            ], { json: true, maxTokens: 1600, temperature: 0.3 });
            const draft = characterFromAI(prompt, r.content);
            return send(res, 200, { draft, model: r.model, latencyMs: Date.now() - t0, usage: r.usage });
          }
          // ---- "atribut baru": AI drafts a brief for extending toon.ts; a coding agent applies it ----
          if (parts[0] === "attributes" && parts[1] === "propose" && req.method === "POST") {
            const body = await readBody(req);
            const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 1200) : "";
            const needs = Array.isArray(body.unsupported)
              ? Array.from(new Set(body.unsupported
                .filter((v): v is string => typeof v === "string")
                .map((v) => v.trim().slice(0, 120))
                .filter(Boolean)))
                .slice(0, 8)
              : [];
            if (!needs.length) return send(res, 400, { error: "Tidak ada atribut yang belum dipahami untuk diusulkan." });
            const characterName = typeof body.characterName === "string" ? body.characterName.trim().slice(0, 60) : "";
            const role = typeof body.role === "string" ? body.role.trim().slice(0, 40) : "";
            const t0 = Date.now();
            const r = await callAI([
              { role: "system", content: ATTRIBUTE_SYSTEM },
              { role: "user", content: `Karakter: ${characterName || "(tanpa nama)"}${role ? ` · peran ${role}` : ""}\nDeskripsi asli: ${prompt || "(tidak ada)"}\n\nBelum dipahami mesin gambar:\n${needs.map((n) => `- ${n}`).join("\n")}` },
            ], { json: true, maxTokens: 1200, temperature: 0.25 });
            const proposal = attributeFromAI(needs, r.content);
            const slug = proposal.key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`).replace(/[^a-z0-9-]/g, "").slice(0, 32) || "atribut";
            const request: AttributeRequest = {
              id: `${slug}-${Date.now().toString(36)}`,
              createdAt: new Date().toISOString(),
              status: "pending",
              prompt,
              characterName,
              needs,
              proposal,
              model: r.model,
            };
            const file = saveAttributeRequest(request);
            return send(res, 200, {
              request, model: r.model, latencyMs: Date.now() - t0,
              saved: path.relative(ROOT, file).split(path.sep).join("/"),
            });
          }
          // ---- character voice: resolved profile + "Coba suara" preview ----
          if (parts[0] === "voice" && parts[1] === "info" && req.method === "POST") {
            const body = await readBody(req);
            const ch = body.character && typeof body.character === "object" ? body.character as CharacterSpec : ({} as CharacterSpec);
            return send(res, 200, voiceInfo(ch, typeof body.tone === "string" ? body.tone : "biasa"));
          }
          if (parts[0] === "voice" && parts[1] === "preview" && req.method === "POST") {
            const body = await readBody(req);
            const ch = body.character && typeof body.character === "object" ? body.character as CharacterSpec : null;
            if (!ch) return send(res, 400, { error: "karakter tidak ada" });
            const text = typeof body.text === "string" ? body.text.trim() : "";
            if (!text) return send(res, 400, { error: "Teks pratinjau kosong." });
            const out = voicePreview(ch, typeof body.tone === "string" ? body.tone : "biasa", text.slice(0, 320));
            if (out.ok === false) return send(res, 502, { error: String(out.error || "suara gagal dibuat") });
            return send(res, 200, out);
          }
          next();
        } catch (e) { fail(e); }
      })();
    });
    // the market/sawah stills in /library are static files under public/, served by Vite itself
  },
});

export default defineConfig({
  plugins: [react(), studioLibrary()],
  // the dashboard does not read import.meta.env; keep Vite from watching the repo-root .env.local, because the
  // Setting menu writes it and a dev-server restart mid-save would interrupt saving / testing the AI key
  envDir: path.join(ROOT, "templates", "audio"),
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
  },
});
