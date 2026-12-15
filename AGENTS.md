# AGENTS.md — Universal AI Agent Workflow Guide

This repository provides a deterministic 3D + 2D cartoon story-short production pipeline built on **Three.js**, **React Three Fiber**, **postprocessing**, and **Remotion** (`templates/bridge/`), paired with procedural DSP audio synthesis (`templates/audio/`) and frame-by-frame QA utilities (`templates/scripts/`).

Originally created as `sizzzzen/claude-animated-shorts` (MIT License, Copyright © 2026 Mr omi), the workflow has been adapted so **any compatible AI agent — with Google Gemini as the primary creative/planning engine — can operate it without Claude Code, Claude APIs, or proprietary harness tools**.

---

## 1. Division of Responsibilities

### What the AI Agent (Google Gemini) Owns
Gemini handles all creative, narrative, spatial, and directional decisions:
- **Topic & Fact Research:** Selecting surprising true stories with visual physical cause-and-effect and an everyday analogy.
- **Script Writing:** ~55–70 s narration (~3.7 words/s) following the beat structure (Hook -> Setting -> Escalation -> Snap -> Deadpan double line -> Analogy -> Consequence -> Callback twist).
- **Storyboard & Shot Planning (`story.ts`):** Defining `SHOTS`, `XFADE`, `FLASH_AT`, `CAMS` (pos, look, fov, roll, smootherstep `glide` durations, `cut` points), `KICKS`, `DOF`/`dofAt`, and `FOREGROUND` framing props.
- **Scene & Environment Direction (`build.ts`, `world.ts`, `paint.ts`):** Town/set layout, prop placement, sight-line safety, and story-specific textures/signs.
- **Character Direction & Animation Instructions (`cast.ts`, `toon.ts`):** Staging characters, expressions (`14` face presets), walk/march/stroll/sit/swing choreography, reaction timing (`LEAD = 2 / FPS`, 0–3 frames before word onset), and custom story props/FX cards.
- **Audio Cue Planning (`templates/audio/timeline.py`, `sfx.py`, `music.py`):** Mirroring locked picture timestamps for footfalls, impacts, beds, and musical beats.
- **Visual QA Inspection:** Reviewing rendered stills, side-by-side sheets (`sbs_sheet.py`), and `short_qa.py` contact sheets/metrics using multimodal vision, then proposing targeted numerical/code fixes.

### What Stays Deterministic (Do Not Replace With Generative Video/Guesswork)
- **All frame rendering** runs deterministically through **Three.js + Remotion** (`templates/bridge/Bridge.tsx`).
- **Never rebuild the renderer or simplify shaders/post-processing.** Preserve `shade.ts`, `cardshade.ts`, `ink.ts`, `lensblur.ts`, `grade.ts`, `lights.ts`, and `toon.ts`.
- **Never bake captions or UI overlays into the video render** unless explicitly requested by the user.

---

## 2. Repository Map

| Path | Purpose |
|---|---|
| `src/` & root configs | Vite + React 19 + `@remotion/player` interactive browser preview entry (`npm run dev` on port `3000`). |
| `templates/bridge/` | Complete reference short (*The Bridge That Fell for a Song*, 67.5 s, 2025 frames at 30 fps, `1080x1920`). Copy to create new shorts. |
| `templates/whistle/` | Minimal new-story pack (*The First Whistle*, 11 s): own `story.ts` + `cast.ts` on the shared engine; the recommended starting point (`docs/NEW_STORY.md`). |
| `templates/kampung/` | Second worked pack (*Layang-layang di Sawah*, 15 s): Javanese golden-hour world in its own `world.ts`, two-character blocking, hard cuts, crane reveal (`LayangSawah`). |
| `templates/audio/` | Pure Python (`numpy` + `scipy`) DSP synthesis (`dsp.py`, `instruments.py`, `music.py`, `sfx_gen.py`, `sfx.py`, `mix.py`) and `timeline.py` / `cues.md`. |
| `templates/scripts/` | Local rendering & QA utilities (`bridge-stills.mjs`, `bridge_shots.py`, `bridge_merge.py`, `sbs_sheet.py`, `short_qa.py`). |
| `agent-skills/cartoon-3d-short/SKILL.md` | Complete production skill with calibrated visual/audio constants and readability traps. |
| `GEMINI.md` | Gemini-specific operating manual and workflow instructions. |
| `docs/SETUP_AND_EXECUTION.md` | Dependency matrix, AI Studio vs. local workstation boundaries, and execution commands. |
| `references/` | Style-study materials (`STYLE_BIBLE.md`, 7 measurement reports in `references/reports/`, study-only `frames/` and `sheets/`). |

---

## 3. Non-Negotiable Architecture & Cross-File Contracts

Any edit to `templates/bridge/` or a derived short directory **must** preserve these exported contracts and render ordering:

1. **Render & Post-Processing Order (`Bridge.tsx`):**
   - Render scene with MSAA 4 (`multisampling={4}`, half-float target, `ToneMapping` disabled on renderer).
   - Post chain order: `InkPass` -> `LensBlurPrePass` -> `LensBlurMainEffect` -> `BloomEffect` (`threshold: 1.0`, `intensity: 0.5`, `levels: 6`, `radius: 0.6`) -> `ToneMappingEffect(NEUTRAL)` -> `GradeEffect` (and optional `GrainEffect`, **off by default**).
   - Pixel-sized post parameters scale by `height / 1920`.
   - `InkPass` MUST stay its own pass before `LensBlur` so world ink blurs naturally with DOF instead of being erased.
2. **Layer Isolation (`ink.ts` -> `NOINK = 3`):**
   - `cast.ts` (`Actor`, `Fx` meshes), `world.ts` (`sky`, clouds, smoke), and other camera-facing/non-mesh cards MUST live on `NOINK` (`3`). This prevents rectangular ink boxes around 2D billboards.
3. **World Shading Calibration (`lights.ts`, `shade.ts`):**
   - World Lambert/Phong materials pass through `twoTone()` in `shade.ts`. Unpatched linear colors are converted via `untone()` so calibrated `LIGHTS` (`lit`, `shade`, `lift`, `sat`) and `LOOK` sky/water/cloud palettes remain balanced.
   - `shade.ts` patches `THREE.ShaderChunk.lights_fragment_begin` (`three@^0.175.0`). Do not upgrade `three` major/minor versions blindly without checking `LFB` string replacement.
4. **Character Card Lighting (`cardshade.ts`, `cast.ts`, `toon.ts`):**
   - Characters draw on a `600x1000` Canvas2D grid (`soles` at `y = 975`), plum ink `#241726` with light-aware variable width (`inkRing`), bean heads (`h/w ~0.94`), no blush, no eye catchlights.
   - Materials use `cardShade()` (no flat `emissive` fill) so scene light tints and side/vertical gradients apply coherently.
5. **Camera & Motion Contract (`story.ts`):**
   - Big reframes are hard cuts (`cut: true`); camera moves use symmetric smootherstep `glide()` over `18–40` frames.
   - Every quiet hold gently pushes in (`push()` at `0.15–0.35 %/f`, `0.6 %/f` on emphasis beats); zero static holds `>= 12` frames.
   - Impacts use frame-alternating `kickAt()` over `7` frames (no invisible handheld float).
   - `dofAt(f)` and `fgAt(f)` (`FOREGROUND`) stay synchronized with `CAMS`.
6. **Audio Timing Lock (`timeline.py`):**
   - `FPS = 30`, exact duration synchronization. Lock picture timestamps (`SHOTS`, `FLASH_AT`, `SNAP`, `DROP0`, `DROP1`, `HITS`, `PUSHES`) before synthesizing SFX/music stems.

---

## 4. Environment & Verification Rules

- **In Google AI Studio (Browser Sandbox):**
  - Web preview runs on port `3000` (`npm run dev`). Verify TypeScript and bundle with `npm run build` (`tsc --noEmit && vite build`) and `npm run lint` (`tsc --noEmit`).
  - Do **not** claim headless MP4 rendering or Python audio mixing ran successfully unless actually executed with the required local binaries (`@remotion/renderer`, Chromium/Chrome, `numpy`, `scipy`, `Pillow`, `ffmpeg`).
- **On a Local Workstation:**
  - Headless stills (`templates/scripts/bridge-stills.mjs`), full 2K MP4 export (`npx remotion render ... --scale 1.3333`), Python audio generation (`templates/audio/mix.py`), and `templates/scripts/short_qa.py` require local Node, Chromium/Chrome, Python (`numpy`, `scipy`, `pillow`), and `ffmpeg`/`ffprobe`. See `docs/SETUP_AND_EXECUTION.md`.

---

## 5. Attribution, License, and Reference Assets

- Preserve `/LICENSE` (MIT License, Copyright © 2026 Mr omi) and attribution to `sizzzzen/claude-animated-shorts` in all derivative distributions.
- **Reference Assets Notice:** Images in `references/frames/` and `references/sheets/` (and measurements in `references/reports/` and `references/STYLE_BIBLE.md`) are **style-study references only**. Do **not** redistribute reference frames/sheets as original creative assets, never copy reference scripts/characters/shots, and never mention external reference channels in video scripts or descriptions.
