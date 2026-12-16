// Render stills from a studio payload so a set can be eyeballed before a full render.
//   node scripts/studio_stills.mjs bima-telat-sekolah 0 210 450 700
//   node scripts/studio_stills.mjs bima-telat-sekolah --location=kamar-bima 0 100
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith("-"));
const frames = args.filter((a) => !a.startsWith("-") && a !== id);
const locOverride = args.find((a) => a.startsWith("--location="))?.split("=")[1];
if (!id || !frames.length) {
  console.error("pakai: node scripts/studio_stills.mjs <id-naskah> <frame> [frame...] [--location=<id>]");
  process.exit(1);
}

const LIB = path.join("public", "library");
const read = (kind) =>
  fs.readdirSync(path.join(LIB, kind)).filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(LIB, kind, f), "utf8")));

const wantRendered = args.includes("--rendered");
// the payload a render already wrote (with --rendered), else fresh from the library script so stills never lag the script
const rendered = path.join(LIB, "films", `${id}.json`);
let propsFile = wantRendered && !locOverride && fs.existsSync(rendered) ? rendered : null;
if (!propsFile) {
  const script = read("scripts").find((s) => s.id === id);
  if (!script) { console.error(`naskah "${id}" tidak ada`); process.exit(1); }
  const locs = read("locations");
  const sceneLocs = (script.scenes ?? []).map((s) => locs.find((l) => l.id === s.locationId)).filter(Boolean);
  const location = locOverride
    ? locs.find((l) => l.id === locOverride)
    : locs.find((l) => l.id === script.locationId) ?? sceneLocs[0];
  if (!location) { console.error(`lokasi "${locOverride ?? script.locationId}" tidak ada`); process.exit(1); }
  const ids = new Set((script.cast ?? []).map((e) => e.characterId));
  for (const s of script.scenes ?? []) for (const c of s.cast ?? []) ids.add(c.characterId);
  const characters = read("characters").filter((c) => ids.has(c.id));
  const locations = locOverride
    ? [location]
    : [location, ...locs.filter((l) => l.id !== location.id && sceneLocs.some((s) => s.id === l.id))];
  fs.mkdirSync(path.join(LIB, "films"), { recursive: true });
  propsFile = path.join(LIB, "films", `${id}${locOverride ? `-${locOverride}` : ""}-stills.json`);
  fs.writeFileSync(propsFile, `${JSON.stringify({ script, location, locations, characters }, null, 2)}\n`);
}

const suffix = locOverride ? `-${locOverride}` : "";
fs.mkdirSync(path.join("out", "stills"), { recursive: true });
for (const f of frames) {
  const out = path.join("out", "stills", `${id}${suffix}-${f}.png`);
  console.log(`frame ${f} -> ${out}`);
  const r = spawnSync("npx", ["remotion", "still", "src/remotion.tsx", "StudioFilm", out,
    `--props=${propsFile}`, `--frame=${f}`, "--gl=angle"], { stdio: "inherit", shell: true });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
