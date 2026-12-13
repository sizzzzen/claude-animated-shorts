# GEMINI.md — Google Gemini Animation Production Workflow

This document defines how **Google Gemini** (in Google AI Studio, Gemini CLI, or Gemini API agent setups) directs and maintains cartoon 3D animated shorts using this repository's deterministic **Three.js + Remotion** engine.

It replaces all Claude Code-specific instructions (`~/.claude/`, Opus verification agents, `SendMessage`, `SendUserFile`) with a clean, single-pipeline or modular Gemini workflow.

---

## 1. Gemini's Role vs. Engine Execution

Gemini acts as **Showrunner, Writer, Storyboard Artist, Technical Director, and Multimodal QA Reviewer**:

| Stage | Gemini Responsibility | Deterministic Engine / Tool |
|---|---|---|
| 1. Research & Story | Research verified historical/scientific facts + everyday physical analogy | `SCRIPT.md` |
| 2. Scriptwriting | Write 55–70 s narration (~3.7 words/s), steady tone, no screen narration clutter | `SCRIPT.md` |
| 3. Voice Prep | Produce narration text + pronunciation notes (voice synthesis & alignment run externally/locally) | External TTS / recording + STT forced alignment -> `voice.wav` + `words.json` |
| 4. Storyboard & Camera | Author `SHOTS`, `XFADE`, `FLASH_AT`, `CAMS`, `KICKS`, `DOF`, `FOREGROUND` keyed to `words.json` | `story.ts` (Three.js + Remotion deterministic camera math) |
| 5. Set & Props | Plan town buildings, hero structures, foliage, camera sight-line safety, custom props/signs | `build.ts`, `paint.ts`, `world.ts` |
| 6. Character Direction | Specify cast roles, builds (`adult`/`stout`/`kid`), expressions (`FACE`), walk/stroll/sit timings | `cast.ts`, `toon.ts`, `cardshade.ts` |
| 7. Lighting & Post Tuning | Adjust calibrated presets only when a specific look change is needed (`LIGHTS`, `LOOK`, `DOF`) | `lights.ts`, `shade.ts`, `ink.ts`, `lensblur.ts`, `grade.ts`, `Bridge.tsx` |
| 8. Audio Cue Sheet | Map footfalls, impacts, ambiences, and musical beats to locked `story.ts` timestamps | `templates/audio/{timeline,sfx,music,mix}.py` (local Python + `ffmpeg`) |
| 9. Multimodal Look QA | Inspect rendered frames, side-by-sides, and QA contact sheets via Gemini vision and edit parameters | `bridge-stills.mjs`, `sbs_sheet.py`, `short_qa.py` (local CLI) + `@remotion/player` (browser) |

**Strict Boundary:** Gemini must never replace the deterministic Three.js / Remotion renderer with AI-generated video clips, nor strip out `InkPass`, `LensBlur`, `twoTone`/`untone`, `cardShade`, or `GradeEffect`.

---

## 2. How to Work With Gemini on a New Short

Follow the full specification in `agent-skills/cartoon-3d-short/SKILL.md`. At a high level:

### Step A — Ideation & Script Approval
Ask Gemini to propose:
1. **Verified facts list** (with sources) + **one physical analogy** (e.g., child on a swing explaining bridge resonance).
2. **Timed draft script** (`200–260` words for `55–70 s`) following the 8-beat formula in `agent-skills/cartoon-3d-short/SKILL.md`.
3. **Shot-by-shot visual breakdown** listing light preset (`day` / `golden`), camera framing (`WS` / `FS` / `MS` / `CU` / insert), character reactions (`0–3` frames early), and foreground framing elements.

### Step B — Voice & Word Timings (Prerequisite for Frame-Exact Animation)
Because `story.ts`, `cast.ts`, and `templates/audio/` lock to spoken word timestamps:
- Generate or record `voice/voice.wav` (steady single narrator tone).
- Run a local/external speech-to-text aligner (e.g., WhisperX / Gentle / forced alignment) to produce `voice/words.json`, and verify key impact words manually.

### Step C — Implement Deterministic Scene & Animation Code
1. Copy `templates/bridge/` to your short folder (or modify `templates/bridge/` directly in a prototype branch) and wire the Remotion composition (`src/App.tsx` for browser preview; `src/Root.tsx` / `src/index.ts` for CLI Remotion rendering).
2. Instruct Gemini to update **story-layer files first**:
   - `story.ts`: `SHOTS`, `XFADE`, `FLASH_AT`, `CAMS`, `KICKS`, `DOF`, `FOREGROUND`, physics curves.
   - `build.ts` & `paint.ts`: Custom set pieces, signs (`fxSign` / unlit sign material), ground layout, sight-line clearances.
   - `cast.ts` & `toon.ts`: Cast placements, expressions, blinks (`0.5–2.3 s`, 4-frame half/shut/shut/half), walk cycles (`on ones`).
3. Leave calibrated engine files (`shade.ts`, `cardshade.ts`, `ink.ts`, `lensblur.ts`, `grade.ts`, `lights.ts`, `Bridge.tsx`) untouched unless adjusting per-short parameters (`LIGHTS`/`LOOK` tweaks or `dofAt` focus targets).

### Step D — Audio Synchronization
1. Once picture timestamps in `story.ts` are frozen, update `templates/audio/timeline.py`, `sfx.py`, and `music.py` so footfalls, impacts, and musical hits land on exact frame timings.
2. On a local machine with Python (`numpy`, `scipy`) and `ffmpeg`, run `mix.py` to generate voice-ducked `-15 LUFS` `mix.wav`.

### Step E — Gemini Multimodal Look & QA Review
Because Claude Code's `Opus max` sub-agent verifier and `SendMessage` loop are removed:
1. Render key test stills locally with `node templates/scripts/bridge-stills.mjs` (or inspect frames live in the Vite `@remotion/player` preview inside AI Studio).
2. Optionally compose side-by-sides against `references/frames/` using `python3 templates/scripts/sbs_sheet.py`.
3. Attach the rendered stills or `short_qa.py` contact sheets (`sheet_0000.jpg`, etc.) directly to Gemini and prompt it to score and critique against the **Look Targets** and **Readability Traps** in `agent-skills/cartoon-3d-short/SKILL.md`:
   - Ink crispness & `NOINK` character separation
   - Two-tone shadow warmth (`day`) / violet shadows & backlight (`golden`)
   - Character proportions (`3.5 HH`), plum outline weight, zero blush/catchlights
   - Camera motion smoothness (`18–40 f` smootherstep glides, creeping holds, zero static holds `>= 12 f`)
   - Readability traps (swing two-rope geometry, near-lens clipping, unlit signs, leg-height rails)

---

## 3. Running Inside Google AI Studio vs. Locally

- **Supported in Google AI Studio:**
  - Interactive WebGL playback & scrubbing via `@remotion/player` (`http://localhost:3000`).
  - TypeScript type-checking (`npm run lint`) and Vite production bundling (`npm run build`).
  - Gemini-driven scripting, `story.ts` / `build.ts` / `cast.ts` / `toon.ts` / audio script authoring, and `bridge_shots.py` shot JSON extraction.
- **Requires a Local Workstation:**
  - Headless 2K Chromium MP4 rendering (`npx remotion render ... --scale 1.3333`) and `bridge-stills.mjs` (AI Studio container has no Chrome/Chromium binary or `@remotion/renderer` installed).
  - Running Python DSP audio synthesis (`numpy` and `scipy` are not preinstalled in AI Studio's Python environment) and Pillow-based QA/comparison scripts (`sbs_sheet.py`, `short_qa.py`).

Refer to `docs/SETUP_AND_EXECUTION.md` for full local installation and rendering commands.
