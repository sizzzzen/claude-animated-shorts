// The studio's prompt reader: a small, offline, deterministic Indonesian parser. A sentence like
// "Bapak berkemeja hijau army, peci hitam, dan batik emas" becomes a canonical CharacterSpec (the same Outfit + seed
// toon.ts draws), and the dashboard shows whatever the rules could not understand instead of dropping it silently.
// No network, no model: the same sentence always produces the same document.
import {
  COLORS, ROLE_PRESETS, SKINS, SKIN_LABEL, defaultFlags, defaultWaktu, newId,
} from "../../templates/studio/spec";
import type {
  Action, Build, CastEntry, CharacterSpec, DialogLine, LocKind, LocationFlags, LocationSpec, ScriptSpec, SetPiece, Twist, Waktu,
} from "../../templates/studio/spec";
import type { Outfit } from "../../templates/studio/toon";
import { walkSpan } from "../../templates/studio/story";

// ---------------- shared ----------------
const hash = (s: string) => {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
};
/** stable little integer in [1, n] â€” a name/prompt pair always picks the same head shape */
export const seedOf = (s: string, n = 7) => 1 + (hash(s) % n);

/** Indonesian "ber-" verbs carry the garment ("berkemeja", "berkerudung", "berseragam"): drop the prefix on stems we know */
const BER_STEMS = "kerudung|jilbab|hijab|selendang|topi|peci|kopiah|songkok|blangkon|kemeja|kaos|baju|jaket|kebaya|celana|sepatu|batik|rambut|kulit|kumis|jenggot|janggut|brewok|seragam|sarung|rok|gaun|gamis|abaya|jubah|kacamata|celemek|apron|caping|mahkota|tiara";
const BER_RE = new RegExp(`\\bber(${BER_STEMS})\\b`, "g");
const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\bberambut\b/g, " rambut ").replace(BER_RE, " $1 ").replace(/\s+/g, " ").trim()} `;
const has = (c: string, re: RegExp) => re.test(c);

/** clauses the parser reads one by one; keeps punctuation out of the colour/garment matching */
export const clauses = (prompt: string) =>
  prompt
    .split(/[,.;:!?\n]+|\s+dan\s+|\s+serta\s+|\s+lalu\s+|\s+kemudian\s+|\s+sambil\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);

/** words that carry no drawing decision, so a clause made only of them is not reported as lost */
const FILLER = new Set([
  "seorang", "sebuah", "sang", "si", "yang", "dengan", "memakai", "pakai", "berpakaian", "mengenakan", "berbaju",
  "berkemeja", "bercelana", "bersepatu", "bertopi", "berpeci", "berambut", "berkulit", "berbatik", "dan", "atau",
  "laki", "perempuan", "lelaki", "wanita", "pria", "paruh", "baya", "muda", "tua", "remaja", "dewasa", "kecil",
  "berusia", "tinggi", "pendek", "gemuk", "kurus", "tampan", "cantik", "baik", "ramah", "sedang", "juga", "ada",
  "sebagai", "di", "ke", "dari", "itu", "ini", "sebuah", "orang", "sosok", "wajah", "tubuh", "agak", "sangat",
  "paruh", "baya", "khas", "sehari", "hari", "gaya", "khas", "berpakaian", "seperti", "mirip", "tampak",
  "panjang", "tebal", "tipis", "keriting", "ikal", "lurus", "bergelombang", "warna", "berwarna",
  "bocah", "gadis", "remaja", "perjaka", "bernama", "namanya",
]);

/** words the parser draws with â€” anything else in a clause is reported back, not silently dropped */
const KNOWN = new Set<string>([
  "bapak", "ibu", "anak", "kakek", "nenek", "pedagang", "tentara", "pemuda", "pemudi", "gadis", "remaja", "perjaka",
  "peci", "kopiah", "songkok", "blangkon", "iket", "topi", "cap", "caping", "jerami", "kerudung", "jilbab", "hijab", "selendang",
  "kemeja", "kaos", "baju", "jaket", "kebaya", "rompi", "seragam", "blus", "koko", "safari", "celana", "sarung", "jeans",
  "rok", "gaun", "dress", "gamis", "gamish", "abaya", "jubah", "sepatu", "sandal", "boot", "selop", "batik", "rambut", "sanggul", "gelung", "kulit",
  "kumis", "brewok", "jenggot", "janggut", "moustache", "sawo", "matang", "langsat", "gelap",
  "kacamata", "celemek", "apron", "kaca", "mata", "jerami", "anyaman", "topi", "digelung",
  "mahkota", "tiara", "crown", "diraja", "kerajaan", "permaisuri", "raja", "ratu",
]);
/** words a clause did not draw; `skip` carries the character's own name so "Sari"/"Umar" are not reported */
const unknown = (raw: string, skip?: Set<string>) => {
  const rest = norm(raw).split(" ").filter((w) => w && !FILLER.has(w) && !KNOWN.has(w) && !skip?.has(w));
  return rest.length ? rest.join(" ") : null;
};

// ---------------- colours ----------------
const EXTRA_COLOURS: [string, string][] = [
  ["hijau army", "#4e5b3f"], ["army", "#4e5b3f"], ["dongker", "#26324a"], ["abu abu", "#8b8b8b"],
  ["salem", "#dcaeae"], ["toska", "#2f8f8a"], ["emas", "#d9a441"], ["perak", "#b9bcc4"],
  ["merah marun", "#7b2d33"], ["biru dongker", "#26324a"], ["hijau army", "#4e5b3f"],
  ["kuning telur", "#f2c53d"], ["cokelat susu", "#b58a63"],
];
const COLOUR_WORDS: [string, string][] = [
  ...Object.entries(COLORS).map(([k, v]) => [k.replace(/_/g, " "), v] as [string, string]),
  ...EXTRA_COLOURS,
].sort((a, b) => b[0].length - a[0].length);

for (const [w] of COLOUR_WORDS) for (const t of w.split(" ")) KNOWN.add(t);

const colourIn = (c: string) => COLOUR_WORDS.find(([w]) => c.includes(` ${w} `) || c.endsWith(` ${w} `))?.[1];
const skinIn = (c: string): string | undefined => {
  for (const s of Object.keys(SKIN_LABEL)) if (c.includes(` ${SKIN_LABEL[s]} `)) return s;
  if (has(c, /\bsawo matang\b/)) return SKINS[0];
  if (has(c, /\blangsat\b/)) return SKINS[1];
  if (has(c, /\bputih\b/)) return SKINS[2];
  if (has(c, /\bgelap\b/)) return SKINS[3];
  return undefined;
};

// ---------------- role ----------------
const ROLE_RULES: [RegExp, string][] = [
  [/\b(kakek|eyang kakung|aki)\b/, "kakek"],
  [/\b(nenek|eyang putri|nini)\b/, "nenek"],
  [/\b(tentara|prajurit|serdadu)\b/, "tentara"],
  [/\b(pedagang|bakul|penjual|warung)\b/, "pedagang"],
  [/\b(pemudi|gadis)\b/, "pemudi"],
  [/\b(pemuda|remaja|perjaka)\b/, "pemuda"],
  [/\b(anak|bocah|kid|putra|putri)\b/, "anak"],
  [/\b(muslimah|hijab|kerudung|jilbab)\b/, "muslimah"],
  [/\b(bapak|ayah|pak|bapak-bapak)\b/, "bapak"],
  [/\b(ibu|emak|bu|mamak|mbak)\b/, "ibu"],
];

export const roleOf = (prompt: string) => {
  const p = norm(prompt);
  for (const [re, role] of ROLE_RULES) if (re.test(p)) return role;
  return "bapak";
};

const ROLE_LABEL: Record<string, string> = {
  bapak: "Bapak", ibu: "Ibu", anak: "Anak", kakek: "Kakek", nenek: "Nenek", pedagang: "Pedagang", tentara: "Tentara",
  pemuda: "Pemuda", pemudi: "Pemudi", muslimah: "Muslimah",
};

/** "Bapak Budi", "Bu Dwi", "bernama Sari", "namanya Joko" â€” an honorific stays part of the name; otherwise the role label */
const HONORIFIC: Record<string, string> = {
  pak: "Pak", bapak: "Bapak", bu: "Bu", ibu: "Ibu", mas: "Mas", mbak: "Mbak", kak: "Kak", kakek: "Kakek", nenek: "Nenek",
};
const nameOf = (prompt: string, role: string) => {
  const a = prompt.match(/\b(?:bernama|namanya)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
  if (a) return a[1];
  const b = prompt.match(/\b([Kk]akek|[Nn]enek|[Bb]apak|[Pp]ak|[Ii]bu|[Bb]u|[Mm]as|[Mm]bak|[Kk]ak)\s+([A-Z][a-z]+)/);
  if (b) return `${HONORIFIC[b[1].toLowerCase()]} ${b[2]}`;
  return ROLE_LABEL[role] ?? "Warga";
};

// ---------------- character ----------------
export type CharDraft = {
  name: string; role: string; build: Build; outfit: Outfit; seed: number; scale: number; unsupported: string[];
};

/** "kemeja hijau army" -> jacket; the garment nearest the colour owns it */
const GARMENT: [RegExp, "jacket" | "pants" | "boots" | "dress" | "batik" | "hair"][] = [
  [/\b(rok|gaun|dress|gamis|gamish|abaya|jubah)\b/, "dress"],
  [/\b(kebaya|kemeja|kaos|baju|jaket|rompi|seragam|blus|koko|safari)\b/, "jacket"],
  [/\b(celana|sarung|jeans)\b/, "pants"],
  [/\b(sepatu|sandal|sandal jepit|boot|selop)\b/, "boots"],
  [/\b(batik|cap batik)\b/, "batik"],
  [/\b(rambut|sanggul|gelung|digelung)\b/, "hair"],
];

export const parseCharacter = (prompt: string, taken: string[] = []): CharacterSpec => {
  const role = roleOf(prompt);
  const base = ROLE_PRESETS[role] ?? ROLE_PRESETS.bapak;
  const outfit = { skin: "#ebbb92", build: base.build, ...base.outfit } as Outfit;
  const unsupported: string[] = [];
  const name = nameOf(prompt, role);
  const nameWords = new Set(name.toLowerCase().split(/\s+/).filter(Boolean));
  let explicitDress = false, explicitBlouse = false;

  for (const raw of clauses(prompt)) {
    const c = norm(raw);
    if (!c.trim()) continue;
    const col = colourIn(c);
    let hit = false;

    // headwear
    if (has(c, /\b(peci|kopiah|songkok)\b/)) { outfit.hat = "peci"; hit = true; }
    else if (has(c, /\b(blangkon|iket|ikat kepala)\b/)) { outfit.hat = "peci"; hit = true; }
    else if (has(c, /\b(caping|topi jerami|jerami)\b/)) { outfit.hat = "caping"; outfit.cap = col ?? "#c8a35a"; hit = true; }
    else if (has(c, /\b(topi|cap|kepala)\b/) && !has(c, /\btopi jerami\b/)) { outfit.hat = "cap"; outfit.cap = col ?? "#c8a35a"; hit = true; }
    else if (has(c, /\b(kerudung|jilbab|hijab|selendang)\b/)) { outfit.hat = "bonnet"; outfit.hijab = col ?? "#e9cf8f"; hit = true; }

    // hair
    if (has(c, /\b(rambut|sanggul|gelung|digelung)\b/)) {
      outfit.hat = "hair";
      outfit.hair = col ?? outfit.hair ?? "#221d20";
      hit = true;
    }

    // skin
    if (has(c, /\bkulit\b/) || has(c, /\b(sawo matang|langsat)\b/)) {
      const sk = skinIn(c);
      if (sk) { outfit.skin = sk; hit = true; }
    }

    // face hair (+ extra visual attributes: glasses, apron)
    if (has(c, /\b(kumis|moustache)\b/)) { outfit.moustache = col ?? "#3a2a20"; hit = true; }
    if (has(c, /\b(brewok|jenggot|janggut)\b/)) {
      outfit.beard = col ?? "#3a2a20";
      if (has(c, /\bbrewok\b/)) outfit.moustache = outfit.moustache ?? "#3a2a20";
      hit = true;
    }
    if (has(c, /\bkacamata\b/)) { outfit.glasses = true; hit = true; }
    if (has(c, /\b(celemek|apron)\b/)) { outfit.apron = col ?? "#e8d6b3"; hit = true; }
    // crown: worn over any hat, gold unless the sentence names another colour
    if (has(c, /\b(mahkota|tiara|crown)\b/)) { outfit.crown = col ?? "#f2c14e"; hit = true; }

    // clothing
    for (const [re, key] of GARMENT) {
      if (!re.test(c)) continue;
      const value = col;
      if (key === "jacket" && value) { outfit.jacket = value; outfit.batik = undefined; hit = true; if (has(c, /\b(kebaya|kemeja|kaos|baju|jaket|rompi|blus|koko|safari)\b/)) explicitBlouse = true; }
      else if (key === "pants" && value) { outfit.pants = value; hit = true; }
      else if (key === "boots" && value) { outfit.boots = value; hit = true; }
      else if (key === "dress") {
        outfit.dress = value ?? outfit.dress ?? outfit.jacket;
        // one-colour gamis: unless the sentence names a separate blouse, the shoulders take the dress colour
        if (value && !has(c, /\b(kebaya|kemeja|kaos|baju|jaket|rompi|blus|koko|safari)\b/)) outfit.jacket = value;
        explicitDress = true;
        hit = true;
      }
      else if (key === "batik") { outfit.batik = value ?? "#e6c68e"; hit = true; }
      else if (key === "hair" && value) { outfit.hair = value; hit = true; }
      else if (value) { hit = true; }
      if (has(c, /\bpendek\b/) && key === "pants") { outfit.shorts = true; hit = true; }
      break;
    }

    // a bare "berkemeja" with no colour still confirms the preset shirt (unless the clause dresses the head)
    const headwear = has(c, /\b(kerudung|jilbab|hijab|selendang|peci|kopiah|songkok|blangkon|iket|topi|cap|caping|jerami)\b/);
    if (!headwear && has(c, /\b(berkemeja|berbaju|berpakaian|mengenakan|memakai)\b/) && col) {
      const key = GARMENT.find(([re]) => re.test(c))?.[1];
      if (!key || key === "jacket") { outfit.jacket = col; hit = true; }
    }

    // report leftovers even when the clause also drew something: "berjubah ungu dengan mahkota emas" should still
    // surface "mahkota" instead of losing it behind the successful jubah/dress match
    const u = unknown(raw, nameWords);
    if (u && !unsupported.includes(u)) unsupported.push(u);
  }

  // a prompt that names no colour keeps the preset; make sure a hat has its colour field
  if (outfit.hat === "cap" && !outfit.cap) outfit.cap = "#c8a35a";
  // an explicit blouse/kebaya overrides the preset's gamis ("Ibu berhijab dan berkebaya")
  if (!explicitDress && explicitBlouse) outfit.dress = undefined;

  return {
    id: "",
    name,
    role,
    prompt,
    outfit,
    seed: seedOf(`${name}|${prompt}`),
    scale: base.scale,
    unsupported,
    createdAt: "",
  } satisfies CharacterSpec;
};

/** the id the library will use for a draft, without touching the draft */
export const idFor = (name: string, taken: string[]) => newId(name, taken);

// ---------------- location ----------------
const KIND_WORDS: Record<LocKind, RegExp> = {
  sawah: /\b(sawah|padi|terasering|teras|kampung|desa|gunung|ladang|lumpur|kerbau|layang|langit|petak|bund)\b/g,
  pasar: /\b(pasar|los|tenda|terpal|dagang|dagangan|sayur|beras|keranjang|karung|pedagang|gang|warung|pagi)\b/g,
};

const countOf = (c: string): number | undefined => {
  const m = c.match(/\b(\d{1,2}|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\b/);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isNaN(n)) return n;
  const w = ["satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh"];
  return w.indexOf(m[1]) + 1;
};

export type LocDraft = {
  name: string; kind: LocKind; waktu: Waktu; seed: number; props: LocationFlags; unsupported: string[];
};

export const parseLocation = (prompt: string): LocationSpec => {
  const p = norm(prompt);
  const sawah = (p.match(KIND_WORDS.sawah) ?? []).length;
  const pasar = (p.match(KIND_WORDS.pasar) ?? []).length;
  const kind: LocKind = has(p, /\bpasar\b/) && !has(p, /\b(sawah|padi|terasering|ladang)\b/)
    ? "pasar"
    : has(p, /\b(sawah|padi|terasering|ladang|gunung|kerbau)\b/) ? "sawah"
      : pasar > sawah ? "pasar" : "sawah";
  const waktu: Waktu = /\b(pagi|subuh|fajar|pasar pagi)\b/.test(p)
    ? "pagi"
    : /\b(senja|sore|petang|magrib|sunset)\b/.test(p) ? "senja" : defaultWaktu(kind);
  const props = defaultFlags(kind);
  const unsupported: string[] = [];

  for (const raw of clauses(prompt)) {
    const c = norm(raw);
    let hit = false;
    if (has(c, /\bpadi\b/)) { props.padi = kind === "sawah"; hit = true; }
    if (has(c, /\bwarung\b/)) { props.warung = true; hit = true; }
    if (has(c, /\b(bendera|merah putih|sang saka)\b/)) { props.bendera = true; hit = true; }
    if (has(c, /\b(tanpa bendera)\b/)) { props.bendera = false; hit = true; }
    if (has(c, /\b(rumah|gubuk|panggung|bale|joglo)\b/)) {
      props.rumah = Math.max(1, Math.min(4, countOf(c) ?? props.rumah));
      hit = true;
    }
    if (has(c, /\b(los|tenda|terpal|kios)\b/)) {
      props.los = Math.max(2, Math.min(12, countOf(c) ?? props.los));
      hit = true;
    }
    if (has(c, /\b(tanpa los|pasar kosong)\b/)) { props.los = 0; hit = true; }
    if (has(c, /\b(palem|kelapa|nira|pohon)\b/)) {
      props.palem = Math.max(0, Math.min(12, countOf(c) ?? props.palem));
      hit = true;
    }
    if (has(c, /\b(senja|sore|petang|magrib)\b/) || has(c, /\b(pagi|subuh|fajar)\b/)) hit = true;
    // dressing the sets already build (volcano, baskets, sacks, bulbs, gang): understood, no flag of its own
    if (has(c, /\b(gunung|kabut|kerbau|layang|teras|terasering|jerami|keranjang|karung|sayur|buah|beras|lampu|bohlam|gang|tikar|dagangan|ikan|ayam)\b/)) hit = true;
    if (!hit) {
      const u = unknown(raw);
      if (u) unsupported.push(u);
    }
  }

  const base = kind === "pasar" ? "Pasar" : "Sawah";
  const label = waktu === "pagi" ? "Pagi" : "Senja";
  const named = prompt.match(/\b(?:bernama|namanya)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
  return {
    id: "",
    name: named?.[1] ?? `${base} ${label}`,
    kind,
    prompt,
    waktu,
    seed: seedOf(`${prompt}|${kind}`, 9),
    props,
    unsupported,
    createdAt: "",
  } satisfies LocationSpec;
};

// ---------------- script ----------------
export const ACT_WORDS: [RegExp, Action][] = [
  [/\b(melambai|lambai|menyapa)\b/, "melambai"],
  [/\b(tertawa|ketawa|ngakak|tersenyum)\b/, "tertawa"],
  [/\b(menunjuk|tunjuk|menunjuk ke)\b/, "menunjuk"],
  [/\b(menawarkan|tawarkan|menawari|promo|obral)\b/, "menawarkan"],
  [/\b(marah|kesal|geram|mengomel|memarahi|memaki)\b/, "marah"],
  [/\b(kaget|terkejut)\b/, "kaget"],
  [/\b(malu|tersipu)\b/, "malu"],
  [/\b(takut|bersembunyi|ngumpet)\b/, "takut"],
  [/\b(usil|jahil|iseng|mengganggu)\b/, "usil"],
  [/\b(berlari|lari|berkejar)\b/, "berlari"],
  [/\b(berjalan|jalan|melangkah|menghampiri|mendekat|datang)\b/, "berjalan"],
  [/\b(berdiri|menunggu|berhenti|diam)\b/, "berdiri"],
];

/** the three story beats a prompt can describe: arrival, mischief, anger. Simple portraits stay in beat 0. */
const ARRIVAL_RE = /\b(berlari|lari|berkejar|berjalan|jalan|melangkah|menghampiri|mendekat|datang)\b/;
const MESS_RE = /\b(usil|jahil|iseng|mengganggu|berantakan|menjatuhkan|menumpahkan|merusak|mengacak)\b/;
const ANGER_RE = /\b(marah|kesal|geram|mengomel|memarahi|memaki)\b/;
/** reaction verbs: a clause that only reacts, coming after a mischief/anger clause, belongs to the last shot */
const REACTION_RE = /\b(kaget|terkejut|malu|tersipu|takut|bersembunyi|ngumpet|tertawa|ketawa|ngakak|menawarkan|tawarkan|menawari)\b/;
/** a discount keyword flips the angry seller into sales mode: the scripted comedy plot twist */
const DISCOUNT_RE = /\b(diskon|setengah harga|potongan harga|murah|obral|promo|tawar)\b/;
const beatOf = (c: string) => (ANGER_RE.test(c) ? 2 : MESS_RE.test(c) ? 1 : ARRIVAL_RE.test(c) ? 0 : 0);

/** the action a clause gives a character: the first verb that follows the name (so an object named later gets no action) */
const ownAction = (ch: CharacterSpec, raw: string): Action | null => {
  const c = norm(raw);
  const first = ch.name.toLowerCase().split(/\s+/).slice(-1)[0];
  const full = c.indexOf(` ${ch.name.toLowerCase()} `);
  const at = full >= 0 ? full : c.indexOf(` ${first} `);
  if (at < 0) return null;
  const verbs: { a: Action; i: number }[] = [];
  for (const [re, a] of ACT_WORDS) {
    const g = new RegExp(re.source, "g");
    let m: RegExpExecArray | null;
    while ((m = g.exec(c))) { verbs.push({ a, i: m.index }); if (m.index === g.lastIndex) g.lastIndex++; }
  }
  verbs.sort((x, y) => x.i - y.i);
  return verbs.find((v) => v.i > at)?.a ?? null;
};

const SLOTS: [number, number][] = [[-1.2, 1.4], [1.3, 1.1], [-0.3, 2.0], [2.3, 1.6], [-2.5, 1.7]];

// ---------------- comedy dialogue ----------------
/** the three shots a cast entry plays (mirrors Naskah.tsx) */
const actsOf = (c: CastEntry): [Action, Action, Action] =>
  c.actions && c.actions.length === 3 ? [c.actions[0], c.actions[1], c.actions[2]] : [c.action, c.action, c.action];

/** a 15 s chicken-stall story gets a tight 7-line comedy exchange timed to the knock and the twist; everything else
 *  gets one or two light lines prompted by the cast's actions. The lines are ordinary `dialog` entries afterwards,
 *  so the dashboard can rewrite, retime or delete them before the voice track is synthesized. */
const autoDialog = (
  script: { cast: CastEntry[]; set?: SetPiece[]; twist?: Twist; seconds: number },
  characters: CharacterSpec[],
): DialogLine[] => {
  const { cast, seconds: sec } = script;
  if (!cast.length) return [];
  const chOf = (id: string) => characters.find((c) => c.id === id);
  const first = (id: string) => (chOf(id)?.name ?? "").split(/\s+/).slice(-1)[0] || "kamu";
  const lines: DialogLine[] = [];
  const push = (characterId: string | undefined, at: number, text: string, tone: DialogLine["tone"], tempo?: number) => {
    if (!characterId || !Number.isFinite(at)) return;
    if (at < 0 || at > sec - 0.7) return;
    lines.push({ characterId, at: Math.round(at * 100) / 100, text, tone, ...(tempo ? { tempo } : {}) });
  };
  const done = () => { lines.sort((a, b) => a.at - b.at); return lines; };

  const sp = script.set?.find((s) => s.kind === "lapak-ayam");
  const vendor = cast.find((c) => c.characterId === (sp?.characterId ?? cast[0].characterId)) ?? cast[0];
  const vendorName = chOf(vendor.characterId)?.name ?? "";
  const vendorRole = chOf(vendor.characterId)?.role ?? "";
  const honor = /^(Bu|Ibu|Mbak|Nenek)\b/.test(vendorName) || ["ibu", "muslimah", "pemudi", "nenek"].includes(vendorRole) ? "Bu" : "Pak";

  if (sp && sec === 15 && script.twist) {
    // arrival -> tiptoe -> knock -> scolding -> twist -> stunned buyer; timings follow the stall's knockAt and the twist.at
    const culprit = cast.find((c) => c.characterId !== vendor.characterId && actsOf(c)[1] === "usil");
    const mother = cast.find((c) => c.characterId !== vendor.characterId && c.characterId !== culprit?.characterId);
    const K = sp.knockAt ?? 6.9;
    const T = script.twist.at;
    // offsets fit the measured Gemini voice lengths so no line steps on the knock/twist/button beats; the two
    // punchlines after the twist get a small tempo lift to clear the final button (14.28 s)
    push(vendor.characterId, 0.2, "Ayam segar! Masih bisa berkokok, lho!", "jual");
    if (mother) push(mother.characterId, 2.73, culprit ? `Satu kilo, ${honor}. ${first(culprit.characterId)}, jangan!` : `Satu kilo, ya, ${honor}.`, "biasa");
    if (culprit) {
      push(culprit.characterId, K - 1.88, "Cuma lihat... wah, gede banget!", "usil");
      const call = chOf(culprit.characterId)?.role === "anak" ? "Dasar bocah!" : `Dasar ${first(culprit.characterId)}!`;
      push(vendor.characterId, K + 0.18, `${call} Ayamku jatuh!`, "kesal", 1.05);
      push(culprit.characterId, K + 2.12, `Bukan aku, ${honor}! Baskomnya sendiri!`, "takut");
    } else {
      push(vendor.characterId, K + 0.18, "Aduh! Ayamku jatuh!", "kesal");
    }
    push(vendor.characterId, T + 0.1, "Eits! Setengah harga!", "jual", 1.21);
    if (mother) push(mother.characterId, T + 1.39, "Lho?! Dua kilo!", "kaget", 1.21);
    else if (culprit) push(culprit.characterId, T + 1.39, "Lho?! Aku juga!", "kaget", 1.21);
    return done();
  }

  // generic scripts (or non-15 s stall stories): light lines keyed by the actions of the first two players
  const BANK: Partial<Record<Action, [string, string?]>> = {
    melambai: ["Halo! Apa kabar?"],
    berlari: ["Ayo, cepat!", "Wah, lari terus!"],
    berjalan: ["Ayo jalan-jalan!", "Santai saja, ya."],
    tertawa: ["Hahaha, lucu sekali!"],
    menunjuk: ["Lihat itu!", "Nah, kan!"],
    marah: ["Jangan begitu!"],
    kaget: ["Lho?! Kok bisa?"],
    takut: ["Aduh, ngeri!"],
    usil: ["Hehehe, coba lihat!"],
    malu: ["Ehm... permisi."],
    menawarkan: ["Mari mampir, Bu!"],
    berdiri: ["Halo, semua!"],
  };
  const a0 = actsOf(cast[0])[0];
  const l0 = BANK[a0] ?? BANK.berdiri!;
  push(cast[0].characterId, sp ? 0.25 : 0.35, sp ? "Ayam segar! Silakan, Bu!" : l0[0], sp ? "jual" : "biasa");
  if (cast[1]) {
    const a1 = actsOf(cast[1])[1];
    const l1 = BANK[a1] ?? BANK.berdiri!;
    push(cast[1].characterId, Math.round(sec * 0.5 * 10) / 10, l1[1] ?? l1[0], "biasa");
  }
  return done();
};

export type ScriptDraft = { script: ScriptSpec; missing: string[] };

export const parseScript = (prompt: string, characters: CharacterSpec[], locations: LocationSpec[]): ScriptDraft => {
  const p = norm(prompt);
  const missing: string[] = [];

  // location: longest name match wins, else a kind keyword, else the first place
  const named = locations
    .map((l) => ({ l, n: l.name.toLowerCase().split(/\s+/).filter((w) => w.length > 2 && p.includes(` ${w} `)).length }))
    .sort((a, b) => b.n - a.n)[0];
  let location = named && named.n > 0 ? named.l : undefined;
  if (!location) location = locations.find((l) => l.kind === "sawah" && has(p, /\bsawah|padi|kampung\b/))
    ?? locations.find((l) => l.kind === "pasar" && has(p, /\bpasar|los\b/)) ?? locations[0];

  const found = characters
    .map((ch) => {
      const first = ch.name.toLowerCase().split(/\s+/).slice(-1)[0];
      const n = p.includes(` ${ch.name.toLowerCase()} `) ? 3 : p.includes(` ${first} `) ? 2 : 0;
      return { ch, n };
    })
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((x) => x.ch);

  const det = p.match(/\b(1[0-9]|20|9)\s*(?:detik|dtk)\b/);
  const seconds = ([12, 15, 18] as const).reduce((best, s) =>
    det && Math.abs(s - Number(det[1])) < Math.abs(best - Number(det[1])) ? s : best, 15 as 12 | 15 | 18);

  const cl = clauses(prompt);
  const mess = MESS_RE.test(p), anger = ANGER_RE.test(p);
  const cast: CastEntry[] = [];
  const explicit: boolean[][] = [];
  const used = new Set<string>();
  // how far into the story the clauses have travelled: a bare reaction clause ("bu susi kaget") that comes after
  // the mischief or the anger is the third-shot reaction, not the arrival
  const clBeat = cl.map((raw) => beatOf(norm(raw)));
  const reached: number[] = [];
  for (let i = 0, m = 0; i < clBeat.length; i++) { reached[i] = m; m = Math.max(m, clBeat[i]); }
  for (const ch of found) {
    if (used.has(ch.id)) continue;
    used.add(ch.id);
    // read the character's own clauses in story order: arrival -> mischief -> anger
    const acts: (Action | null)[] = [null, null, null];
    const exp = [false, false, false];
    for (let ci = 0; ci < cl.length; ci++) {
      const raw = cl[ci];
      const a = ownAction(ch, raw);
      if (!a) continue;
      let b = clBeat[ci];
      if (b === 0 && reached[ci] > 0 && REACTION_RE.test(norm(raw))) b = 2;
      if (!acts[b]) { acts[b] = a; exp[b] = true; }
    }
    // gaps: stand until the first scripted beat, and after a walk the character has arrived and stops
    let last: Action = "berdiri";
    for (let s = 0; s < 3; s++) {
      if (acts[s]) last = acts[s]!;
      else acts[s] = last === "berjalan" || last === "berlari" ? "berdiri" : last;
      last = acts[s]!;
    }
    const i = cast.length;
    const [x, z] = SLOTS[i % SLOTS.length];
    cast.push({ characterId: ch.id, action: acts[0]!, actions: acts as Action[], at: [x, z], facing: x < 0 ? 1 : -1 });
    explicit.push(exp);
  }
  // a chicken stall, placed in front of the character the prompt calls the seller
  const vendor = cast.find((c) => {
    const ch = characters.find((x) => x.id === c.characterId);
    if (!ch) return false;
    const names = [ch.name.toLowerCase(), ch.name.toLowerCase().split(/\s+/).slice(-1)[0]];
    return cl.some((raw) => {
      const q = norm(raw);
      const at = Math.min(...names.map((n) => q.indexOf(` ${n} `)).filter((i) => i >= 0));
      const m = q.match(/\b(penjual|pedagang|dagang|jual|lapak|bakul)\b/);
      return Number.isFinite(at) && m?.index !== undefined && at < m.index;
    });
  });
  const sellsChicken = has(p, /\bayam\b/) && (location?.kind === "pasar" || has(p, /\b(penjual|pedagang|dagang|jual|lapak|bakul)\b/));
  const set: SetPiece[] | undefined = sellsChicken
    ? [{ kind: "lapak-ayam", characterId: vendor?.characterId ?? cast[0]?.characterId, knockAt: mess ? Math.round((seconds / 3 + 1.9) * 10) / 10 : undefined }]
    : undefined;
  const knockAt = set?.[0]?.knockAt;

  // a stall story needs its own blocking: the seller ends up behind the counter, the culprit stops in reach of the
  // basin, and the rest of the family waits on the customer side. Generic stage slots would leave the basin two metres
  // outside the culprit's arm, so the "knock" would have no visible cause.
  if (set?.[0]) {
    const sp = set[0];
    const vendorEntry = cast.find((c) => c.characterId === sp.characterId) ?? cast[0];
    const r2 = (n: number) => Math.round(n * 100) / 100;
    if (vendorEntry) {
      vendorEntry.facing = 1;
      const [vdx, vdz] = walkSpan(vendorEntry);
      vendorEntry.at = [r2(-vdx), r2(-0.45 - vdz)];
    }
    const culprit = cast.find((c) => c !== vendorEntry && c.actions?.[1] === "usil");
    if (culprit) {
      culprit.facing = 1;
      const [dx, dz] = walkSpan(culprit);
      culprit.at = [r2(1.04 - dx), r2(0.95 - dz)];
    }
    let k = 0;
    for (const c of cast) {
      if (c === vendorEntry || c === culprit) continue;
      c.facing = 1;
      const [dx, dz] = walkSpan(c);
      c.at = [r2(-0.35 - 0.9 * k - dx), r2(1.25 + 0.15 * k - dz)];
      k++;
    }
  }

  // reactions the sentence implies: the stallholder stares when the goods go over, the culprit cowers, the parent is
  // embarrassed. With a stall that really gets knocked over the engine plays the gasp itself, so the witnesses stay
  // neutral until the impact instead of reacting two seconds early.
  if (mess && knockAt === undefined) cast.forEach((c, i) => { if (!explicit[i][1]) c.actions![1] = "kaget"; });
  if (anger) cast.forEach((c, i) => {
    if (explicit[i][2]) return;
    c.actions![2] = c.actions![1] === "usil" ? "takut" : "malu";
  });

  // the comedy plot twist: a discount turns the seller into sales mode late in the last shot, before the crane
  const twistChar = set?.[0]?.characterId ?? cast[0]?.characterId;
  const twist = has(p, DISCOUNT_RE) && twistChar
    ? { characterId: twistChar, action: "menawarkan" as Action, at: Math.round(seconds * 0.75 * 10) / 10 }
    : undefined;
  if (twist) {
    const te = cast.find((c) => c.characterId === twist.characterId);
    // the seller has to be angry or stern before the turn (never already offering)
    if (te && te.actions![2] === "menawarkan") te.actions![2] = anger ? "marah" : "berdiri";
  }
  if (!cast.length) missing.push("sebut nama karakter (contoh: \"Pak Budi melambai\")");

  const names = cast.length ? cast.map((c) => characters.find((x) => x.id === c.characterId)?.name ?? "") : ["Warga"];
  const title = prompt.match(/\b(?:berjudul|judulnya)\s+"?([^",.]+)"?/)?.[1]?.trim()
    ?? `${names.join(" & ")} di ${location?.name ?? "Sawah"}`;
  const dialog = autoDialog({ cast, set, twist, seconds }, characters);

  return {
    script: {
      id: "",
      title: title.slice(0, 60),
      prompt,
      locationId: location?.id ?? "",
      cast,
      ...(set ? { set } : {}),
      ...(twist ? { twist } : {}),
      ...(dialog.length ? { dialog } : {}),
      seconds,
      createdAt: "",
    },
    missing,
  };
};

// re-export so the UI has one import for labels
export { ROLE_LABEL };
