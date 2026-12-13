---
name: cartoon-3d-short
description: Portable cartoon 3D animated short skill (Three.js + Remotion + Python DSP), directed by Google Gemini or any compatible AI agent. See agent-skills/cartoon-3d-short/SKILL.md for the canonical specification.
---

# Cartoon 3D Story Short Skill (Gemini + Three.js + Remotion)

> **Canonical Workflow Docs:**
> - **Portable Skill Spec:** [`agent-skills/cartoon-3d-short/SKILL.md`](agent-skills/cartoon-3d-short/SKILL.md)
> - **Gemini Role & Pipeline:** [`GEMINI.md`](GEMINI.md)
> - **Universal Agent Rules:** [`AGENTS.md`](AGENTS.md)
> - **Setup & Execution Guide:** [`docs/SETUP_AND_EXECUTION.md`](docs/SETUP_AND_EXECUTION.md)

This skill builds a ~55–70 s vertical animated story short (`1080x1920`, `30 fps`, exported locally at 2K `1440x2560`) in the **2D bean-head characters in an ink-outlined, two-tone 3D Three.js world** style, proven on *The Bridge That Fell for a Song* (`templates/bridge/`).

All Claude Code-specific commands, APIs, and harness tools (`~/.claude/`, `Opus max`, `SendMessage`, `SendUserFile`) have been replaced with universal Gemini + standard CLI/browser workflows:
- **Gemini handles:** topic/fact selection, narration script (~3.7 words/s), storyboard & shot plan (`story.ts`), camera moves & `DOF`/`FOREGROUND` planning, scene layout (`build.ts`), character direction & acting beats (`cast.ts`/`toon.ts`), audio cue alignment, and multimodal visual QA on rendered frames/contact sheets.
- **Three.js + Remotion + Python DSP handle:** deterministic 3D/2D rendering (`templates/bridge/`), audio synthesis/mastering (`templates/audio/`), and frame-level QA checks (`templates/scripts/`).

Follow [`agent-skills/cartoon-3d-short/SKILL.md`](agent-skills/cartoon-3d-short/SKILL.md) in full before authoring or modifying a short. Preserve `/LICENSE` (MIT, Copyright © 2026 Mr omi) and treat `references/frames/` and `references/sheets/` strictly as private style-study references (never redistribute as original assets).
