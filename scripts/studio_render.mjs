// Render a saved studio script from the command line: resolves the script's location + cast from the same
// public/library JSON the dashboard writes, synthesizes the comedy score (templates/audio/studio_score.py), drops the
// film payload where Remotion expects it, and renders picture + embedded audio.
//   npm run render:studio -- pagi-di-pasar
//   npm run render:studio -- contoh-sawah --scale=0.5
//   npm run render:studio -- contoh-sawah --no-score     (silent render, no audio track)
//   npm run render:studio -- lapak-ayam-bu-dwi --no-voice (score + SFX, captions, no dialogue voices)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith("-"));
if (!id) {
  console.error("pakai: npm run render:studio -- <id-naskah> [--scale=0.5] [--no-score] [--no-voice]");
  process.exit(1);
}
const noScore = args.includes("--no-score");
const noVoice = args.includes("--no-voice");

const LIB = path.join("public", "library");
const read = (kind) =>
  fs.readdirSync(path.join(LIB, kind)).filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(LIB, kind, f), "utf8")));

let script = read("scripts").find((s) => s.id === id);
if (!script) { console.error(`naskah "${id}" tidak ada di ${LIB}/scripts`); process.exit(1); }
const locs = read("locations");
const location = locs.find((l) => l.id === script.locationId);
if (!location) { console.error(`lokasi "${script.locationId}" tidak ada di ${LIB}/locations`); process.exit(1); }
// a storyboard script can cut between several sets: every scene location joins the payload, and every actor any
// scene casts (not just the primary `cast` list)
const sceneLocs = (script.scenes ?? []).map((s) => locs.find((l) => l.id === s.locationId)).filter(Boolean);
const locations = [location, ...locs.filter((l) => l.id !== location.id && sceneLocs.some((s) => s.id === l.id))];
const ids = new Set((script.cast ?? []).map((e) => e.characterId));
for (const s of script.scenes ?? []) for (const c of s.cast ?? []) ids.add(c.characterId);
const characters = read("characters").filter((c) => ids.has(c.id));

// the comedy score: synthesized offline from the script JSON, written to public/library/audio/<id>.wav
let audio;
if (!noScore) {
  console.log(`\nmembuat skor komedi untuk ${id} ...`);
  const score = spawnSync(process.env.PYTHON || "python",
    [path.join("templates", "audio", "studio_score.py"), id, ...(noVoice ? ["--no-voice"] : [])], { stdio: "inherit" });
  if (score.status !== 0) { console.error("gagal membuat skor audio"); process.exit(score.status ?? 1); }
  const wav = path.join(LIB, "audio", `${id}.wav`);
  if (!fs.existsSync(wav)) { console.error(`skor tidak ditemukan: ${wav}`); process.exit(1); }
  audio = `library/audio/${id}.wav`;
  // the score run stores each line's measured length in dialog[].dur: re-read so the render payload (and its captions)
  // uses the voices that were just synthesized
  script = read("scripts").find((s) => s.id === id) ?? script;
}

const films = path.join(LIB, "films");
fs.mkdirSync(films, { recursive: true });
const propsFile = path.join(films, `${id}.json`);
fs.writeFileSync(propsFile, `${JSON.stringify({ script, location, locations, characters, ...(audio ? { audio } : {}) }, null, 2)}\n`);

const outFile = path.join("out", "naskah", `${id}.mp4`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const extra = args.filter((a) => a.startsWith("-") && a !== "--no-score" && a !== "--no-voice");
const cmd = ["remotion", "render", "src/remotion.tsx", "StudioFilm", outFile, `--props=${propsFile}`, "--gl=angle", "--concurrency", "3", ...extra];
console.log(`\n${propsFile} -> ${outFile}${audio ? ` (audio: ${audio})` : " (senyap)"}\n`);
const r = spawnSync("npx", cmd, { stdio: "inherit", shell: true });
process.exit(r.status ?? 1);
