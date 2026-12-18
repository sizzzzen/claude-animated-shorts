# Cartoon 3D Animated Shorts (Gemini + Three.js + Remotion)

An open-source production kit for 55–70 s vertical animated story shorts: flat bean-head 2D characters inside an ink-outlined, two-tone 3D Three.js world, rendered deterministically with Remotion and procedural Python DSP audio.

Originally released as `sizzzzen/claude-animated-shorts` (Copyright © 2026 Mr omi, MIT License) and adapted for a universal, **Google Gemini-powered AI agent workflow** with zero dependency on Claude Code or Claude APIs.

Proven on **The Bridge That Fell for a Song**, a 67.5 s short about the 1831 Broughton suspension bridge.

---

## Repository Structure

| Path | What it is |
|---|---|
| `AGENTS.md` | Universal cross-agent contract: architecture boundaries, cross-file invariants, attribution rules |
| `GEMINI.md` | Google Gemini workflow manual (creative writing, storyboarding, camera/character direction, multimodal QA) |
| `agent-skills/cartoon-3d-short/SKILL.md` | Portable production skill with calibrated visual/audio benchmarks & readability traps |
| `docs/SETUP_AND_EXECUTION.md` | Dependency audit, AI Studio preview vs. local workstation MP4/audio build instructions |
| `docs/BRIDGE_RENDER.md` | Runbook for the bridge deliverables: score generation, all four render commands, EDL sync contract, loudness targets, QA |
| `docs/NEW_STORY.md` | How to author a new story: pack layout, `story.ts`/`cast.ts` contracts, score module, QA and verification |
| `SKILL.md` | Root skill pointer synced to `agent-skills/cartoon-3d-short/SKILL.md` |
| `src/` & root Vite configs | Browser preview app (`@remotion/player` on port `3000`) |
| `templates/bridge/` | Full reusable source of the bridge short: world, characters, ink, lens blur, grade, story/camera |
| `templates/whistle/` | Worked example of a **new** story pack ("The First Whistle", 11 s): own `story.ts` + `cast.ts`, shared engine |
| `templates/kampung/` | Second worked pack ("Layang-layang di Sawah", 15 s): full Javanese rice-field world in `world.ts`, two-character blocking, hard cuts + crane reveal |
| `templates/audio/` | Procedural Python audio synthesis (`numpy` + `scipy`): SFX, march music, ducked mastering (`mix.py`); studio films add Indonesian TTS dialogue via Google Gemini TTS (default when `GEMINI_API_KEY` is set) with optional `edge-tts` fallback |
| `templates/scripts/` | Local rendering & QA utilities (`bridge-stills.mjs`, `bridge_shots.py`, `bridge_merge.py`, `sbs_sheet.py`, `short_qa.py`) |
| `references/STYLE_BIBLE.md` | Narrative & visual formula measured across 20 reference shorts (study reference) |
| `references/reports/` | Seven measured reports: motion, depth, textures, characters, lighting, outlines, grade |
| `references/frames/` | 38 reference frames (`540x960`) for private style comparison only |
| `references/sheets/` | 20 reference contact sheets (`60` frames each) for private style comparison only |

---

## Quick Start

### 1. Interactive WebGL Preview (Google AI Studio or Local Browser)
```bash
npm install
npm run dev
```
Open port `3000` to scrub and play `BridgeShort` live via `@remotion/player`.

### 2. Creating a New Short with Gemini
1. Read `GEMINI.md`, `agent-skills/cartoon-3d-short/SKILL.md` and `docs/NEW_STORY.md`.
2. Copy `templates/whistle/` as the starting pack and rewrite `story.ts` (shots, camera, lens) + `cast.ts` (blocking).
3. Add a `<film>_score.py` in `templates/audio/` keyed to the same `BEATS`, register the composition, then preview at `--scale 0.5` before the master.
4. Keep all pixel rendering deterministic inside **Three.js + Remotion** and local audio synthesis inside **Python DSP**.
5. See `docs/SETUP_AND_EXECUTION.md` for the dependency matrix and `docs/NEW_STORY.md` for the QA checklist.

### 3. Render the scored cuts
```bash
npm run score          # synthesise + master the recut and teaser scores
npm run render:all     # 9:16, 16:9 and 1:1 recut masters + the 15 s teaser
```

The new-story example has its own score and master:

```bash
npm run score:whistle  # 11 s waltz + whistle, -15 LUFS master
npm run render:whistle # out/bridge/whistle_full.mp4 (1080x1920, 330 f)
npm run score:kampung  # 15 s gamelan-flavoured cue in D (suling, bonang, kendang, gong), -15 LUFS master
npm run render:kampung # out/bridge/kampung_full.mp4 (1080x1920, 450 f)
```

Studio Kampung (dashboard `npm run dev` → *Karakter / Lokasi / Naskah / Setting*) renders scored films with
auto-captioned comedy dialogue and a distinct Indonesian voice per character (Bu Dwi, Bu Susi and Joko each have their
own voice and tone direction):

```bash
# optional: natural Gemini TTS voices (free tier) — copy .env.example to .env.local and set GEMINI_API_KEY
pip install edge-tts      # optional fallback without a key: Edge neural voices, cached under public/library/audio/voice/
npm run score:studio -- lapak-ayam-bu-dwi   # score + SFX + dialogue → public/library/audio/<id>.wav
npm run render:studio -- lapak-ayam-bu-dwi  # out/naskah/lapak-ayam-bu-dwi.mp4 (add --no-voice to skip TTS)
```

Voice and audio settings are locked in a named render style (`templates/audio/voice_styles.json`, active `natural`:
Gemini `gemini-3.8-flash-lite-tts`, the per-actor Indonesian voices, acting style, tone directions and mix). Every
render uses the active style, so the approved sound stays consistent; switch or inspect styles in the dashboard's
**Setting** tab, and add new styles under `styles` in that JSON. With at least one Gemini key set, dialogue uses Gemini TTS
(`STUDIO_TTS=auto`, the default, or `gemini`); without one, or with `STUDIO_TTS=edge`, it falls back to `edge-tts`.
Each synthesized line is cached under `public/library/audio/voice/` (git-ignored), and the scorer stores the measured
length in `dialog[].dur` so captions follow the voice. If no provider can synthesize a line (missing key/package or
offline on a cache miss) it is skipped with a warning and the score still renders. The free Gemini TTS tier allows
10 requests per day per model. Add one key per AI Studio account with `GEMINI_API_KEYS=key1,key2` or
`GEMINI_API_KEY_2`, `_3`, … and the scorer moves to the next key whenever one hits its daily quota or is rejected.
A Voice-design custom voice (`voice_…`) is only accessible to the AI Studio account that created it, so keys from
other accounts are skipped for that voice (HTTP 404) while stock `id-id-*` voices work on any key.
`GEMINI_TTS_FALLBACK_MODEL=gemini-3.8-flash-tts` adds a second Gemini model (its own quota and cache files) when
every key is spent on the primary model.

The **Setting** tab also stores an optional **Classai Router** key for DeepSeek (`deepseek-v4.1-flash`) in `.env.local`
and tests the connection; with it, **Karakter → Buat dengan AI** drafts a character from a sentence (the offline
rule-based *Baca prompt* always works without a key). **Karakter** can also create/duplicate characters, set visual
attributes (kacamata, jenggot/brewok, celemek, topi caping, mahkota, …) and override a character's voice with a *Coba
suara* preview. See `docs/NEW_STORY.md` §9 for voice casting, tone styles, ducking and caption rules.

New visual attributes go through a short review loop instead of being invented at random: whatever the drawing
engine (`templates/studio/toon.ts`) cannot draw stays listed as **Belum dipahami**, and **Minta AI rancang atribut**
asks DeepSeek for one concrete brief (field name, trigger words, placement, how to draw it from the front and side).
The brief is saved as a JSON request under `public/library/attribute-requests/`; a coding agent then implements it in
`toon.ts` + `src/studio/parse.ts`, verifies it with `npx tsc --noEmit` and a rendered still, and the attribute becomes
native (like `hijab`, `apron` or `crown`). **Abaikan** hides a request for that character without deleting the text.

`docs/BRIDGE_RENDER.md` has the EDLs, the picture/score sync contract, loudness targets and the QA checks.

---

## Notes
- Set `REMOTION_TMP` to a folder on a drive with generous free space when running local CLI renders (each Remotion bundle copies `public/`).
- Story, characters, and voice should always be your own original creations.

## License & Reference Attribution
- Software code and documentation are licensed under the **MIT License** (see `/LICENSE`, Copyright © 2026 Mr omi, originally from `sizzzzen/claude-animated-shorts`).
- **Study-Only Reference Materials:** Images in `references/frames/` and `references/sheets/` are included strictly as private style-study references. Do not redistribute those reference images as original creative assets or copy reference scripts/characters/shots.
