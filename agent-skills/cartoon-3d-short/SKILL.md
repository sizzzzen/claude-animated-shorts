---
name: cartoon-3d-short
description: Produce a ~55-70 s vertical 3D-world + 2D-character cartoon story short (bean-head characters with plum outlines on Three.js cards, inked 3D town with two-tone shading, sky/fog, gather thin-lens DOF, gliding cameras, synthesized SFX + score) rendered deterministically via Three.js inside Remotion, directed by Google Gemini.
---

# Cartoon 3D Story Short (Gemini + Three.js + Remotion)

Proven reference implementation: **The Bridge That Fell for a Song** (`templates/bridge/`, 67.5 s, 2025 frames at 30 fps, `1080x1920`).

- **Reusable 3D/2D Engine Templates:** `templates/bridge/`
- **Procedural Audio Pipeline (Python DSP):** `templates/audio/`
- **Rendering & QA Helper Scripts:** `templates/scripts/`
- **Style Study References (private study only):** `references/` (`STYLE_BIBLE.md`, `reports/*.md`, `frames/`, `sheets/`)

## Ethical & Licensing Rules
- Preserve `/LICENSE` (MIT License, Copyright © 2026 Mr omi) and attribution to the original `sizzzzen/claude-animated-shorts` project.
- Reference frames (`references/frames/`) and contact sheets (`references/sheets/`) are **study material only**. Never redistribute them as original assets, never trace/copy reference scripts, characters, or shots, and never name reference channels in scripts or metadata.
- Story, script, characters, and voice are always original.

## Production Rules
- No burned-in captions or status labels in the video render.
- English narration in one steady, deadpan-friendly tone (~3.7 words/s).
- Humor/twists come from verified factual details.
- Audio loudness targets: voice stem reference; SFX events `-6 dB` relative to voice (beds independent); music `+3 dB` nominal (`MUSIC_TARGET` `-9.5` to `-12` LU relative to voice, `-3 dB` speech duck); final mix `-15 LUFS`, `<= -1.0 dBTP` (`CEIL_DBTP = -1.2`).
- Final local export resolution: 2K vertical `1440x2560` (`--scale 1.3333` from `1080x1920`).

---

## Step-by-Step Pipeline (Gemini-Directed)

### 1. Topic & Verified Facts
Pick one surprising true historical/scientific story with a clear physical cause-and-effect plus an everyday visual analogy.
- Gemini writes the verified facts with source notes at the top of `SCRIPT.md`.

### 2. Script (~3.7 words/s, 55–70 s)
Use the proven 8-beat structure (see `templates/SCRIPT_example.md`):
1. **Hook:** The absurd core fact in one punchy line.
2. **Setting:** Year, place, civic pride.
3. **Action:** Escalation over 3–4 visual beats, each noticeably bigger.
4. **Snap:** The moment the mechanism fails.
5. **Deadpan double line:** *"Luckily ... / Unluckily ..."*.
6. **Explanation:** One core physics/engineering idea taught via an everyday analogy (e.g., pushing a child on a swing).
7. **Consequence:** The real-world rule or change it caused.
8. **Callback twist:** Closing irony/comparison.
- Never narrate what the audience already clearly sees on screen.

### 3. Voice & Word Alignment
Voice synthesis and word alignment run externally/locally:
- Record or synthesize `voice/voice.wav` (clean mono/stereo PCM WAV).
- Generate `voice/words.json` word timestamps using a speech-to-text / forced-alignment tool and inspect key beat timestamps by hand.
- **Everything in `story.ts`, `cast.ts`, and `templates/audio/` locks to `words.json`.**

### 4. Shot Plan (`story.ts`)
Copy `templates/bridge/` into your project's video module (or customize directly for preview):
- `SHOTS`: `{ id, a, b, light: "day" | "golden", crowd, tau? }`.
- `XFADE`: Crossfade frame widths at time/location transitions.
- `FLASH_AT`: Single dramatic white flash frame after the hook.
- `CAMS`: Per-shot camera keys `{ f, dur?, cut?, s: (f) => { pos, look, fov, roll } }`.
- `KICKS`: Frame-alternating 7-frame impact kicks (`kickAt()`).
- `DOF` / `dofAt`: Per-beat focus points & infinity CoC radius (`cInf` in 1080p pixels).
- `FOREGROUND` / `fgAt`: Near framing elements at `0.3–0.5x` focus distance in ~1/3 of MS/CU shots.
- **Timing Rule:** Visual reactions and expression swaps land `0–3` frames (`LEAD = 2 / FPS`) **before** their trigger word.

### 5. World, Lighting & Textures (`lights.ts`, `shade.ts`, `build.ts`, `paint.ts`, `world.ts`)
- **Do not replace or simplify the shading architecture.**
- `lights.ts`: Camera-relative sun frozen per shot (`LIGHTS`), paired with `LOOK` sky/water/cloud palettes.
- `shade.ts`: Two-tone Lambert/Phong world shading (`twoTone()`) and `untone()` inverse color mapper.
- `build.ts`: Procedural town, hero structures, fences/props, optional Kenney CC0 GLB recoloring, and automatic camera sight-line culling.
- `paint.ts`: Procedural Canvas2D textures (`planksHD`, `beamHD`, `stoneHD`, `cobbleHD`, `grassHD`, `roofHD`, `facadeHD`, `chainHD`, `waterNear`/`waterFar`, `cloudHD`). Painted seams stay 0.7–0.9x world ink width and ~half contrast; never duplicate geometry edges that `InkPass` already inks.
- `world.ts`: 4-stop elevation sky dome, horizon-matched linear fog, river depth gradient shader, per-frame posing, and contact shadow blobs.

### 6. Characters & Effects (`toon.ts`, `cast.ts`, `cardshade.ts`)
- `toon.ts`: `600x1000` Canvas2D drawing engine (`Pen`), soles at `y = 975`. Bean-shaped heads (`h/w ~0.94`), `3.5 HH` adult / `2.85 HH` kid builds, stick limbs (`~0.055 W`), ink-dot hands, plum variable-width outline (`#241726`), 14 facial expressions, no blush, no eye catchlights.
- `cast.ts`: Camera-facing billboards placed on `NOINK` (`layer 3`), animated **on ones** (no 2s/3s holds), `4`-frame shaped blinks (`half / shut / shut / half`) every `0.5–2.3 s` + across swaps.
- `cardshade.ts`: Custom card shader driven by scene light + soft side/vertical gradients (never flat `emissive`).

### 7. Post-Processing Chain (`Bridge.tsx`, `ink.ts`, `lensblur.ts`, `grade.ts`)
- Keep the exact composer order (`multisampling={4}`):
  `InkPass` -> `LensBlurPrePass` -> `LensBlurMainEffect` -> `BloomEffect` -> `ToneMappingEffect(NEUTRAL)` -> `GradeEffect` (keep `GrainEffect` off by default).
- Every pixel parameter scales by `outputHeight / 1920`.

### 8. Procedural Audio (`templates/audio/`)
- Only build/re-run audio **after locking picture timestamps** in `story.ts`.
- Mirror `story.ts` constants into `timeline.py`, map cues in `sfx.py` and score sections in `music.py`, and render stems + `-15 LUFS` mastered `mix.wav` locally via Python (`numpy`, `scipy`) + `ffmpeg` (`mix.py`).

### 9. Interactive & Still Look Checks
- **In Browser (AI Studio or Local Vite):** Preview and scrub all frames interactively via `npm run dev` (`@remotion/player`).
- **Local CLI Stills:** Run `node templates/scripts/bridge-stills.mjs out/<name>/x_ 100,400,1340 0.5` (set `BRIDGE_ENTRY` if rendering a dedicated Remotion entry, and `REMOTION_BROWSER_EXECUTABLE` if Chrome isn't auto-detected).
- **Multimodal Gemini Review:** Optionally build comparison strips with `python3 templates/scripts/sbs_sheet.py out.jpg --ours ... --ref ...` and feed images to Gemini for numerical/visual review against the Look Targets below.
- **Optional Modular Sandboxes:** If splitting work across separate focused sessions, use separate directories (`src/videos/<name>_{cam,world,mat,char,post}`) and merge via `python3 templates/scripts/bridge_merge.py --root . cam,world,mat,char,post`, running `npx tsc --noEmit` after every merge.

### 10. Final Local 2K Render, Mux & QA
On a local workstation with Chromium, Node, Python (`numpy`, `pillow`), and `ffmpeg`:
1. Export video:
   `npx remotion render src/index.ts <CompositionId> out/<name>/video.mp4 --codec h264 --crf 16 --scale 1.3333`
2. Mux audio (Remotion writes a silent audio track):
   `ffmpeg -y -i out/<name>/video.mp4 -i out/<name>/audio/mix.wav -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 192k -shortest out/<name>/final.mp4`
3. Extract shot metadata & run automated QA:
   `python3 templates/scripts/bridge_shots.py src/videos/<name>/story.ts out/<name>/shots.json`
   `python3 templates/scripts/short_qa.py out/<name>/final.mp4 out/<name>/qa out/<name>/shots.json`
4. Inspect `out/<name>/qa/report.md` and `sheet_*.jpg` with Gemini for unplanned pops, black/white frames, or static holds `>= 12` frames.

---

## Calibrated Visual & Motion Benchmarks (Preserved from `templates/bridge/`)

- **Light Presets (`lights.ts`, sun frozen per shot, camera-relative):**
  - **Day:** `az 75 / el 48`, `lit [1.58, 1.50, 1.33]`, `shade [0.30, 0.29, 0.36]`, `lift [0.05, 0.06, 0.11]`, sky `#3e7fd2` -> horizon `#b8d0ec`, fog matching horizon `25 -> 300 m`.
  - **Golden:** `az 6 / el 7` (backlit low sun), warm key `#FFB36B`, violet-blue shade, sky `#ffc47c` -> `#8a6f8a`, peach fog past `50 m`, HDR sun disc + bloom, card shadows on.
- **Ink (`ink.ts`):** `#030303`, `5.1 px` near (`6 m`) -> `3.3 px` far (`90 m`) at `1080p`, creases `x0.8` from `35 deg`, depth jumps from `1%`, far fog tint `0.3`, billboards on `NOINK`.
- **DOF (`lensblur.ts` + `dofAt`):** `cInf` at `1080p`: CU/inserts `12–16 px`, MS `10–12 px`, FS/wides/establishing `0–7 px`, focus on subject eyes.
- **Camera (`story.ts`):** Cuts on big reframes; smootherstep `glide` `18–40 f` (`<= 25 px/f` at `720p`); push-in `0.15–0.35 %/f` on every hold (`0.6 %/f` on emphasis); `4–5 deg` emphasis rolls; `7 f` alternating `kickAt` on impacts; zero handheld float.
- **Characters (`toon.ts` / `cast.ts`):** Bean heads `h/w 0.94`, plum ink `#241726`, eyes `0.26 W` apart, no blush, `3.5 HH` adults (`1.4 HH` legs), walk bob `5%`, side lean `1–7 deg`, planted stride, `0.5–2.3 s` blinks (`4 f` shaped).

## Readability Traps (Checklist for Every New Scene/Prop)
1. **Swing ropes:** Never draw a single rope behind a seated figure (reads as a hanging). Always draw two ropes to a wide plank with the character seated between them (`swingKid`) inside an A-frame clearing the swing arc.
2. **Near-lens clutter:** Props closer than `~2 m` to any animated camera become giant edge blobs. Check every camera path against floating props.
3. **Cut-off bushes:** Bushes sliced by the frame edge look like disembodied green spheres—frame them cleanly or move/cull them.
4. **Flags:** Avoid accidental foreign flag patterns (e.g., red + yellow star/diamond); match period/setting accurately.
5. **Readable signs:** Unlit (`MeshBasicMaterial`) material on painted signs so side-lighting never turns text/diagrams muddy grey-blue.
6. **Golden rim light:** Inner rim only on head/torso; offset outer copies create ugly picture-frame halos.
7. **Eye-line vs. railings:** Keep camera elevation around `2.5 m` near bridge railings so rails cross legs, not chests/faces.
8. **QA freeze false positives:** Any hold `>= 12` frames without subtle `push()` triggers frozen-span alerts in `short_qa.py`.
