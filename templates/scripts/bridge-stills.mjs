// Cross-platform Remotion still renderer for local workstations (bundles once, renders JPEG stills).
// Usage: node templates/scripts/bridge-stills.mjs <outPrefix> <frame,frame,...> [scale]
// Optional env vars:
//   BRIDGE_ENTRY                 Remotion registerRoot entry (default: src/index.ts)
//   COMP_ID                      Remotion Composition ID (default: BridgeShort)
//   PUBLIC_DIR                   Public assets folder (default: public)
//   REMOTION_BROWSER_EXECUTABLE  Path to Chrome/Chromium (auto-detected if omitted)
//   REMOTION_GL                  Chromium GL backend (e.g. "angle" on Windows, "egl"/"swiftshader" on Linux)
//   REMOTION_TMP                 Directory for Remotion webpack bundles
import fs from "node:fs";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";

if (process.env.REMOTION_TMP) {
  fs.mkdirSync(process.env.REMOTION_TMP, { recursive: true });
  process.env.TEMP = process.env.TMP = process.env.REMOTION_TMP;
}

const [prefix = "out/bridge/test_", frames = "100", scale = "0.5"] = process.argv.slice(2);
const compId = process.env.COMP_ID || "BridgeShort";
const entryPoint = path.resolve(process.env.BRIDGE_ENTRY || "src/index.ts");
const publicDir = path.resolve(process.env.PUBLIC_DIR || "public");

const detectBrowser = () => {
  if (process.env.REMOTION_BROWSER_EXECUTABLE) return process.env.REMOTION_BROWSER_EXECUTABLE;
  const candidates =
    process.platform === "win32"
      ? [
          "C:/Program Files/Google/Chrome/Application/chrome.exe",
          "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
        ]
      : process.platform === "darwin"
        ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
        : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  return candidates.find((p) => fs.existsSync(p));
};

const browserExecutable = detectBrowser();
const glBackend = process.env.REMOTION_GL || (process.platform === "win32" ? "angle" : undefined);
const chromiumOptions = glBackend ? { gl: glBackend } : {};

const serveUrl = await bundle({ entryPoint, publicDir });
const composition = await selectComposition({
  serveUrl,
  id: compId,
  ...(browserExecutable ? { browserExecutable } : {}),
  chromiumOptions,
});

const onBrowserLog = (l) => {
  if (l.type === "error" || l.type === "warning") console.log(`[${l.type}]`, l.text.slice(0, 300));
};

const outDir = path.dirname(path.resolve(`${prefix}0.jpg`));
fs.mkdirSync(outDir, { recursive: true });

for (const f of frames.split(",").map(Number)) {
  const t0 = Date.now();
  await renderStill({
    composition,
    serveUrl,
    frame: f,
    output: `${prefix}${f}.jpg`,
    imageFormat: "jpeg",
    jpegQuality: 88,
    scale: Number(scale),
    ...(browserExecutable ? { browserExecutable } : {}),
    chromiumOptions,
    timeoutInMilliseconds: 180000,
    onBrowserLog,
  });
  console.log("still", f, ((Date.now() - t0) / 1000).toFixed(1) + "s");
}
