# The Bridge That Fell for a Song — render & score runbook

How the bridge deliverables in this repo are produced: the original 67.5 s film, the 29.5 s recut in three
framings, and the 15 s vertical teaser. Every number below was measured on the last build; re-measure after
any change to `story.ts`, the EDLs or the audio suite.

Deliverables land in `out/bridge/` (git-ignored). The compositions themselves are the source of truth.

---

## 1. Compositions

| id | size | frames | duration | sound |
|---|---|---|---|---|
| `BridgeShort` | 1080×1920 | 2025 | 67.500 s | silent — narration stem is not in this repo |
| `BridgeRecut` | 1080×1920 | 886 | 29.533 s | `public/bridge/recut_score.wav` (embedded) |
| `BridgeRecutWide` | 1920×1080 | 886 | 29.533 s | same embedded score |
| `BridgeRecutSquare` | 1080×1080 | 886 | 29.533 s | same embedded score |
| `BridgeTeaser` | 1080×1920 | 450 | 15.000 s | `public/bridge/teaser_score.wav` (embedded) |

All four recut/teaser variants share one world, one camera language and one cut grid; they differ only in canvas
size. `ShotView` reads `useVideoConfig()`, so a new framing needs no shader work:

- Three.js `fov` is vertical, so wider canvases keep the authored vertical framing and reveal more of the town
  to the sides (open matte) instead of cropping the portrait composition.
- Every pixel-sized post parameter already scales with output height (`pxScale = height / 1920` in `ink.ts`),
  so ink widths, DOF, bloom and grain keep their relative size.

`BridgeShort` has no audio stream: `templates/audio/mix.py` ducks music under a narration stem
(`voice/voice.wav` + `voice/words.json`) that was never checked in, and its per-section music levels are
computed relative to that voice. Do not "score" it with the bare bed — its shot timings are built around
narration beats. The recut and teaser are music-led by design and are the deliverables that carry sound.

---

## 2. Prerequisites

```bash
npm install                 # Remotion, three, react
python -c "import numpy, scipy"   # audio suite
set REMOTION_TMP=D:\remotion-tmp  # any drive with room: each bundle copies public/
```

Renders here used `--gl=angle` (real GPU). `swiftshader` works but is 5–10× slower. `--max-retries` does not
exist in Remotion 4 — don't pass it.

---

## 3. Score first (required before any render with audio)

```bash
npm run score      # python templates/audio/recut_score.py
```

What it does:

1. Renders the suite's full 67.5 s bed once (`music.py` + `sfx.py`) and caches it in
   `%REMOTION_TMP%\bridge_audio\music_raw.npy` / `sfx_raw.npy`. Delete those to force a re-synthesis (~3 min).
2. Slices the bed through the same EDL the picture uses — one integer slice per segment. At 30 fps and 48 kHz
   one frame is exactly **1600 samples**, so there is no resampling and no drift.
3. Crossfades each join linearly over the segment's dissolve length, so sound and picture move together.
4. Lifts the SFX **+9 dB** (the suite authored them against the missing voice stem) and masters the sum through
   `mix.limiter` to the suite's house targets: **−15 LUFS integrated, −1.2 dBTP** ceiling.
5. Writes `out/bridge/bridge_recut_score.wav`, `out/bridge/bridge_teaser_score.wav` and the copies the
   compositions read through `staticFile()`: `public/bridge/recut_score.wav`, `public/bridge/teaser_score.wav`.

Because the scores are embedded with `<Audio>`, a render is self-contained — no separate FFmpeg mux step.

---

## 4. Render

```bash
npm run render:recut     # out/bridge/bridge_recut_full.mp4        1080×1920
npm run render:wide      # out/bridge/bridge_recut_wide_full.mp4   1920×1080
npm run render:square    # out/bridge/bridge_recut_square_full.mp4 1080×1080
npm run render:teaser    # out/bridge/bridge_teaser.mp4            1080×1920
npm run render:all       # the four above, in order
```

Raw equivalents (what the scripts run):

```bash
npx remotion render src/remotion.tsx BridgeRecut out/bridge/bridge_recut_full.mp4 \
  --concurrency 3 --gl=angle
```

Previews: add `--scale 0.5` (4× faster) and write to a `*_scored.mp4` name. Measured on this machine at full
resolution, concurrency 3: recut 12 m 15 s, wide 13 m 36 s, square 11 m 47 s, teaser 6 m 26 s.

---

## 5. Sync contract

`SEGMENTS` in `templates/bridge/recut.tsx` and `teaser.tsx` must stay identical to the matching entry in
`EDLS` in `templates/audio/recut_score.py` (`src`, `len`, `fade` in frames). If you re-cut the picture, edit
both, then re-run `npm run score` before rendering.

Current recut EDL (10 segments, 886 f):

| # | recut | source | dissolve |
|---|---|---|---|
| 1 | 0.00–2.60 | 0.00–2.60 | 0 |
| 2 | 2.27–5.93 | 4.67–8.33 | 10 f |
| 3 | 5.67–9.07 | 18.00–21.40 | 8 f |
| 4 | 8.80–12.13 | 21.83–25.17 | 8 f |
| 5 | 11.87–15.20 | 28.67–32.00 | 8 f |
| 6 | 15.00–17.40 | 32.93–35.33 | 6 f |
| 7 | 17.20–21.27 | 35.40–39.47 | 6 f |
| 8 | 21.07–22.60 | 58.00–59.53 | 6 f |
| 9 | 22.27–25.20 | 43.67–46.60 | 10 f |
| 10 | 24.87–29.53 | 62.33–67.00 | 10 f |

Teaser EDL (6 segments, 450 f): `0–60`, `643+75`, `871+75`, `987+96`, `1076+75`, `1310+101`, dissolves
`0/6/6/6/6/8`. The snap (source frame ~1038) lands at 16.56 s in the recut and 8.00 s in the teaser.

---

## 6. QA

```bash
FF=node_modules/@remotion/compositor-win32-x64-msvc/ffprobe.exe

# streams, geometry, frame count, timing
$FF -v error -show_entries stream=codec_type,codec_name,width,height,r_frame_rate,duration,nb_frames \
        -show_entries format=duration,size -of default=noprint_wrappers=1 out/bridge/<file>.mp4
```

- **No blank frames:** extract one frame per second and check the smallest JPEG is not ~3.8 KB (that size is a
  blank frame — it is how the earlier `EffectComposer` bug showed up).
- **Audio is really in the file:** decode the AAC track to WAV and measure `integrated()` / `true_peak()` from
  `templates/audio/dsp.py`; expect ≈ −15 LUFS and ≤ −1.2 dBTP.
- **Video unchanged by muxing:** extract the same timestamp from the silent and scored file and compare hashes.

Last build, measured from the final MP4s: all recut variants **−15.06 LUFS / −1.25 dBTP**, teaser
**−15.10 LUFS / −1.21 dBTP**, every file 886 f (teaser 450 f), no blank frames.

---

## 7. Delivered files (in `out/bridge/`, not tracked)

| file | bytes | notes |
|---|---|---|
| `bridge_recut_full.mp4` | 68,977,607 | 1080×1920 master, embedded score |
| `bridge_recut_wide_full.mp4` | 83,334,943 | 1920×1080 master |
| `bridge_recut_square_full.mp4` | 52,920,726 | 1080×1080 master |
| `bridge_teaser.mp4` | 29,110,306 | 1080×1920, exactly 15.000 s |
| `bridge_recut_scored.mp4` | 27,556,046 | 540×960 preview (legacy mux path) |
| `bridge_recut_wide_scored.mp4` | 33,563,475 | 960×540 preview |
| `bridge_recut_square_scored.mp4` | 21,217,148 | 540×540 preview |
| `bridge_recut_score.wav` | 8,505,644 | 24-bit / 48 kHz master |
| `bridge_teaser_score.wav` | 4,320,044 | 24-bit / 48 kHz master |
| `bridge_video.mp4` | 52,669,259 | original 67.5 s film, silent |
| `simple_test.mp4` | 612,406 | renderer smoke test (MD5 `1BFE7661F0C6A1957E1ADD53BB5CB04F`) |

The `*_scored.mp4` previews still carry a score muxed with FFmpeg (`-c:v copy`, AAC 192 kb/s). That path is
kept only as a record of the earlier delivery; new renders embed the score, so prefer `*_full.mp4`.
