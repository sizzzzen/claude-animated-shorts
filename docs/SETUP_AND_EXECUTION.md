# Setup and Execution Guide (Gemini + Three.js + Remotion)

This guide covers package dependencies, runtime capabilities, what runs inside **Google AI Studio** versus what requires a **local workstation**, and step-by-step execution instructions.

---

## 1. Runtime & Dependency Audit

### Installed Web Dependencies (`package.json`)
Already configured for the Vite + React 19 interactive player:
- `react` & `react-dom` (`^19.1.0`)
- `three` (`^0.175.0`) + `@types/three`
- `@react-three/fiber` (`^9.8.2`)
- `@react-three/postprocessing` (`^3.2.2`) + `postprocessing` (`^6.37.0`)
- `remotion`, `@remotion/three`, `@remotion/player` (`4.0.549`)
- `vite` (`^6.2.0`), `typescript` (`^5.7.3`)

> **Important version note:** `templates/bridge/shade.ts` patches `THREE.ShaderChunk.lights_fragment_begin` using exact substrings from `three@0.175.x`. Keep `three` on the `0.175` line unless updating `shade.ts`.

### Additional Tools Required for Local Production Features
| Feature | Required Tools / Packages | Included in AI Studio Container? |
|---|---|---|
| Interactive WebGL preview (`npm run dev`, port `3000`) | Node `>= 20`, browser WebGL | Yes |
| TypeScript check & production bundle (`npm run lint`, `npm run build`) | Node, `tsc`, Vite | Yes |
| Shot timeline extraction (`templates/scripts/bridge_shots.py`) | Python `3.10+` (stdlib only) | Yes |
| Headless stills (`templates/scripts/bridge-stills.mjs`) | `@remotion/bundler`, `@remotion/renderer`, Chrome/Chromium with WebGL/ANGLE | **No** (no Chromium or `@remotion/renderer` in container) |
| CLI video render (`npx remotion render ...`) | `@remotion/cli`, `@remotion/bundler`, `@remotion/renderer`, Chrome/Chromium | **No** |
| Procedural audio synthesis (`templates/audio/*.py`) | Python `3.10+`, `numpy`, `scipy`, `ffmpeg` | Partial (`ffmpeg` & Python 3.11 present; `numpy` & `scipy` **missing**) |
| Studio dialogue voices (`templates/audio/studio_score.py`) | optional `GEMINI_API_KEY` for Google Gemini TTS (REST, network on first synth per line; free tier), or `edge-tts` as fallback; lines cached in `public/library/audio/voice/` (see `.env.example`) | Optional — missing key/package or offline cache miss skips voices with a warning, score still renders (`--no-voice` forces it) |
| Side-by-side sheets & frame QA (`sbs_sheet.py`, `short_qa.py`) | Python `3.10+`, `numpy`, `Pillow` (`PIL`), `ffmpeg`, `ffprobe` | Partial (`ffmpeg`/`ffprobe` present; `numpy` & `Pillow` **missing**) |
| Narration & forced alignment | External TTS / mic recording + WhisperX or forced-alignment tool -> `voice.wav` + `words.json` | **No** (bring your own audio/timings) |
| Optional 3D town/nature GLB props (`public/bridge/kenney/*.glb`) | Kenney CC0 kits converted/placed in `public/bridge/kenney/` | **No** (optional; procedural `build.ts` renders without them) |

---

## 2. Running Inside Google AI Studio (Browser Preview)

Inside AI Studio, the repository runs as a live **Vite + React + `@remotion/player`** application:
1. Install dependencies (if needed):
   ```bash
   npm install
   ```
2. Start / access the dev server on port `3000`:
   ```bash
   npm run dev
   ```
3. Verify TypeScript types & Vite build:
   ```bash
   npm run lint
   npm run build
   ```
4. Extract shot metadata from `story.ts` using stdlib Python:
   ```bash
   python3 templates/scripts/bridge_shots.py templates/bridge/story.ts /tmp/shots.json
   ```

**What cannot run inside Google AI Studio:**
- Headless MP4/2K video export (`npx remotion render` / `bridge-stills.mjs`) because headless Chrome/Chromium and `@remotion/renderer` are not present in the container.
- Python audio stem generation (`templates/audio/*.py`) because `numpy` and `scipy` are not installed in the container Python environment.
- `sbs_sheet.py` and `short_qa.py` because `Pillow` (`PIL`) and `numpy` are not installed.

---

## 3. Running on a Local Workstation (Full Video + Audio Production)

### Step 1: Install System & Local Packages
1. **Node.js `>= 20`**, **Python `>= 3.10`**, **FFmpeg (`ffmpeg` + `ffprobe` on `PATH`)**, and **Google Chrome / Chromium**.
2. Install web project dependencies plus Remotion CLI/renderer packages (for local headless export):
   ```bash
   npm install
   npm install -D @remotion/cli @remotion/bundler @remotion/renderer
   ```
3. Install Python packages for audio DSP and QA:
   ```bash
   pip install numpy scipy pillow
   ```

### Step 2: Set Remotion Entry & Temp Directory
Remotion CLI expects a `registerRoot(...)` entry file (see `templates/sandbox_index_example.tsx` for pattern), e.g. `src/index.ts` registering `<Composition id="BridgeShort" ... />`.
Every Remotion bundle copies `public/` into the temp directory. Point `REMOTION_TMP` to a drive with plenty of free space:
```bash
# macOS / Linux
export REMOTION_TMP=/path/to/large/tmp

# Windows PowerShell
$env:REMOTION_TMP="D:\remotion-tmp"
```

### Step 3: Render Test Stills (Local Chrome)
Auto-detects Chrome/Chromium or accepts `REMOTION_BROWSER_EXECUTABLE`:
```bash
# Optional overrides:
# export REMOTION_BROWSER_EXECUTABLE="/usr/bin/google-chrome"
# export REMOTION_GL="angle"          # e.g., angle, egl, swiftshader
# export COMP_ID="BridgeShort"
# export BRIDGE_ENTRY="src/index.ts"

node templates/scripts/bridge-stills.mjs out/bridge/test_ 100,400,1340,1800 0.5
```
*(Remember to render against a valid Remotion `registerRoot` entry like `src/index.ts`, not the Vite browser entry `src/main.tsx`.)*

Optional side-by-side comparison sheet for Gemini multimodal inspection:
```bash
python3 templates/scripts/sbs_sheet.py out/bridge/compare.jpg \
  --ours out/bridge/test_100.jpg out/bridge/test_1340.jpg \
  --ref references/frames/short01_0060.jpg references/frames/short04_0060.jpg
```

### Step 4: Generate Voice & Mix Procedural Audio
0. For Studio Kampung films (`npm run score:studio -- <id>` / `npm run render:studio -- <id>`), copy `.env.example` to `.env.local` and set `GEMINI_API_KEY` for natural Gemini TTS (free tier; without it the scorer falls back to `edge-tts`, or `STUDIO_TTS=edge` forces that). The model, per-actor Indonesian voices, acting direction, tone styles and dialogue mix come from the active named style in `templates/audio/voice_styles.json` (default `natural`) — manage it, the Classai/DeepSeek AI key and the voice-style table from the dashboard's **Setting** tab (`npm run dev`). See `docs/NEW_STORY.md` §9.
1. Place narration `voice.wav` and aligned `words.json` in a `voice/` folder next to `audio/` (e.g., `templates/voice/voice.wav` and `templates/voice/words.json`, or copy `templates/audio/` and `voice/` together into your working project directory):
   - `mix.py` reads `../voice/voice.wav` and `../voice/words.json` relative to `mix.py` and writes `mix.wav`, `stem_voice.wav`, `stem_music.wav`, `stem_sfx.wav`, and `cues.md` into its own folder.
2. Ensure `timeline.py` matches your finalized `story.ts` timings.
3. Run the Python mixer (targeted at `-15 LUFS`, `CEIL_DBTP = -1.2`):
   ```bash
   cd templates/audio
   python3 mix.py
   ```

### Step 5: Render 2K Vertical MP4 & Mux Audio
1. Render video-only at 2K (`1440x2560` via `--scale 1.3333`):
   ```bash
   npx remotion render src/index.ts BridgeShort out/bridge/video.mp4 \
     --codec h264 --crf 16 --scale 1.3333
   ```
2. Mux rendered video with `mix.wav` (Remotion emits a silent audio track by default):
   ```bash
   ffmpeg -y -i out/bridge/video.mp4 -i out/bridge/audio/mix.wav \
     -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 192k -shortest \
     out/bridge/final.mp4
   ```

### Step 6: Automated Frame-by-Frame QA
```bash
python3 templates/scripts/bridge_shots.py templates/bridge/story.ts out/bridge/shots.json
python3 templates/scripts/short_qa.py out/bridge/final.mp4 out/bridge/qa out/bridge/shots.json
```
Review `out/bridge/qa/report.md` and `out/bridge/qa/sheet_*.jpg` in Gemini to confirm zero unplanned pops, zero black/white glitches, zero unintended static holds `>= 12` frames, and `-15 LUFS` loudness.

---

## 4. Optional Kenney CC0 Props (`public/bridge/kenney/`)
`templates/bridge/build.ts` procedurally builds the town, river, bridge, trees, hedges, banners, church, and mill even when external `.glb` files are absent (`world.ts` gracefully catches missing GLBs). If you want the optional Kenney Nature/Town `.glb` meshes referenced in `build.ts`, download the free CC0 Kenney kits locally and place the `.glb` assets under `public/bridge/kenney/`.
