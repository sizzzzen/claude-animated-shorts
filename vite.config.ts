import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { SEED_CHARACTERS, SEED_LOCATIONS, SEED_SCRIPTS } from "./templates/studio/seed";
import type { CharacterSpec, FilmProps, LocationSpec, ScriptSpec } from "./templates/studio/spec";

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
            const location = readKind<LocationSpec>("locations").find((l) => l.id === script.locationId);
            if (!location) return send(res, 404, { error: "lokasi naskah tidak ada" });
            const characters = readKind<CharacterSpec>("characters").filter((c) => script.cast.some((e) => e.characterId === c.id));
            // synthesize the comedy score next to the payload so the preview player has sound too
            const { audio, error: scoreError } = scoreAudio(script.id);
            // re-read after scoring: studio_score.py stores dialog[].dur (measured line lengths) in the script file, so
            // both the payload and the dashboard preview pick up caption timings that match the synthesized voices
            const scored = readKind<ScriptSpec>("scripts").find((s) => s.id === id) ?? script;
            const props: FilmProps = { script: scored, location, characters, ...(audio ? { audio } : {}) };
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
          next();
        } catch (e) { fail(e); }
      })();
    });
    // the market/sawah stills in /library are static files under public/, served by Vite itself
  },
});

export default defineConfig({
  plugins: [react(), studioLibrary()],
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
  },
});
