# Authoring a New Story

The repo is a production kit, not a prompt-to-video generator. A film is a **story pack**: a folder with its own
timeline, camera, blocking and score, rendered by the shared engine (Three.js world + ink + DOF + grade + grain) and the
shared Python audio suite. `templates/whistle/` is a complete worked example — an 11 s short, "The First Whistle" —
you can copy and rewrite.

`templates/kampung/` is the second worked pack ("Layang-layang di Sawah", 15 s, `LayangSawah`). Its own `world.ts`
builds a Javanese golden-hour terrace, and it is the reference for anything the whistle pack does not cover: a bespoke
set, two characters in frame, hard cuts inside one place, a crane reveal, a prop on its own keyed path (the kite, with
its string drawn as a `THREE.Line` from the boy's spool), and a second score module (`kampung_score.py`) built on
suling/bonang/kendang/gong voices synthesized in the same suite.

`templates/studio/` is the third example and a different shape: one data-driven composition (`StudioFilm`) that renders
any **script document** from a shared library of characters and locations. It is also a working tool — `npm run dev`
opens a dashboard to build those documents from Indonesian prompts and preview the real film. See §9.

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

`tsconfig.json` only includes `src` and `templates/bridge`, so `npx tsc --noEmit` does not see a copied pack. Typecheck
the pack explicitly, or a `void`ed helper or a mistyped key only shows up at render time:

```powershell
npx tsc --noEmit --strict --skipLibCheck --jsx react-jsx --target ES2022 --module ESNext `
  --moduleResolution bundler --lib ES2022,DOM,DOM.Iterable --allowImportingTsExtensions `
  --isolatedModules --moduleDetection force --useDefineForClassFields templates/<myfilm>/<Film>.tsx
```

Check the stills at: the first frame of every shot, each effect beat, the last frame, and both sides of every cut.
Look for feet that float (missing `blob`), characters cropped mid-face, effects covering a mouth/eye, and foreground
geometry between the camera and the subject (chains, posts) during moves.

Also check the **last frame of each shot**, not just its first: a slow push or a crane drifts the framing, and the hero
prop can slide into a frame edge by the cut. `templates/kampung/` hit exactly that — the held kite ended up clipped by
the right edge at the end of the establishing shot until the push-in was cut to a third.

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

## 8. What the second pack adds (`templates/kampung/`)

- **A bespoke world.** `world.ts` is story-specific there: terraces, volcano, stilt houses, warung, palms, bananas,
  straw stooks, and a kite built from unlit painted geometry (`MeshBasic`) plus a `THREE.Line` string rebuilt every
  frame from the boy's spool to the kite's bridle. Anything that must never receive the toon shading is `MeshBasic`
  and lives on `NOINK`.
- **A prop on its own keyed path.** The kite is animated from `KITE_KEYS` in `story.ts` (eased, with sway and roll),
  independent of the bridge physics. Because a kite that high is far from every size cue, it scales with altitude
  (`ks = 1 + 4.6 * smooth((y - 5) / 24)`); without that it is a few pixels in the reveal.
- **A camera-relative sun, frozen per shot.** `shotSun(id, ...)` bakes `az`/`el` into a direction on the first update of
  each shot, so a crane can tilt without the sun sliding across the sky. Tune `az`/`el` per shot in `lights.ts`, not per
  frame.
- **Focus as a story beat.** The reveal pulls focus off the boy onto a point between him and the kite (`revealFocus`),
  so the pair stay readable while the valley goes soft. `cInf` is the CoC in pixels; keep it <= 3.5 on wide shots or
  the village turns to mush.
- **Expressions are size-dependent.** `laugh` (the squeezed "><" eyes plus an open mouth) is a beat inside a close-up,
  but once the head is under ~250 px in a 1080-wide frame the same face reads as a shout — the crane reveal looked
  angry until both characters settled to `smile_closed` (happy arcs + closed smile) at 12.4–12.6 s. Judge every face at
  the size it is actually on screen, and let the laughs resolve as the camera pulls away.
- **A second score voice set.** `kampung_score.py` synthesizes bonang/kenong/gong (modal bronze), a suling (the suite's
  `I.whistle` with more breath), kendang hand drum, crickets, wind and kite whooshes — all from `dsp.py` /
  `instruments.py`, mastered through the same `mix.limiter` to -15.0 LUFS.

## 9. The studio (`templates/studio/` + `src/studio/`)

A library, not a pack. Everything is a small JSON document in `public/library/`; the renderer reads the same files the
dashboard writes, so a character keeps its exact face and outfit in every film that casts it.

| Document | Folder | What it pins down |
|---|---|---|
| `CharacterSpec` | `public/library/characters/` | `outfit` (the exact `Outfit` toon.ts draws) + `seed` (head shape 1..7) + `scale` |
| `LocationSpec` | `public/library/locations/` | `kind` (`sawah` / `pasar`), `waktu` (`senja` / `pagi`), `props` flags, `seed` |
| `ScriptSpec` | `public/library/scripts/` | `locationId`, `cast` (character + per-shot `actions` + ground `at` + facing), `set` (a `lapak-ayam` and when it is knocked over), `twist` (a mid-shot turn for one character), `seconds` (12/15/18) |

- **One composition.** `StudioFilm` takes `{ location, characters, script }` (a `FilmProps`), builds the world and a
  `makeTimeline` from it, and renders three equal shots (wide → medium → close that cranes). `calculateMetadata`
  derives the duration from `script.seconds`; `--props=<file>` renders any saved script.
- **Everything is deterministic.** A character is just an `Outfit` + seed for `toon.ts`, so the same document is
  byte-identical at any distance. The cameras are cast-aware: `story.ts` solves each shot's distance from the cast's
  bounds, so two people 4 m apart and one person alone both stay framed.
- **Three shots, three actions.** A cast entry still has one `action` (old scripts keep working), but the studio writes
  `actions: [Action, Action, Action]` so a character can arrive, do something, then react. The vocabulary is
  `berdiri | melambai | tertawa | menunjuk | berjalan | berlari | marah | kaget | takut | usil | malu | menawarkan`. The
  new ones are poses, not just faces: *marah* = hand on the hip + pointing arm, *kaget* = both arms up, *takut* = hands
  raised in front of the chest, *usil* = one arm reaching up to the goods on the counter, *malu* = hands clasped at the
  waist, *menawarkan* = sales mode: beaming, right hand hoisting a raw chicken piece (bone, flesh, skin patch, same
  palette as the stall) beside the head, left palm open toward the customer. A
  walk or run only moves during the shot that asks for it, so arrival and reaction can share one 15 s film. The wide
  shot also solves its distance from the cast span, so a customer walking in at the left edge is inside the frame from
  frame one instead of being sliced by it.
- **A stall that reacts.** `set: [{ kind: "lapak-ayam", characterId, knockAt }]` builds a chicken stall (table, cloth
  valance, chopping board, basin of raw chicken, painted *AYAM POTONG / SEGAR* sign) where the vendor stands when the
  sale happens — so a vendor who walks in still ends up behind it. `knockAt` is film time: the table takes a damped
  knock, the basin tips off the edge, and the pieces arc to the ground with a little bone and skin so they read as
  chicken, not pebbles. A character whose action is `usil` reaches for the goods over the 1.9 s before the knock; on a
  child the hand rises above the shoulder, because a child's hand only meets a counter that way. At the knock everybody
  gasps, then settles into the reaction the next shot already asks for (the vendor starts scolding, the culprit cowers)
  — so the cut into the close-up lands on a pose the story has earned. Without a `knockAt`, reactions are unchanged.
- **The comedy plot twist.** `twist: { characterId, action, at }` overrides that character's shot action from film
  time `at` on (the engine applies it in `cast.ts` after the knock reaction, so it also works without a stall). The
  parser writes one when the prompt names a discount (*diskon*, *setengah harga*, *potongan harga*, *murah*, *obral*,
  *promo*, *tawar*): the seller turns to `menawarkan` at 75 % of the film — 11.3 s in a 15 s script, inside the close-up
  just before the crane lifts at 12.0 s — so the final crane frame is the whole tableau: seller beaming with the
  chicken, mother and child gasping. A bare reaction clause ("bu susi kaget") after the mischief/anger clause is read as
  the third-shot reaction rather than the arrival, so those lines also land in shot 3.
- **Storyboard scenes (multi-location films).** A script with `scenes` replaces the three equal shots with an
  ordered list of `SceneSpec`s (`locationId`, `seconds`, `camera`, optional `focusObject` / `focusCharacterId`,
  own `cast`, optional `fx`, `note`): one scene = one shot on its own set with its own blocking, and the
  top-level `cast` stays the film-wide union for props and dialogue. `shots` locks the per-scene frame counts
  (written when a storyboard is saved) so the score can land cues on the picture; `freezeAt` holds the last
  frame as a still while captions and audio run on. `bima-telat-sekolah` uses this for its bedroom → lane →
  school sprint; `bu-susi-sinyal-hilang` (9 scenes, 60 s, kamar → gang → sawah) adds the phone quest. Scene
  cast entries can carry `enter` / `leave` (seconds into the scene), `to` (walk/run target, which turns `sinyal`
  into a marching sprint) and `prop: "phone"`: a dark-cased phone with a sky-blue screen and an always-on
  airplane-mode badge that the raised arm (`sinyal`: hand up, waving at the sky) or the hanging arm (`pesan`,
  `panik`, `tertunduk` with prop) draws over the body. `fx` `ciprat` throws a water splash at `at` seconds on
  that side, and a soaked phone-quest character keeps the phone raised while dripping (`wet` pained face).
  Dialog tones drive the face during the phone poses: a `kaget` line flips the runner to a shocked face and
  `takut` to a nervous one while the pose and prop stay, so the reveal lands on the speaker's face (Bu Susi's
  "Terus voice note-ku...?!" at 53.3 s) — other actions and every pre-storyboard script are unchanged.
- **Quest score.** `studio_score.py` detects a phone-quest script (`is_quest`: any `sinyal` / `pesan` action in
  the cast) and hands it to `quest_score` instead of the stall/panic cues: bedroom pad plucks, a clock tick
  that doubles its tempo before the jolt, timpani heartbeat, scrape-and-run scramble; a heroic sprint groove
  with gallop footsteps, horn + fife theme, glock stabs and whoops; a soaking splash; a fanfare arrival; a
  music-box recording lullaby that resolves on the "terkirim" line (+1.35 s) with a ka-ching; sneaky pizzicato
  for the kid's entrance; then at `twist.at` a ka-ching, a six-beat jingle, a sad-trombone *wah wah wah waaah*,
  a cheeky tag under the last line and the final button at `freezeAt`. The stall film, the panic (BIMA) cues and
  every other script keep their existing path byte-for-byte.
- **The dashboard** (`npm run dev`): *Karakter* (prompt → spec → edit → save; **+ Karakter baru** / **Duplikat** for
  creating characters from scratch with inline validation, **Buat dengan AI** for a DeepSeek draft, visual attributes
  including kacamata / jenggot-brewok / celemek / topi caping / celana pendek, and a **Suara karakter** panel with
  actor/provider/Gemini voice + acting-style override and a *Coba suara* preview), *Lokasi* (prompt → flags → live
  Player preview of the real set), *Naskah* (cast, three action selects per player, positions, stall + knock time,
  twist toggle + character/action/time, a *Dialog* list of speaker/time/tone/text rows → Player preview → save → a
  copyable render command), *Setting* (active voice style + actor voice table and tone directions, Classai Router /
  DeepSeek AI integration + connection test, key status). Previews are the real composition, not mockups.
- **Named voice + audio styles** (`templates/audio/voice_styles.json`): a style locks the TTS provider policy, Gemini
  model (`gemini-3.8-flash-lite-tts` in `natural`), per-actor Gemini voice + base acting style + light EQ, the tone
  directions, `max_pause`, dialogue level (`dlg_level`) and sidechain ducking (`duck_db`). `active` chooses the style
  every render uses; `STUDIO_VOICE_STYLE` or `studio_score.py --style <id>` overrides it for one run, and *Setting →
  Pakai* rewrites `active`. A character document can still override its profile per character
  (`"voice": {"actor": "nenek", "provider": "gemini", "gemini": {"voice": "id-id-tutor-1", "style": "calm, warm"}, "rate": 10}`);
  precedence is actor preset → active style actor → character `voice` fields → `GEMINI_VOICE_<ACTOR>` env (only when the
  character did not set a Gemini voice). `templates/audio/studio_voice.py` exposes `catalog` / `info` / `preview` to the
  dashboard so *Suara karakter* shows the resolved profile and synthesizes a short preview with the same cache.
- **AI integration (optional).** *Setting → Integrasi AI* stores `CLASSAI_BASE_URL` (default
  `https://router.classai.id/v1`), `CLASSAI_MODEL` (default `deepseek-v4.1-flash`) and `CLASSAI_API_KEY` in the
  git-ignored `.env.local`; the browser only receives `keySet` and a masked tail. *Tes koneksi* calls
  `/chat/completions`; *Karakter → Buat dengan AI* asks the model for a constrained JSON sheet (name, role, build,
  seed, outfit colours, hat, optional voice), which the server validates and merges over the offline rule parser's
  draft — unknown or unsupported requests are reported in `unsupported` instead of being invented. Without a key the
  button shows a clear error and *Baca prompt* remains the offline path.
- **Offline prompt parser** (`src/studio/parse.ts`): Indonesian keywords → canonical spec. It reads roles, garments,
  colours, headwear, skin, place kind, time of day and set dressing, and returns whatever it did not understand in
  `unsupported` so the UI can show it instead of dropping it. No network call and no model. For scripts it reads the
  three beats (arrival → mischief → anger), assigns one action per shot, infers a chicken `lapak-ayam` when the prompt
  says *penjual ayam* / *jual ayam* in a market, and puts the knock 1.9 s into the second shot. A stall script then gets
  stall blocking instead of the generic slots: the seller ends up behind the counter, the culprit ends in reach of the
  basin (using the same walk arithmetic the renderer integrates), and the rest of the family waits on the customer side.
  The lapak's `characterId` is also the film's lead, so the close-up belongs to the seller even if they are not first
  in the cast list. A discount phrase also becomes the script's `twist` (see above).
- **Funny dialogue, automatically.** `parseScript` also writes an editable
  `dialog: [{ characterId, at, text, tone, tempo?, dur? }]` list (`tempo` is an optional pacing multiplier; `dur` is
  added by the score run). A 15 s chicken-stall script with a twist gets a seven-line comedy exchange anchored to the
  knock (`knockAt`) and the twist (`twist.at`): the vendor's sales pitch, the mother's order + warning, the child's
  cheeky reach ("Cuma lihat… wah, gede banget!"), the vendor scolding, the child blaming the basin, the discounted
  offer, and the mother's stunned "Dua kilo!". Offsets are tuned to the measured Gemini line lengths, with `tempo`
  1.05/1.21 on the three fast lines so they clear the knock/twist/button beats. Other scripts get one or two light
  entrance lines. Tones are `biasa | jual | kesal | usil | takut | kaget`.
- **The score** (`templates/audio/studio_score.py <id>`): a bouncy 120 bpm C-major comedy cue synthesized offline from
  the same DSP/instrument/SFX modules as the packs (nothing sampled, nothing downloaded). It reads the script JSON and
  follows the beats: cheerful oom-pah (tuba, pizzicato "pah" chords, vibes+glock tune, brush/snare, walking footsteps)
  for the arrival; half-step tiptoe pizzicato + soft whoosh while the culprit reaches; at `knockAt` a crash cymbal,
  timpani, spring *boing*, basin rattle and three gasps ("whoa" voices for seller, mother, child); mock-serious
  sad-trombone *wah wah wah waaah* + pomping tuba/snare under the scolding; a reverse-cymbal swell and a snare roll into
  `twist.at`, where a *ka-ching* cash-register bell + glock sparkle flip the tune into a bright sales jingle with a
  final button 0.72 s before the end. Market breeze and birds sit underneath. Scripts without a stall or twist still
  get the theme and the button. Mastered with the house limiter to −15.0 LUFS integrated / −1.2 dBTP, exact length
  `seconds * 48000` samples; writes `public/library/audio/<id>.wav` and `out/naskah/<id>-score.wav`.
- **Spoken dialogue + captions.** When the script has `dialog` lines, the same script voices them. With
  `GEMINI_API_KEY` set (put it in `.env.local`, which is git-ignored; see `.env.example`) it uses **Google Gemini TTS**
  through the REST `generateContent` endpoint with a `speech_metadata.style` direction per line — one whole-line
  synthesis, so Gemini's own intonation and acting survive. Every cast role maps to its own Indonesian voice in the
  active style (`voice_styles.json` → `styles.natural.actors`): Bu Dwi (`muslimah`) `id-id-podcaster-2`, Bu Susi
  (`ibu`) `id-id-storyteller-1`, Joko (`anak`) `voice_txizqu7q7dyx` (a Voice-design id of this project; falls back to
  `id-id-assistant-1`), pemudi `id-id-storyteller-1`, nenek/wanita `id-id-tutor-1`, bapak `id-id-podcaster-1`, kakek
  `id-id-podcaster-3`, pria `id-id-assistant-1`; the model is `gemini-3.8-flash-lite-tts`. Only a light EQ is applied
  (no pitch/formant shift or saturation). The style's `tone_style` appends the line's tone to the actor's base style
  (`jual` upbeat salesy, `kesal` scolding, `usil` mischievous, `takut` nervous, `kaget` shocked; `biasa` leaves the
  base style alone). Each line is cached by hash of model+voice+style+text as `g-<hash>.wav` under
  `public/library/audio/voice/` (git-ignored). Calls are paced `GEMINI_TTS_MIN_GAP` seconds apart (default 21 s,
  ~3 RPM), and a daily-quota 429 stops the batch at once while already-cached lines stay reusable. The free tier
  caps each TTS model at 10 requests per day: `GEMINI_TTS_FALLBACK_MODEL` (e.g. `gemini-3.8-flash-tts`) names a
  second Gemini model with its own quota and cache files — once the primary model's quota is spent, the remaining
  uncached lines are synthesized with the fallback model, and later runs reuse whichever cache file exists
  (`bu-susi-sinyal-hilang`: the 10 lines up to 33.8 s on the pinned lite model, the last 8 lines from the recording
  scene to the freeze on `gemini-3.8-flash-tts`). Silences longer
  than the style's `max_pause` (0.30 s; `GEMINI_TTS_MAX_PAUSE` overrides) inside a line are tightened, and an optional
  per-line `tempo` (default 1.0) applies ffmpeg `atempo` at decode time — pitch
  and timbre stay, only the pacing changes. `STUDIO_TTS=auto` (default) picks Gemini when the key is present; no key or
  `STUDIO_TTS=edge` uses the **edge-tts fallback**: Microsoft's two Indonesian neural voices (`pip install edge-tts`;
  only `id-ID-GadisNeural` and `id-ID-ArdiNeural` exist), built into per-character **actor chains** — TTS rate/pitch,
  a resample formant shift (different body size), chest/head EQ shelves, presence peak, a touch of saturation, a gain
  offset, a pan slot and its own phrase-gap length. That cast is deliberately far apart: Bu Dwi (Gadis, lower and
  chestier, centre), Bu Susi (Gadis, higher and brighter, left), Joko (Ardi, pitched to a child, formants shifted
  +4 semitones, fast and bright, right). In the fallback, tones add another layer (`jual` brighter and faster, `kesal`
  lower and harder, `usil` cheeky, `takut` faster/higher, `kaget` high), and lines are split into acted phrases at
  `!`, `?`, `.` and `…`, each synthesized separately with its own punctuation accent, chunk level and breath-sized gap
  (punchlines get an extra beat); each phrase is cached by hash of voice+rate+pitch+text. A character document can
  override any part of its profile, e.g. `"voice": {"pitch": -34, "rate": 56, "shift": -0.8, "gap": 0.07}` for edge,
  or `"voice": {"provider": "gemini", "gemini": {"voice": "id-id-podcaster-2", "style": "warm, chatty"}}`. Lines are
  trimmed of TTS silence, shaped and panned by cast order (index 0 centre, 1 left, 2 right). The music bed
  sidechain-ducks about 6 dB under each line (attack 40 ms, release 110 ms), the voice bus sits about 6 dB over the
  ducked bed, and the whole mix is remastered to -15.0 LUFS / -1.2 dBTP. Phone-quest films (`quest_score`) bake a
  deeper per-line duck plus a speech-band ride into the mastered bed (the fanfare arrival and sprint horn are dense
  right up to the cuts) and land on -15.0 LUFS after the guard limiter; BIMA and every other script keep the plain
  path. If no provider can synthesize a line (missing
  key/package or offline on a cache miss), the affected lines are skipped with a warning and the score still renders;
  `--no-voice` (also on `render:studio`) forces that path. After scoring, `studio_score.py` writes each line's measured
  length back to `dialog[].dur` in the script JSON (and clears stale values for lines that were not voiced). In the
  picture, `StudioFilm` draws the active line as a cream comic bubble with the speaker's name pill, popping in at the
  bottom of the frame for the measured `dur + 0.12 s` (clamped before the next line and the film end), falling back to
  a text/tone estimate (`0.2 + length / chars-per-second`, from 11.5 for `biasa` up to 32 for `usil`) when no `dur`
  has been measured yet. The dashboard keeps a line's `tempo` when saving and drops `dur` when its text is edited so
  the next score run refreshes it.
- **Audio in the picture.** `FilmProps.audio` carries the WAV path under `public/`; `StudioFilm` renders
  `<Audio src={staticFile(props.audio)} />` next to the scene, so Remotion muxes it into the MP4 (h264 + aac) and the
  dashboard Player plays it too. The dev API's `/api/film` runs the score script on save (so the preview has sound) and
  returns `audio` / `scoreError`; `/api/library` lists which scripts already have a WAV. Without `audio` the film stays
  silent.
- **The dev API** (`vite.config.ts`, `studio-library` plugin) lists/saves/deletes documents (characters are validated
  before saving) and writes the film payload (`public/library/films/<id>.json`, git-ignored). It also serves the
  Setting tab (`GET /api/settings`, `POST /api/settings/ai`, `POST /api/settings/voice-style`), the optional AI calls
  (`POST /api/ai/test`, `POST /api/ai/character`) and character voice previews (`POST /api/voice/info`,
  `POST /api/voice/preview`, WAVs under git-ignored `public/library/audio/voice/`). It seeds the library on first run
  from `templates/studio/seed.ts`.
- **Render:** copy the command from *Naskah*, or

  ```powershell
  npm run render:studio -- pagi-di-pasar
  ```

  which resolves the script's location and cast from disk, runs `templates/audio/studio_score.py <id>` to synthesize
  the score + dialogue voices, writes the payload with `audio: "library/audio/<id>.wav"`, and calls
  `remotion render ... StudioFilm ... --props=... --gl=angle --concurrency 3`. Add `--no-score` for a silent render or
  `--no-voice` for score + SFX + captions without spoken lines. `npm run score:studio -- <id>` regenerates just the
  WAV.

QA the studio like a pack, with two additions: typecheck the templates with the explicit flags from §6, and render at
least one still per location/time-of-day (`sawah` senja and `pasar` pagi use different light presets). The dashboard's
own code is covered by `npx tsc --noEmit` (it imports `templates/studio`, so that also typechecks the engine).
