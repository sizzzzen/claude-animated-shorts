# Authoring a New Story

The repo is a production kit, not a prompt-to-video generator. A film is a **story pack**: a folder with its own
timeline, camera, blocking and score, rendered by the shared engine (Three.js world + ink + DOF + grade + grain) and the
shared Python audio suite. `templates/whistle/` is a complete worked example — an 11 s short, "The First Whistle" —
you can copy and rewrite.

**Reused by every pack** (do not copy unless you need to change the look):

| Piece | Files |
|---|---|
| Post chain, kit loading, composition shell | `templates/bridge/Bridge.tsx` (copy its `Inner`/`ShotView`) |
| Ink lines, lens blur/DOF, grade, grain | `ink.ts`, `lensblur.ts`, `grade.ts`, `post.tsx`, `shade.ts`, `cardshade.ts` |
| World, set painting, props, town | `world.ts`, `paint.ts`, `build.ts` |
| Character drawing library (faces, poses, outfits) | `toon.ts` |
| Audio instruments and DSP | `templates/audio/instruments.py`, `dsp.py`, `mix.py` |

**Written per story:** `story.ts` (edit + camera + lens), `cast.ts` (blocking/expressions/effects), optionally
`build.ts` for new sets, and a score module in `templates/audio/`.

---

## 1. Copy the pack

```powershell
Copy-Item -Recurse templates\whistle templates\<myfilm>
```

Register the new composition in `src/remotion.tsx` (see step 5) and give the score its own output names.

## 2. `story.ts` — the edit

Everything is in frames at 30 fps. `TOTAL` is the length; `SHOTS` partitions `[0, TOTAL)` into shots, each with a
light preset and a crowd mode (a tag your `cast.ts` reads).

```ts
export const SHOTS: ShotDef[] = [
  { id: 1, a: 0,   b: 84,  light: "golden", crowd: "vignette", tau: (t) => t },
  { id: 2, a: 84,  b: 186, light: "golden", crowd: "vignette", tau: (t) => t },
  // ...
];
```

Camera keys are evaluated per frame and eased (`smootherstep`) between keys; `cut: true` starts a new move instead of
blending. `dolly()` pushes toward the look point, `pushK()` is the soft push-in ramp used by the example.

```ts
const CAMS: Record<number, Key[]> = {
  1: [{ f: 0,   s: (f) => dolly([6.9, 7.9, -42], [8.45, 7.05, -33.9], pushK(f, 0, 0.0008), { fov: 40 }) }],
  2: [{ f: 84,  s: (f) => dolly([8.0, 7.55, -37.4], FACE, pushK(f, 84, 0.0012), { fov: 38 }) }],
  // a crane: second key with its own duration
  // 4: [{ f: 276, s: S4a }, { f: 276, dur: 54, s: S4b }],
};
export const camAt = (id: number, f: number) => run(CAMS[id], f);
```

Depth of field is a list of `{ f, cInf, focus }` entries; `cInf` is the maximum circle of confusion in pixels and
`focus` returns a world point (defaults to the look point). Add `dur` to pull focus over time.

`XFADE` crossfades place changes by stacking two canvases; leave it empty (`{}`) when every shot is in the same place
— hard cuts avoid double-exposed faces. `BEATS` is the shared contract with the score (seconds), and `layersAt` /
`dofAt` are consumed by the composition.

The bridge-physics stubs (`deckY`, `bridgeState`, `drop*`, `SNAP`, `shapeZ`, …) must exist because `world.ts` imports
them. For a story where nothing collapses, keep `SNAP = 1e6` as in the example; the deck only breathes.

## 3. `cast.ts` — blocking

`stage(id, t, b, cam)` returns `{ places, fx }` for shot `id` at time `t` (seconds). Add a branch on your crowd tag:

```ts
if (s.crowd === "vignette") vignette(id, t, cam, out);
```

Helpers:

- `person(cam, { i: seed, o: KID, okey: "kid" }, x, y, z, { side, mirror }, frontOpts, sideOpts)` — one flat
  character, sized by distance (the pool caches drawings by key).
- `blob(out, x, y, z)` — contact shadow; call it for anyone standing on the ground.
- `FrontOpts` drives `expr`, `mode: "stand" | "stroll" | "march" | "sit" | "fall"`, `phase`, `tilt`, `headTilt`,
  `look`, `blink` (use `lidAt(t, seed, swapTimes)`), `wave`, `prop`.
- `out.fx.push({ key, cw, ch, draw, x, y, z, w, h, rot, soft })` — an unlit card. Existing drawings: `fxNote`,
  `fxPuff`, `fxBurst`, `fxStars`, `fxSplash`, `fxRing`, `fxCreak`.

Effects animate by drawing a different canvas per frame (`draw: (p) => fxPuff(p, u)`); include `u` in the cache key
or the pool reuses a stale drawing.

## 4. Score — `templates/audio/`

Write `<film>_score.py` next to the suite (copy `whistle_score.py`). It synthesises stems with `instruments.py`
(`musicbox`, `whistle`, `glock`, `pluck`, `pad`, …), places foley with `dsp.place`, normalises each stem, then masters
through `mix.limiter` to **-15.0 LUFS integrated / -1.2 dBTP**.

- Duration: `N = ns(TOTAL / 30)` — the sample count must equal the picture length exactly.
- Key every sound to the same `BEATS` values used by `cast.ts`.
- Write the WAV to `out/<film>/` and `public/bridge/` (the pack loads shared kit assets from `public/bridge/`).
- Embed it so renders are self-contained:

```tsx
<Audio src={staticFile("bridge/whistle_score.wav")} />
```

## 5. Register the composition

In `src/remotion.tsx`:

```tsx
<Composition id="FirstWhistle" component={WhistleShort} durationInFrames={WHISTLE_FRAMES}
  fps={30} width={1080} height={1920} />
```

`WHISTLE_FRAMES = TOTAL`. Add npm scripts for convenience (see `package.json`).

## 6. QA before the master

```powershell
npx tsc --noEmit
npx remotion compositions src/remotion.tsx
npx remotion still src/remotion.tsx FirstWhistle out/qa/f130.png --frame=130 --scale=0.5 --gl=angle
npx remotion render src/remotion.tsx FirstWhistle out/qa/preview.mp4 --scale=0.5 --gl=angle --concurrency 3
```

Check the stills at: the first frame of every shot, each effect beat, the last frame, and both sides of every cut.
Look for feet that float (missing `blob`), characters cropped mid-face, effects covering a mouth/eye, and foreground
geometry between the camera and the subject (chains, posts) during moves.

Then the master:

```powershell
python templates/audio/whistle_score.py
npx remotion render src/remotion.tsx FirstWhistle out/bridge/whistle_full.mp4 --gl=angle --concurrency 3
```

## 7. Verify the file

```powershell
$ff = "node_modules\@remotion\compositor-win32-x64-msvc\ffprobe.exe"
& $ff -v error -show_entries format=duration,size:stream=codec_name,width,height,nb_frames,duration -of default=noprint_wrappers=1 out\bridge\whistle_full.mp4
```

Expect `nb_frames` = `TOTAL`, duration = `TOTAL / 30`, h264 + aac, 1080x1920. Decode audio to WAV and measure with
`dsp.integrated` / `dsp.true_peak`; the AAC should stay within ~0.1 dB of the WAV master.

Reference for the example (this machine): `whistle_full.mp4` — 330 frames, 11.000 s, 1080x1920, score
-15.1 LUFS / -2.7 dBTP, 8.3 MB; a full-res render takes a few minutes at `--concurrency 3 --gl=angle`.
