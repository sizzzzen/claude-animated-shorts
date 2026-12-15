// Render a saved studio script from the command line: resolves the script's location + cast from the same
// public/library JSON the dashboard writes, drops the film payload where Remotion expects it, and renders.
//   npm run render:studio -- pagi-di-pasar
//   npm run render:studio -- contoh-sawah --scale=0.5
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith("-"));
if (!id) {
  console.error("pakai: npm run render:studio -- <id-naskah> [--scale=0.5]");
  process.exit(1);
}

const LIB = path.join("public", "library");
const read = (kind) =>
  fs.readdirSync(path.join(LIB, kind)).filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(LIB, kind, f), "utf8")));

const script = read("scripts").find((s) => s.id === id);
if (!script) { console.error(`naskah "${id}" tidak ada di ${LIB}/scripts`); process.exit(1); }
const location = read("locations").find((l) => l.id === script.locationId);
if (!location) { console.error(`lokasi "${script.locationId}" tidak ada di ${LIB}/locations`); process.exit(1); }
const characters = read("characters").filter((c) => script.cast.some((e) => e.characterId === c.id));

const films = path.join(LIB, "films");
fs.mkdirSync(films, { recursive: true });
const propsFile = path.join(films, `${id}.json`);
fs.writeFileSync(propsFile, `${JSON.stringify({ script, location, characters }, null, 2)}\n`);

const outFile = path.join("out", "naskah", `${id}.mp4`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const extra = args.filter((a) => a.startsWith("-"));
const cmd = ["remotion", "render", "src/remotion.tsx", "StudioFilm", outFile, `--props=${propsFile}`, "--gl=angle", "--concurrency", "3", ...extra];
console.log(`\n${propsFile} -> ${outFile}\n`);
const r = spawnSync("npx", cmd, { stdio: "inherit", shell: true });
process.exit(r.status ?? 1);
