# Original comedy score for a Studio Kampung script (templates/studio): a bouncy 120 bpm oom-pah cue in C major,
# synthesized offline from templates/audio/dsp.py + instruments.py + sfx_gen.py. Every sound is generated here.
#
# The script JSON is the contract (public/library/scripts/<id>.json):
#   - a chicken stall with knockAt  -> cheerful arrival groove, tiptoe pizzicato as the hand reaches, then the crash
#   - the `twist` (seller turns to sales mode mid-shot) -> mock-serious trombone scolding, reverse-cymbal swell,
#     "ka-ching!" and a bright sales jingle that ends with a button
#   - per-shot actions              -> walking footsteps, the knock reactions, the harsh scolding and its whistle-stop
# Generic scripts (no stall, no twist) get the same bouncy theme with a button at the end.
#
# Comedy dialogue: when the script has `dialog` lines, each one is voiced by a TTS backend (STUDIO_TTS=gemini|edge|auto;
# auto = Gemini when GEMINI_API_KEY is set in the environment or .env.local, else edge-tts), cached per phrase under
# public/library/audio/voice/ so repeat renders are offline and identical, trimmed, EQ'd and panned by the character.
# The music ducks under each line, then the whole mix is mastered to the house target.
#
# Mastered like the rest of the house: own limiter to -15.0 LUFS integrated / -1.2 dBTP ceiling, exact film length.
# Writes public/library/audio/<id>.wav (read by StudioFilm through staticFile) and out/naskah/<id>-score.wav.
# Run:  python templates/audio/studio_score.py <script-id> [--no-voice]
import asyncio
import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import numpy as np
from scipy.signal import butter, lfilter, resample, sosfilt

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)


def load_env():
    """read KEY=VALUE pairs from .env.local (git-ignored) without overriding variables already set"""
    p = os.path.join(ROOT, ".env.local")
    if not os.path.exists(p):
        return
    try:
        with open(p, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    except OSError:
        pass


load_env()

from dsp import (SR, TAU, ns, rng, pan, place, fades, integrated, true_peak, write_wav, make_ir, convolve_st,
                 hp, phase, tt, modal, dbg, shelf, biquad)  # noqa: E402
from mix import limiter, TARGET_LUFS  # noqa: E402
import instruments as I  # noqa: E402
import sfx_gen as S  # noqa: E402

DLG_LEVEL = -15.5      # active-speech loudness of the dialogue bus (LUFS) before the final master
DLG_DUCK_DB = -6.0     # how far the music bed dips under a spoken line
DLG_OVER_BED = 12.0    # how far the music bed sits under the spoken voice (dB, in the speech band)
VOICE_RMS = -15.0      # the dialogue bus' own even level, before any ducking or mastering
VOICE_GAIN = 9.0       # the dialogue bus' master gain over the bed (the bed is the film's level, the words ride over)
SOS_SPEECH = butter(4, [300.0, 4000.0], btype="band", fs=SR, output="sos")   # where the words live
VOICE_DIR = os.environ.get("STUDIO_VOICE_DIR") or os.path.join(ROOT, "public", "library", "audio", "voice")
CHAR_DIR = os.path.join(ROOT, "public", "library", "characters")
VOICE_STYLES_FILE = os.path.join(HERE, "voice_styles.json")
FEMALE_ROLES = {"ibu", "muslimah", "pemudi", "nenek"}
TONE_MOD = {"biasa": (0, 0), "jual": (6, 8), "kesal": (8, -8), "usil": (0, 4), "takut": (10, 6), "kaget": (4, 10)}
PAN_BY_INDEX = [0.0, -0.28, 0.24, -0.4, 0.4, -0.2]

FPS = 30
F = I.m2f
R0 = rng(2026)


# ---------------------------------------------------------------- read the script
def script_path(sid):
    return os.path.join(ROOT, "public", "library", "scripts", f"{sid}.json")


def load_script(sid):
    p = script_path(sid)
    if not os.path.exists(p):
        sys.exit(f"naskah '{sid}' tidak ada: {p}")
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def acts_of(c, si):
    a = c.get("actions")
    return a[si] if a and si < len(a) else c.get("action", "berdiri")


# ---------------------------------------------------------------- small effects
def boing(f0=180.0, vel=1.0, r=None, dur=0.75):
    """cartoon spring: pitch drops fast, with a wobble that dies out"""
    r = r or rng(0)
    t = tt(dur)
    f = f0 * (1 + 0.9 * np.exp(-t / 0.045)) * (1 + 0.17 * np.exp(-t / 0.2) * np.sin(TAU * 14.0 * t))
    ph = phase(f)
    y = np.sin(ph) + 0.45 * np.sin(2 * ph + 0.4) + 0.2 * np.sin(3 * ph + 0.9)
    env = np.exp(-t / 0.2) * (1 - np.exp(-t / 0.003))
    return fades(y * env * vel, 0.001, 0.06)


def bell(f, r, dur=0.8, tau=0.4):
    """bright till/counter bell partials"""
    t = tt(dur)
    y = np.zeros(len(t))
    for fk, a, tk in ((f, 1.0, tau), (2.0 * f, 0.45, tau * 0.7), (2.76 * f, 0.3, tau * 0.35),
                      (4.07 * f, 0.16, tau * 0.22), (5.4 * f, 0.1, tau * 0.14)):
        if fk < SR * 0.45:
            y += a * np.exp(-t / tk) * np.sin(TAU * fk * t + r.uniform(0, TAU))
    y += hp(r.standard_normal(len(t)), 4000) * np.exp(-t / 0.002) * 0.25
    return fades(y * (1 - np.exp(-t / 0.0006)), 0.0004, 0.08)


def ka_ching(r, vel=1.0):
    """cash register: two bright pings 85 ms apart plus a fistful of coins"""
    a = bell(F(96), r, 0.9, 0.45)   # C7
    b = bell(F(100), r, 0.8, 0.34)  # E7
    k = ns(0.085)
    n = max(len(a), k + len(b))
    y = np.zeros(n)
    y[:len(a)] += a
    y[k:k + len(b)] += 0.8 * b
    for j in range(9):
        c = S.clink(r, f0=r.uniform(3200, 6500), dur=0.12, bright=1.2)
        kk = ns(0.04 + j * 0.035 + r.uniform(-0.01, 0.01))
        e = min(n, kk + len(c))
        y[kk:e] += 0.35 * c[:e - kk] * (0.9 ** j)
    return y * vel


def rev_cym(dur, r, bright=1.7):
    """reversed cymbal swell ending exactly at the end of the returned cue"""
    y = I.cymbal(0.8, r, dur=max(dur, 0.9), bright=bright)
    n = ns(dur)
    y = y[:n][::-1].copy()
    return y * np.linspace(0, 1, len(y)) ** 2.2


# ---------------------------------------------------------------- dialogue voices (Gemini TTS / edge-tts, cached)
# Two TTS backends share these acting profiles:
#   - gemini (default when GEMINI_API_KEY is set): every actor gets its own Indonesian voice from the Gemini Voice
#     Library (id-id-*; prebuilt names like "Kore" also work) plus a short English style per line tone. A line is
#     synthesized whole, so Gemini's own intonation, pauses and acting survive; only a light EQ is applied (no
#     pitch/formant shifting, which sounds processed). GEMINI_VOICE_<ACTOR> (e.g. GEMINI_VOICE_ANAK=voice_...) swaps in
#     a Voice-design id of your own project.
#   - edge (fallback / STUDIO_TTS=edge): Edge ships only two Indonesian neural voices, so the cast is built from
#     those two bases plus a per-character "actor" chain: TTS rate/pitch, a resample pitch/formant shift (different
#     body size, not just a higher voice), EQ (chest vs. head voice), phrase gaps and a small gain offset.
VOICE_ACTORS = {
    "muslimah": dict(label="Bu Dwi", voice="id-ID-GadisNeural", rate=50, pitch=-28, shift=-0.6,
                     hp=95, lowf=260, low=2.2, presf=3800, pres=0.8, airf=7500, air=0.0, gain=0.8, gap=0.09, drive=0.25,
                     gemini=dict(voice="id-id-podcaster-2", style="warm, lively, expressive",
                                 hp=95, lowf=260, low=1.0, presf=3800, pres=0.4, airf=7500, air=0.0)),
    "ibu": dict(label="Bu Susi", voice="id-ID-GadisNeural", rate=50, pitch=18, shift=0.0,
                hp=150, lowf=300, low=-1.8, presf=4300, pres=2.4, airf=7500, air=1.8, gain=-0.6, gap=0.12, drive=0.0,
                gemini=dict(voice="id-id-storyteller-1", style="gentle, polite, conversational",
                            hp=150, lowf=300, low=-0.8, presf=4300, pres=0.8, airf=7500, air=0.8)),
    "pemudi": dict(label="pemudi", voice="id-ID-GadisNeural", rate=48, pitch=16, shift=0.2,
                   hp=140, lowf=300, low=-1.0, presf=4400, pres=1.6, airf=7500, air=1.0, gain=-0.2, gap=0.06, drive=0.05,
                   gemini=dict(voice="id-id-storyteller-1", style="relaxed, casual, friendly",
                               hp=140, lowf=300, low=-0.6, presf=4400, pres=0.8, airf=7500, air=0.6)),
    "nenek": dict(label="nenek", voice="id-ID-GadisNeural", rate=30, pitch=-18, shift=-0.5,
                  hp=110, lowf=280, low=1.2, presf=3600, pres=0.4, airf=7000, air=-0.5, gain=0.0, gap=0.09, drive=0.15,
                  gemini=dict(voice="id-id-tutor-1", style="warm, gentle, unhurried",
                              hp=110, lowf=280, low=0.8, presf=3600, pres=0.2, airf=7000, air=-0.2)),
    "anak": dict(label="anak", voice="id-ID-ArdiNeural", rate=62, pitch=100, shift=4.0,
                 hp=190, lowf=260, low=-4.0, presf=4800, pres=3.2, airf=7500, air=2.0, gain=0.4, gap=0.05, drive=0.15,
                 gemini=dict(voice="id-id-assistant-1", style="cheeky, playful, excitable",
                             hp=190, lowf=260, low=-2.0, presf=4800, pres=1.2, airf=7500, air=1.0)),
    "bapak": dict(label="bapak", voice="id-ID-ArdiNeural", rate=36, pitch=-26, shift=-0.7,
                  hp=80, lowf=220, low=2.5, presf=3600, pres=0.2, airf=7000, air=-0.5, gain=0.2, gap=0.06, drive=0.15,
                  gemini=dict(voice="id-id-podcaster-1", style="friendly, steady, conversational",
                              hp=80, lowf=220, low=1.2, presf=3600, pres=0.2, airf=7000, air=-0.2)),
    "kakek": dict(label="kakek", voice="id-ID-ArdiNeural", rate=22, pitch=-38, shift=-1.0,
                  hp=90, lowf=240, low=1.8, presf=3400, pres=0.0, airf=6800, air=-0.8, gain=0.0, gap=0.10, drive=0.2,
                  gemini=dict(voice="id-id-podcaster-3", style="calm, unhurried, warm",
                              hp=90, lowf=240, low=1.0, presf=3400, pres=0.0, airf=6800, air=-0.4)),
    "pria": dict(label="pria", voice="id-ID-ArdiNeural", rate=40, pitch=0, shift=0.0,
                 hp=90, lowf=260, low=0.8, presf=3800, pres=0.8, airf=7500, air=0.0, gain=0.0, gap=0.055, drive=0.1,
                 gemini=dict(voice="id-id-assistant-1", style="casual, relaxed, conversational",
                             hp=90, lowf=260, low=0.6, presf=3800, pres=0.4, airf=7500, air=0.0)),
    "wanita": dict(label="wanita", voice="id-ID-GadisNeural", rate=46, pitch=10, shift=0.0,
                   hp=130, lowf=300, low=-0.6, presf=4200, pres=1.2, airf=7500, air=0.6, gain=-0.2, gap=0.06, drive=0.05,
                   gemini=dict(voice="id-id-tutor-1", style="warm, friendly, conversational",
                               hp=130, lowf=300, low=-0.4, presf=4200, pres=0.5, airf=7500, air=0.3)),
}
GEMINI_FALLBACK = dict(voice="id-id-podcaster-1", style="warm, natural", hp=110, lowf=280, low=0.6, presf=4000,
                       pres=0.4, airf=7500, air=0.0, gain=0.0, model="")
_EDGE_KEYS = ("voice", "rate", "pitch", "shift", "hp", "lowf", "low", "presf", "pres", "airf", "air", "gain", "gap", "drive")
_GEMINI_KEYS = ("voice", "style", "hp", "lowf", "low", "presf", "pres", "airf", "air", "gain", "model")
# how each line tone is directed (Gemini wants short English style strings; the persona itself lives in the voice)
TONE_STYLE = {
    "biasa": "",                      # the actor's base style alone (Gemini's own default acting)
    "jual": "cheerful, upbeat, salesy, calling out to customers, speaking a bit fast",
    "kesal": "annoyed, scolding, raised voice, speaking fast, exasperated",
    "usil": "mischievous, teasing, excited, speaking fast",
    "takut": "nervous, defensive, blurting it out quickly, scared",
    "kaget": "surprised, shocked, gasping, excited",
}


def load_voice_styles():
    """read templates/audio/voice_styles.json (named render voice styles); missing file = no style overrides"""
    try:
        with open(VOICE_STYLES_FILE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"active": "", "styles": {}}


def active_style():
    """the named voice style every render uses: STUDIO_VOICE_STYLE overrides the file's `active` entry."""
    data = load_voice_styles()
    styles = data.get("styles") or {}
    name = (os.environ.get("STUDIO_VOICE_STYLE") or data.get("active") or "").strip()
    if name not in styles:
        name = next(iter(styles), "")
    st = dict(styles.get(name) or {})
    st["id"] = name
    return st


def style_value(key, default=None):
    v = active_style().get(key, default)
    return default if v is None else v


_GEMINI_SPENT = {}  # (api key, model) -> quota/error message; a spent key is skipped for that model


def gemini_keys():
    """Ordered Gemini API keys from GEMINI_API_KEYS, GEMINI_API_KEY and GEMINI_API_KEY_<n> (never logged)."""
    keys = []

    def add(raw):
        for part in re.split(r"[,;\s]+", str(raw or "").strip()):
            if part and part not in keys:
                keys.append(part)

    add(os.environ.get("GEMINI_API_KEYS"))
    add(os.environ.get("GEMINI_API_KEY"))
    numbered = []
    for name, value in os.environ.items():
        m = re.fullmatch(r"GEMINI_API_KEY_(\d+)", name)
        if m and str(value or "").strip():
            numbered.append((int(m.group(1)), value))
    for _, value in sorted(numbered):
        add(value)
    return keys


def tts_provider():
    """provider = style `provider` (natural: auto) or STUDIO_TTS; auto -> Gemini when a key is set, else edge."""
    mode = (os.environ.get("STUDIO_TTS") or style_value("provider", "auto") or "auto").strip().lower()
    has_key = bool(gemini_keys())
    if mode == "edge":
        return "edge", ""
    if has_key:
        return "gemini", ""
    if mode == "gemini":
        return "edge", "GEMINI_API_KEY / GEMINI_API_KEYS belum ada; dialog memakai edge-tts"
    return "edge", ""


def voice_profile(ch, tone="biasa", provider=None):
    """character document + line tone -> an acting profile for the active TTS backend (voice, style/prosody, EQ).
    Order of precedence: actor preset -> active voice style -> character `voice` overrides -> GEMINI_VOICE_<ACTOR>."""
    ch = ch or {}
    role = ch.get("role", "") or ""
    name = ch.get("name", "") or ""
    outfit = ch.get("outfit") or {}
    build = outfit.get("build", "") or ""
    try:
        scale = float(ch.get("scale", 1.0) or 1.0)
    except (TypeError, ValueError):
        scale = 1.0
    female = role in FEMALE_ROLES or name.startswith(("Bu ", "Ibu ", "Mbak ", "Nenek "))
    if role in VOICE_ACTORS:
        key = role
    elif role == "anak" or build == "kid" or scale < 0.9:
        key = "anak"
    elif role in ("bapak", "pedagang", "tentara"):
        key = "bapak"
    elif female:
        key = "wanita"
    else:
        key = "pria"
    override = ch.get("voice") or {}
    if isinstance(override, dict):
        actor = override.get("actor")
        if isinstance(actor, str) and actor.strip() in VOICE_ACTORS:
            key = actor.strip()
    prof = dict(VOICE_ACTORS[key])
    gem = {**GEMINI_FALLBACK, **(prof.pop("gemini", None) or {})}
    sa = (active_style().get("actors") or {}).get(key) or {}
    if isinstance(sa, dict):
        for k in _GEMINI_KEYS:
            if k in sa and sa[k] is not None:
                gem[k] = sa[k]
    # a character document may override any part of its voice (e.g. "voice": {"pitch": -34, "rate": 56}) or pick a
    # Gemini persona: "voice": {"actor": "nenek", "gemini": {"voice": "id-id-podcaster-2", "style": "warm, chatty"}}
    prov = provider or tts_provider()[0]
    explicit_gemini_voice = False
    if isinstance(override, dict):
        for k in _EDGE_KEYS:
            if k in override:
                prof[k] = override[k]
        go = override.get("gemini")
        if isinstance(go, dict):
            for k in _GEMINI_KEYS:
                if k in go and go[k] is not None and go[k] != "":
                    gem[k] = go[k]
                    if k == "voice":
                        explicit_gemini_voice = True
        if override.get("provider") in ("gemini", "edge"):
            prov = override["provider"]
    if prov == "gemini" and not explicit_gemini_voice:
        envv = (os.environ.get(f"GEMINI_VOICE_{key.upper()}") or "").strip()
        if envv:
            gem["voice"] = envv
    prof["gemini"] = gem
    prof["provider"] = prov
    dr, dp = TONE_MOD.get(tone or "biasa", (0, 0))
    prof["rate"] = int(max(-20, min(100, int(prof["rate"]) + dr)))
    prof["pitch"] = int(max(-50, min(100, int(prof["pitch"]) + dp)))
    prof["key"] = key
    prof["tone"] = tone or "biasa"
    prof["style"] = active_style().get("id", "")
    return prof


def gemini_model():
    return (os.environ.get("GEMINI_TTS_MODEL") or style_value("gemini_model", "") or "gemini-3.8-flash-tts").strip()


def gemini_fallback_model():
    """optional second Gemini model for the lines the primary model's daily free-tier quota cannot cover
    (GEMINI_TTS_FALLBACK_MODEL, e.g. gemini-3.8-flash-tts when the pinned lite model is capped at 10 requests/day).
    It has its own quota and its own cache files; unset = the old behaviour (quota hit skips the remaining lines)."""
    return (os.environ.get("GEMINI_TTS_FALLBACK_MODEL") or "").strip()


def gemini_style(prof, tone="biasa"):
    """Gemini acting direction: the actor's short base style plus the line's tone (always English, per Gemini docs)."""
    base = str(prof["gemini"].get("style") or "").strip().strip(",")
    tones = {**TONE_STYLE, **(active_style().get("tone_style") or {})}
    t = tones.get(tone or "biasa", "")
    if base and t:
        return f"{base}, {t}"
    return base or t or "natural, conversational"


def voice_spec(ch, tone="biasa"):
    """compact form used in logs/cache keys: (edge voice, rate, pitch)."""
    prof = voice_profile(ch, tone)
    return prof["voice"], f"{prof['rate']:+d}%", f"{prof['pitch']:+d}Hz"


def performance_chunks(text, prof, tone):
    """split a line into acted phrases: each gets its own TTS pass, punctuation accent and a breath-sized gap."""
    raw = re.split(r"(?<=[!?])\s+|(?<=\.)\s+|(?<=…)\s*", str(text).strip())
    parts = [p.strip() for p in raw if p.strip() and re.search(r"\w", p)]
    if not parts:
        parts = [str(text).strip()]
    plan = []
    for i, part in enumerate(parts):
        rate, pitch, level = prof["rate"], prof["pitch"], 1.0
        if "?" in part:
            pitch += 8
        if part.endswith("!"):
            rate += 4
            pitch += 3
            level += 0.10
        elif part.endswith("..."):
            rate -= 7
            pitch -= 2
            level -= 0.10
        if i == 0 and len(parts) > 1:
            rate += 2
            level += 0.03
        if i == len(parts) - 1:
            if tone == "kesal":
                pitch -= 4
            elif tone == "jual":
                rate += 2
                pitch += 3
                level += 0.05
            elif tone == "kaget":
                pitch += 4
                level += 0.05
            elif tone == "takut":
                rate += 4
        gap = prof["gap"] if i < len(parts) - 1 else 0.0
        if i == len(parts) - 2 and tone in ("jual", "kesal", "kaget"):
            gap += 0.06                      # beat before the punchline
        plan.append({"text": part, "rate": max(-20, min(100, rate)), "pitch": max(-50, min(100, pitch)),
                     "gap": gap, "level": max(0.82, min(1.18, level))})
    return plan


def ffmpeg_exe():
    exe = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
    if exe:
        return exe
    base = os.path.join(ROOT, "node_modules", "@remotion")
    if os.path.isdir(base):
        for d in sorted(os.listdir(base)):
            if d.startswith("compositor-"):
                p = os.path.join(base, d, "ffmpeg.exe" if os.name == "nt" else "ffmpeg")
                if os.path.exists(p):
                    return p
    return None


def voice_cache_path(voice, rate, pitch, text):
    key = hashlib.sha1(f"{voice}|{rate}|{pitch}|{text}".encode("utf-8")).hexdigest()[:20]
    return os.path.join(VOICE_DIR, f"{key}.mp3")


def gemini_cache_path(model, voice, style, text):
    key = hashlib.sha1(f"gemini|{model}|{voice}|{style}|{text}".encode("utf-8")).hexdigest()[:20]
    return os.path.join(VOICE_DIR, f"g-{key}.wav")


class GeminiQuota(RuntimeError):
    """the daily Gemini TTS quota is spent: every further request today would fail the same way"""


def _retry_seconds(msg):
    """seconds from a Gemini error's 'Please retry in 4h54m44s' text (None when absent)."""
    m = re.search(r"Please retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?", msg or "")
    if not m or not any(m.groups()):
        return None
    h, mi, s = m.groups()
    return int(h or 0) * 3600 + int(mi or 0) * 60 + float(s or 0)


_GEMINI_VOICE_DENIED = set()   # (key, voice): this key's project cannot use that custom voice (HTTP 404)
_GEMINI_VOICE_KEY = {}         # voice -> key that last synthesized it (tried first for its next line)
_gemini_last = {}              # key -> time of its last Gemini request (per-key 3 RPM pacing)


def gemini_tts(text, voice, style, model, timeout=180.0):
    """Synthesize one line with Gemini TTS (REST generateContent, unary -> WAV 24 kHz mono) and return the WAV bytes.
    Calls are paced to the free tier's 3 RPM per key. A daily quota, a rejected key or a voice the key's project
    cannot access is remembered per (key, model) / (key, voice) and the next key is tried; keys that last served a
    voice go first for that voice. All keys spent -> GeminiQuota; no key can use the voice -> RuntimeError."""
    all_keys = gemini_keys()
    if not all_keys:
        raise RuntimeError("GEMINI_API_KEY belum diatur")
    try:
        gap = float(os.environ.get("GEMINI_TTS_MIN_GAP") or 21.0)
    except ValueError:
        gap = 21.0
    try:
        timeout = float(os.environ.get("GEMINI_TTS_TIMEOUT") or timeout)
    except ValueError:
        pass
    attempts = 4
    part = {"text": text}
    if style:
        part["speech_metadata"] = {"style": style}
    body = {"contents": [{"role": "user", "parts": [part]}],
            "generationConfig": {"responseModalities": ["AUDIO"],
                                 "speechConfig": {"voiceConfig": {"voice": voice}}}}
    data = json.dumps(body).encode("utf-8")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    usable = [k for k in all_keys if (k, model) not in _GEMINI_SPENT and (k, voice) not in _GEMINI_VOICE_DENIED]
    if not usable:
        if all((k, model) in _GEMINI_SPENT for k in all_keys):
            raise GeminiQuota(next((_GEMINI_SPENT[(k, model)] for k in all_keys if (k, model) in _GEMINI_SPENT),
                                   "kuota Gemini TTS habis"))
        raise RuntimeError(f"tidak ada kunci Gemini yang punya akses ke suara {voice}")
    pref = _GEMINI_VOICE_KEY.get(voice)
    if pref in usable:
        usable = [pref] + [k for k in usable if k != pref]
    last_err = "gagal menghubungi Gemini TTS"
    quota_hit = False
    for key in usable:
        ki = all_keys.index(key) + 1
        for attempt in range(attempts):
            wait = gap - (time.time() - _gemini_last.get(key, 0.0))
            if wait > 0:
                time.sleep(wait)
            _gemini_last[key] = time.time()
            req = urllib.request.Request(url, data=data, headers={"x-goog-api-key": key, "Content-Type": "application/json"})
            try:
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    reply = json.loads(r.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                raw = e.read().decode("utf-8", "ignore")
                msg, delay = "", None
                try:
                    msg = str((json.loads(raw).get("error") or {}).get("message") or "")
                    m = re.search(r'"retryDelay":\s*"([0-9.]+)s"', raw)
                    delay = float(m.group(1)) if m else None
                except Exception:
                    msg = raw[:200]
                if delay is None and msg:
                    delay = _retry_seconds(msg)
                if msg:
                    detail = next((l.strip() for l in msg.splitlines() if l.strip().startswith("* ")), msg.splitlines()[0])
                else:
                    detail = raw[:150]
                retry = re.search(r"Please retry in [^.\s]+", msg)
                last_err = f"HTTP {e.code}: {detail[:150]}" + (f" ({retry.group(0)})" if retry else "")
                if e.code == 429:
                    wait_s = delay if delay is not None else 30.0
                    if wait_s > 90 or attempt == attempts - 1:
                        _GEMINI_SPENT[(key, model)] = last_err
                        quota_hit = True
                        left = sum(1 for k in all_keys if (k, model) not in _GEMINI_SPENT)
                        if left:
                            print(f"  tts    kunci Gemini #{ki} habis untuk {model}; coba kunci berikutnya")
                        break
                    time.sleep(wait_s + 2.0)
                    continue
                if e.code == 404 and "voice" in msg.lower():
                    _GEMINI_VOICE_DENIED.add((key, voice))
                    print(f"  tts    kunci Gemini #{ki} tidak punya akses ke suara {voice}; coba kunci berikutnya")
                    break
                if e.code in (401, 403) or (e.code == 400 and "api key" in msg.lower()):
                    _GEMINI_SPENT[(key, model)] = last_err
                    left = sum(1 for k in all_keys if (k, model) not in _GEMINI_SPENT)
                    if left:
                        print(f"  tts    kunci Gemini #{ki} ditolak; coba kunci berikutnya")
                    break
                if e.code >= 500 and attempt < attempts - 1:
                    time.sleep(4.0 * (attempt + 1))
                    continue
                raise RuntimeError(last_err)
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                last_err = f"{e.__class__.__name__}: {str(e)[:140]}"
                if attempt < attempts - 1:
                    time.sleep(3.0 * (attempt + 1))
                    continue
                break
            try:
                parts = reply["candidates"][0]["content"]["parts"]
                out = base64.b64decode(next(p["inlineData"]["data"] for p in parts if p.get("inlineData")))
            except Exception:
                why = (reply.get("promptFeedback") or {}).get("blockReason") or "balasan tanpa audio"
                raise RuntimeError(f"Gemini TTS tidak mengembalikan audio ({why})")
            if out[:4] != b"RIFF":
                raise RuntimeError("Gemini TTS mengembalikan audio yang bukan WAV")
            _GEMINI_VOICE_KEY[voice] = key
            return out
    if quota_hit or all((k, model) in _GEMINI_SPENT for k in all_keys):
        raise GeminiQuota(last_err)
    raise RuntimeError(last_err)


async def _synth_all(jobs):
    import edge_tts
    sem = asyncio.Semaphore(3)

    async def one(job):
        async with sem:
            await edge_tts.Communicate(job["text"], job["voice"], rate=job["rate"], pitch=job["pitch"]).save(job["tmp"])

    await asyncio.gather(*(one(j) for j in jobs))


def decode_voice(mp3_path, ffmpeg, tempo=1.0):
    """mp3/wav -> mono 48 kHz float, leading/trailing TTS silence trimmed; tempo > 1 speeds the line up with ffmpeg
    atempo (WSOLA: pitch and timbre stay, only the pacing tightens), so the raw cached take never has to change"""
    cmd = [ffmpeg, "-v", "error", "-i", mp3_path]
    try:
        tempo = float(tempo or 1.0)
    except (TypeError, ValueError):
        tempo = 1.0
    if abs(tempo - 1.0) >= 0.01:
        cmd += ["-af", f"atempo={max(0.5, min(2.0, tempo)):.3f}"]
    cmd += ["-ac", "1", "-ar", str(SR), "-f", "f32le", "-"]
    raw = subprocess.check_output(cmd)
    x = np.frombuffer(raw, "<f4").astype(np.float64)
    w = 240                                                     # 5 ms energy frames
    m = len(x) // w
    if m < 2:
        return None
    e = np.sqrt((x[: m * w].reshape(m, w) ** 2).mean(1))
    pk = float(e.max())
    if pk <= 0:
        return None
    act = np.flatnonzero(e > max(0.002, pk * 0.03))
    if not len(act):
        return None
    i0 = max(0, int(act[0]) * w - ns(0.012))
    i1 = min(len(x), (int(act[-1]) + 1) * w + ns(0.07))
    return fades(x[i0:i1], 0.008, 0.05)


def gemini_max_pause():
    """longest silence kept inside a Gemini line (seconds); longer dramatic pauses are tightened, 0 disables.
    GEMINI_TTS_MAX_PAUSE overrides the active style's `max_pause`."""
    raw = os.environ.get("GEMINI_TTS_MAX_PAUSE")
    if raw is None or raw == "":
        raw = style_value("max_pause", 0.30)
    try:
        return max(0.0, float(raw))
    except (TypeError, ValueError):
        return 0.30


def tighten_pauses(x, max_pause=0.30, sr=SR):
    """shorten silences longer than max_pause inside a synthesized line: keeps the acting, removes dead air.
    Cuts only run through quiet 10 ms frames and get 6 ms edge fades, so there are no clicks."""
    if not max_pause or max_pause <= 0 or len(x) < sr * 0.4:
        return x
    w = sr // 100                                           # 10 ms frames
    m = len(x) // w
    e = np.sqrt((x[: m * w].reshape(m, w) ** 2).mean(1))
    pk = float(e.max())
    if pk <= 0:
        return x
    quiet = e < max(0.003, pk * 0.04)
    keep = np.ones(m, bool)
    max_frames = int(round(max_pause * 100))
    i = 0
    while i < m:
        if not quiet[i]:
            i += 1
            continue
        j = i
        while j < m and quiet[j]:
            j += 1
        if i > 0 and j < m and j - i > max_frames:
            keep[i + max_frames:j] = False
        i = j
    if keep.all():
        return x
    segs, start = [], None
    for k in range(m + 1):
        on = k < m and keep[k]
        if on and start is None:
            start = k
        elif not on and start is not None:
            segs.append((start * w, k * w))
            start = None
    if len(x) > m * w:
        segs.append((m * w, len(x)))
    f = ns(0.006)
    parts = []
    for a, b in segs:
        s = x[a:b].copy()
        n = min(f, len(s) // 4)
        if n > 0:
            ramp = np.linspace(0.0, 1.0, n)
            if parts:
                s[:n] *= ramp
            s[-n:] *= ramp[::-1]
        parts.append(s)
    return np.concatenate(parts)


def load_cast(script):
    out = {}
    for c in script.get("cast", []):
        p = os.path.join(CHAR_DIR, f"{c.get('characterId', '')}.json")
        if os.path.exists(p):
            try:
                with open(p, encoding="utf-8") as f:
                    out[c["characterId"]] = json.load(f)
            except Exception:
                pass
    return out


def pitch_shift(x, semitones):
    """resample-based shift: moves pitch and formants together (body size), so a pitched-up man becomes a boy."""
    if abs(semitones) < 0.05:
        return x
    n = max(1, int(round(len(x) / (2.0 ** (semitones / 12.0)))))
    return resample(x, n)


def peak_eq(x, f, gain_db, q=0.9):
    if abs(gain_db) < 0.05:
        return x
    b, a = biquad("peak", f, q, gain_db)
    return lfilter(b, a, x)


def shape_voice(x, prof):
    """per-line voice chain: timbre shift (edge actor chain only), high-pass, chest/head shelves, presence, fades.
    Gemini voices are already the character: no pitch/formant shift and no saturation, just the light EQ."""
    if prof.get("provider") == "gemini":
        eq = prof["gemini"]
        x = hp(x, eq["hp"], 2)
        x = shelf(x, eq["lowf"], eq["low"], "low")
        x = peak_eq(x, eq["presf"], eq["pres"])
        x = shelf(x, eq["airf"], eq["air"], "high")
        x = x / max(1e-9, np.abs(x).max()) * 0.95
        return fades(x, 0.008, 0.05)
    x = pitch_shift(x, prof["shift"])
    x = hp(x, prof["hp"], 2)
    x = shelf(x, prof["lowf"], prof["low"], "low")
    x = peak_eq(x, prof["presf"], prof["pres"])
    x = shelf(x, prof["airf"], prof["air"], "high")
    drive = float(prof.get("drive", 0.0) or 0.0)
    if drive > 0:
        x = np.tanh(x * (1.0 + drive)) / np.tanh(1.0 + drive)
    x = x / max(1e-9, np.abs(x).max()) * 0.95
    return fades(x, 0.008, 0.05)


def prepare_dialog(script, no_voice=False, cast_override=None):
    """Synthesize the script's `dialog` lines (cached per line for Gemini, per acted phrase for edge) -> shaped buffers.
    `cast_override` (id -> character document) lets the dashboard preview an unsaved character draft."""
    lines = [(i, l) for i, l in enumerate(script.get("dialog") or []) if str(l.get("text", "")).strip()]
    provider, note = tts_provider()
    res = {"lines": [], "warn": note, "skipped": no_voice or not lines, "provider": provider}
    if res["skipped"]:
        return res
    if provider == "edge":
        try:
            import edge_tts  # noqa: F401
        except Exception as e:
            res["warn"] = f"edge-tts belum terpasang ({e.__class__.__name__}); dialog dilewati (pip install edge-tts)"
            return res
    ffmpeg = ffmpeg_exe()
    if not ffmpeg:
        res["warn"] = "ffmpeg tidak ditemukan; dialog dilewati"
        return res
    cast = cast_override if cast_override is not None else load_cast(script)
    idx = {c["characterId"]: i for i, c in enumerate(script.get("cast", []))}
    os.makedirs(VOICE_DIR, exist_ok=True)
    edge_jobs, gem_jobs, metas = [], [], []
    for order, (src, l) in enumerate(sorted(lines, key=lambda p: float(p[1].get("at", 0.0)))):
        cid = str(l.get("characterId", ""))
        text = str(l["text"]).strip()
        tone = l.get("tone", "biasa")
        try:
            tempo = max(0.6, min(1.6, float(l.get("tempo") or 1.0)))
        except (TypeError, ValueError):
            tempo = 1.0
        prof = voice_profile(cast.get(cid), tone, provider)
        pi = idx.get(cid, order) % len(PAN_BY_INDEX)
        if prof["provider"] == "gemini":
            gem = prof["gemini"]
            model = gem.get("model") or gemini_model()
            style = gemini_style(prof, tone)
            path = gemini_cache_path(model, gem["voice"], style, text)
            ck = {"text": text, "path": path, "gap": 0.0, "level": 1.0}
            if not os.path.exists(path):
                fb = gemini_fallback_model()
                fpath = gemini_cache_path(fb, gem["voice"], style, text) if fb else ""
                if fpath and os.path.exists(fpath):
                    ck["path"] = fpath   # already synthesized by the fallback model: reuse its cache file
                else:
                    gem_jobs.append({"text": text, "voice": gem["voice"], "style": style, "model": model,
                                     "path": path, "ck": ck})
            metas.append({"order": order, "src": src, "characterId": cid, "at": float(l.get("at", 0.0)), "text": text,
                          "tone": tone, "voice": gem["voice"], "rate": "", "pitch": "", "model": model,
                          "style": style, "tempo": tempo, "profile": prof, "pi": pi, "chunks": [ck]})
            continue
        chunks = []
        for c in performance_chunks(text, prof, tone):
            rate, pitch = f"{c['rate']:+d}%", f"{c['pitch']:+d}Hz"
            path = voice_cache_path(prof["voice"], rate, pitch, c["text"])
            cm = {**c, "rate": rate, "pitch": pitch, "path": path}
            chunks.append(cm)
            if not os.path.exists(path):
                edge_jobs.append({"text": c["text"], "voice": prof["voice"], "rate": rate, "pitch": pitch,
                                  "path": path, "tmp": path + ".part.mp3"})
        metas.append({"order": order, "src": src, "characterId": cid, "at": float(l.get("at", 0.0)), "text": text,
                      "tone": tone, "voice": prof["voice"], "rate": f"{prof['rate']:+d}%",
                      "pitch": f"{prof['pitch']:+d}Hz", "model": "", "style": "", "tempo": tempo, "profile": prof,
                      "chunks": chunks, "pi": pi})
    gem_err = ""
    quota_hit = False
    for j in gem_jobs:
        try:
            wav = gemini_tts(j["text"], j["voice"], j["style"], j["model"])
            with open(j["path"] + ".part", "wb") as f:
                f.write(wav)
            os.replace(j["path"] + ".part", j["path"])
            print(f"  tts    {j['voice']:<22s} {j['style'][:46]:<46s} {j['text']}")
        except GeminiQuota as e:
            gem_err = f"kuota Gemini TTS habis ({e})"
            quota_hit = True
            break
        except Exception as e:
            gem_err = f"Gemini TTS gagal ({e})"
            print(f"  ! gemini tts gagal ({j['text'][:28]}...): {e}")
    fb = gemini_fallback_model()
    if quota_hit and fb:
        # the primary model's daily quota is spent: the remaining uncached lines move to the fallback model
        # (its own quota and its own cache files; lines already cached under it are reused as they are)
        fb_err, n_fb = "", 0
        for j in gem_jobs:
            if os.path.exists(j["path"]):
                continue
            fpath = gemini_cache_path(fb, j["voice"], j["style"], j["text"])
            if not os.path.exists(fpath):
                try:
                    wav = gemini_tts(j["text"], j["voice"], j["style"], fb)
                    with open(fpath + ".part", "wb") as f:
                        f.write(wav)
                    os.replace(fpath + ".part", fpath)
                    print(f"  tts    {j['voice']:<22s} {j['style'][:46]:<46s} {j['text']}  [{fb}]")
                except GeminiQuota as e:
                    fb_err = f"kuota Gemini TTS habis ({e})"
                    break
                except Exception as e:
                    fb_err = f"Gemini TTS gagal ({e})"
                    print(f"  ! gemini tts gagal ({j['text'][:28]}...): {e}")
            j["path"] = fpath
            if "ck" in j:
                j["ck"]["path"] = fpath   # the decoder reads the chunk path: point it at the fallback cache file
            n_fb += 1
        if n_fb:
            print(f"  tts    {n_fb} baris memakai model cadangan {fb}")
        if fb_err:
            gem_err = f"{gem_err}; cadangan {fb}: {fb_err}"
    left = sum(1 for j in gem_jobs if not os.path.exists(j["path"]))
    edge_fallback = []
    if left:
        # last resort when both Gemini models are out of quota: the same actor's edge-tts chain voices the remaining
        # lines, so the film still has every line. These takes are logged as `edge`; a later run with Gemini quota
        # available re-synthesizes them from the Gemini cache and the natural style is restored.
        for m in metas:
            if m["profile"].get("provider") != "gemini":
                continue
            if all(os.path.exists(c["path"]) for c in m["chunks"]):
                continue
            prof = m["profile"]
            chunks = []
            for c in performance_chunks(m["text"], prof, m["tone"]):
                rate, pitch = f"{c['rate']:+d}%", f"{c['pitch']:+d}Hz"
                path = voice_cache_path(prof["voice"], rate, pitch, c["text"])
                chunks.append({**c, "rate": rate, "pitch": pitch, "path": path})
                if not os.path.exists(path):
                    edge_jobs.append({"text": c["text"], "voice": prof["voice"], "rate": rate, "pitch": pitch,
                                      "path": path, "tmp": path + ".part.mp3"})
            m["chunks"] = chunks
            m["profile"] = {**prof, "provider": "edge"}
            m["voice"] = prof["voice"]
            m["rate"] = f"{prof['rate']:+d}%"
            m["pitch"] = f"{prof['pitch']:+d}Hz"
            m["model"] = ""
            m["style"] = ""
            edge_fallback.append(m)
        if edge_fallback:
            # the take is now a mix: keep the log honest about which engines actually voiced it
            kept = sum(1 for m in metas if m["profile"].get("provider") == "gemini")
            res["provider"] = "gemini+edge" if kept else "edge"
            print(f"  tts    {len(edge_fallback)} baris fallback ke edge-tts (rantai aktor yang sama)")
            res["warn"] = f"{gem_err}; {len(edge_fallback)} baris memakai fallback edge-tts"
        else:
            res["warn"] = f"{gem_err}; {left} baris belum ter-cache dilewati"
    if edge_jobs:
        try:
            asyncio.run(_synth_all(edge_jobs))
            for j in edge_jobs:
                if os.path.exists(j["tmp"]):
                    os.replace(j["tmp"], j["path"])
        except Exception as e:
            res["warn"] = f"voice online gagal ({e.__class__.__name__}); baris yang belum ter-cache dilewati"
            for j in edge_jobs:
                try:
                    if os.path.exists(j["tmp"]):
                        os.remove(j["tmp"])
                except OSError:
                    pass
    for m in metas:
        xs, missing = [], False
        for cm in m["chunks"]:
            if not os.path.exists(cm["path"]):
                missing = True
                break
            try:
                x = decode_voice(cm["path"], ffmpeg, m.get("tempo", 1.0))
            except Exception as e:
                print(f"  voice decode gagal ({cm['text'][:24]}...): {e}")
                missing = True
                break
            if x is None or len(x) < ns(0.06):
                missing = True
                break
            xs.append(x * float(cm.get("level", 1.0)))
            if cm["gap"] > 0:
                xs.append(np.zeros(ns(cm["gap"])))
        if missing or not xs:
            continue
        x = np.concatenate(xs)
        if m["profile"].get("provider") == "gemini":
            x = tighten_pauses(x, gemini_max_pause())
        x = shape_voice(x, m["profile"])
        if len(x) < ns(0.08):
            continue
        m["x"] = x
        m["dur"] = len(x) / SR
        res["lines"].append(m)
    return res


def duck_gain(N, spans, depth_db=DLG_DUCK_DB, pre=0.03, post=0.0, att=0.04, rel=0.11):
    """broadcast-style sidechain duck: music dips under each spoken span, releases gently after it"""
    if not spans:
        return np.ones(N)
    mask = np.zeros(N)
    for a, b in spans:
        i0, i1 = max(0, ns(a - pre)), min(N, ns(b + post))
        if i1 > i0:
            mask[i0:i1] = 1.0
    ka = float(np.exp(-1.0 / (att * SR)))
    kr = float(np.exp(-1.0 / (rel * SR)))
    e = lfilter([1 - ka], [1, -ka], mask)
    e = lfilter([1 - kr], [1, -kr], e)
    return 1.0 - (1.0 - dbg(depth_db)) * np.clip(e, 0.0, 1.0)


# ---------------------------------------------------------------- shot count (mirrors templates/studio/spec.ts)
def shot_count(script, sec):
    """one shot per storyboard scene; otherwise 3 shots for a short film, min(8, round(sec / 7.5)) for a longer one"""
    scenes = script.get("scenes") if isinstance(script, dict) else None
    if isinstance(scenes, list) and scenes:
        return len(scenes)
    if sec <= 18.0:
        return 3
    return min(8, int(sec / 7.5 + 0.5))


PANIC_ACTS = ("bangun", "panik", "mandi", "berpakaian", "finish", "tertunduk")
RUN_ACTS = ("berlari", "finish")


def shot_ends(script, sec, n):
    """the end time of each shot/scene, in the order the film renders them: the locked `shots` frame list when it
    matches, else the storyboard scenes' own seconds, else the legacy equal split (remainder on the last shots)"""
    frames = None
    shots = script.get("shots")
    scenes = script.get("scenes") or []
    if isinstance(shots, list) and len(shots) == n and all(isinstance(f, (int, float)) and f > 0 for f in shots):
        frames = [float(f) for f in shots]
    elif scenes and len(scenes) == n:
        total_f = max(n, int(round(sec * 30)))
        fr = [max(1.0, round(float(s.get("seconds", 1.0)) * 30)) for s in scenes]
        if sum(fr[:-1]) < total_f:
            fr[-1] = max(1.0, total_f - sum(fr[:-1]))
        frames = fr
    if frames is None:
        total_f = max(n, int(round(sec * 30)))
        base = total_f // n
        rem = total_f - base * n
        frames = [float(base + (1 if i >= n - rem else 0)) for i in range(n)]
    ends, t = [], 0.0
    for f in frames:
        t += f / 30.0
        ends.append(t)
    if abs(ends[-1] - sec) > 0.02:
        ends = [e * sec / max(1e-9, ends[-1]) for e in ends]
    return ends


def spans_of(ends):
    spans, t0 = [], 0.0
    for e in ends:
        spans.append((t0, e))
        t0 = e
    return spans


def scene_cues(script, sec, n, ends):
    """the beats of a storyboard film, read straight off its scenes: the wake jolt, where the sprint starts, where it
    stops (the first later scene in another set - the closed gate), the splash fx, and the uniform beat. None when the
    script has no scenes, so the old single-set films keep their action-derived cues."""
    scenes = script.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        return None
    spans = spans_of(ends)[: len(scenes)]
    cues = {"wake": None, "run0": None, "end_run": None, "splash": None, "strap": None,
            "gate": None, "gate_scene": None, "run_loc": None}
    for si, sc in enumerate(scenes[: len(spans)]):
        a0, _ = spans[si]
        loc = sc.get("locationId")
        for c in sc.get("cast") or []:
            act = c.get("action")
            if act in ("bangun", "panik") and cues["wake"] is None:
                cues["wake"] = a0
            if act == "berlari" and cues["run0"] is None:
                cues["run0"] = a0 + 0.12
                cues["run_loc"] = loc
            if act == "berpakaian" and cues["strap"] is None:
                cues["strap"] = a0 + 0.15
        for ev in sc.get("fx") or []:
            if ev.get("kind") == "ciprat" and cues["splash"] is None:
                cues["splash"] = a0 + float(ev.get("at") or 0.0)
    if cues["run0"] is not None:
        for si, sc in enumerate(scenes[: len(spans)]):
            a0, _ = spans[si]
            if a0 > cues["run0"] + 0.2 and sc.get("locationId") != cues["run_loc"]:
                cues["end_run"] = a0
                cues["gate"] = a0
                cues["gate_scene"] = si
                break
        if cues["end_run"] is None:
            cues["end_run"] = min(sec - 0.9, cues["run0"] + 6.0)
    if cues["strap"] is not None and cues["run0"] is not None and cues["strap"] < cues["run0"]:
        cues["strap"] = None   # a uniform put on before the sprint is not where the sprint stops
    return cues


PHONE_ACTS = ("sinyal", "pesan")


def quest_cues(script, sec, ends):
    """the beats of a signal-quest storyboard (a film whose cast plays `sinyal`/`pesan`): where the sprint starts
    (a `berlari`/`finish` scene, or a `sinyal` scene that glides to a `to`), the first later scene in another set
    where the run ends (the bars are found), the bucket splash along the way, and the `panik` beat that jolts the
    opening. Used only for quest films; the BIMA cues above are untouched."""
    scenes = script.get("scenes")
    cues = {"run0": None, "run_loc": None, "end_run": None, "splash": None, "jolt": None}
    if not isinstance(scenes, list) or not scenes:
        return cues
    spans = spans_of(ends)[: len(scenes)]
    for si, sc in enumerate(scenes[: len(spans)]):
        a0, _ = spans[si]
        loc = sc.get("locationId")
        for c in sc.get("cast") or []:
            act = c.get("action")
            if cues["run0"] is None and (act in ("berlari", "finish") or (act in PHONE_ACTS and c.get("to"))):
                cues["run0"] = a0 + 0.12
                cues["run_loc"] = loc
            if act == "panik" and cues["jolt"] is None and cues["run0"] is None:
                cues["jolt"] = a0
        for ev in sc.get("fx") or []:
            if ev.get("kind") == "ciprat" and cues["splash"] is None:
                cues["splash"] = a0 + float(ev.get("at") or 0.0)
    if cues["run0"] is not None:
        for si, sc in enumerate(scenes[: len(spans)]):
            a0, _ = spans[si]
            if a0 > cues["run0"] + 0.2 and sc.get("locationId") != cues["run_loc"]:
                cues["end_run"] = a0
                break
        if cues["end_run"] is None:
            cues["end_run"] = min(sec - 0.9, cues["run0"] + 8.0)
    return cues


def is_quest(script):
    """a signal-quest film: its cast carries the phone around the sets (the `sinyal`/`pesan` actions in the scenes or
    in the top-level cast). Scored by quest_score; every other film, BIMA included, keeps its old path."""
    if not isinstance(script, dict):
        return False
    for c in script.get("cast") or []:
        if isinstance(c, dict) and (c.get("action") in PHONE_ACTS or any(a in PHONE_ACTS for a in (c.get("actions") or []))):
            return True
    for sc in script.get("scenes") or []:
        if not isinstance(sc, dict):
            continue
        for c in sc.get("cast") or []:
            if isinstance(c, dict) and c.get("action") in PHONE_ACTS:
                return True
    return False


def panic_moments(script, sec, n, ends=None):
    """the beats of a panic film, found from the actions the cast plays in each shot (with the timeline's real shot
    boundaries when given, so uneven shots still land on the right beat):
    a beat where somebody jolts awake, one where somebody bolts (the sprint), one where somebody
    straps the uniform on. Returns (bangun, lari, pakai) times or None each."""
    if not ends:
        ends = [(i + 1) * (sec / n) for i in range(n)]
    spans, t0 = [], 0.0
    for e in ends:
        spans.append((t0, e))
        t0 = e
    cast = script.get("cast", [])
    hits = {"bangun": None, "lari": None, "pakai": None}
    for c in cast:
        for si, (a0, a1) in enumerate(spans):
            a = acts_of(c, si)
            if a not in PANIC_ACTS:
                continue
            # a one-shot jolt plays out inside the first half of its shot; a sustained one is felt over the whole shot
            short = a in ("bangun", "finish", "tertunduk")
            mid = a0 + (a1 - a0) * (0.25 if short else 0.0)
            if a in ("bangun", "panik") and hits["bangun"] is None:
                hits["bangun"] = mid
            if a in RUN_ACTS and hits["lari"] is None and si > 0:
                hits["lari"] = mid + 0.12
            if a == "berpakaian" and hits["pakai"] is None:
                hits["pakai"] = mid + 0.1
    # a sprint that crosses several shots starts on the first shot where somebody runs
    run = [si for c in cast for si in range(len(spans)) if acts_of(c, si) in RUN_ACTS]
    if run:
        first = min(run)
        if first > 0 and (hits["lari"] is None or hits["lari"] > spans[first][0] + 0.14):
            hits["lari"] = spans[first][0] + 0.12
    out = {}
    for k, t in hits.items():
        ok = t is not None and 0.4 < t < sec - 0.9
        out[k] = float(t) if ok else None
    out["run_len"] = max(0.0, float(sec - (out["lari"] or sec)))
    out["lari_ok"] = out["lari"] is not None
    out["mode"] = "panic" if ((script.get("path") or {}).get("mode") == "panic" or out["lari_ok"] or out["bangun"] is not None) else "band"
    return out


# ---------------------------------------------------------------- score
def score(script, no_voice=False):
    sid = script.get("id", "studio")
    sec = float(script["seconds"])
    if not (9.0 <= sec <= 90.0):
        print(f"  ! durasi {sec:g} s di luar 9-90 s: memakai 15 s")
        sec = 15.0
    N = ns(sec)
    n = shot_count(script, sec)
    shot = sec / n
    ends = shot_ends(script, sec, n)
    pm = panic_moments(script, sec, n, ends)
    cues = scene_cues(script, sec, n, ends)
    quest = is_quest(script)
    q_cues = quest_cues(script, sec, ends) if quest else None
    panic = pm["mode"] == "panic" and not quest
    R = rng(20260 + int(sec))
    cast = script.get("cast", [])
    acts = [[acts_of(c, si) for c in cast] for si in range(n)]
    dlg = prepare_dialog(script, no_voice=no_voice)
    if dlg["warn"]:
        print(f"  ! {dlg['warn']}")
    if not dlg["skipped"]:
        print(f"  voice style: {style_value('id', '-')} ({dlg['provider']}, model {gemini_model()})")

    knock = None
    for s in script.get("set") or []:
        if s.get("kind") == "lapak-ayam" and s.get("knockAt") is not None:
            knock = float(s["knockAt"])
    has_knock = knock is not None and 0.5 < knock < sec - 1.0 and not panic
    twist = script.get("twist")
    twistAt = float(twist["at"]) if twist and twist.get("at") is not None else None
    if twistAt is not None and not (0.6 < twistAt < sec - 0.4):
        twistAt = None
    reach0 = max(shot * 0.55, knock - 1.9) if has_knock else None
    scold0 = knock + 0.5 if has_knock else None
    buttonAt = pm["pakai"] if panic and pm["pakai"] is not None and pm["pakai"] < sec - 0.9 else sec - 0.72
    freezeAt = script.get("freezeAt")
    if isinstance(freezeAt, (int, float)) and 0.6 < float(freezeAt) < sec - 0.05:
        buttonAt = float(freezeAt)   # the frame freezes here, so the last chord lands exactly on it
    # the panic film's second section starts on the turn (the twist) or, if there is none, at the end of the sprint
    settle0 = twistAt if twistAt is not None else (pm["lari"] or 0.0) + 2.5 * shot + 0.5
    art0 = min(sec - 1.2, settle0 + 0.4)
    artEnd = buttonAt if twistAt is None else min(sec - 0.9, twistAt)
    if cues and cues.get("gate") is not None:
        # a storyboard film's second section is the closed gate: the sad trombone at the gate cut, the comic bed
        # under the guard's scolding, right up to the twist
        art0 = cues["gate"]
        artEnd = min(sec - 0.9, twistAt) if twistAt is not None and twistAt > art0 else buttonAt
    if panic and (art0 is None or artEnd - art0 < 0.6 or art0 >= sec - 1.2):
        art0, artEnd = None, None
    walkers = sum(1 for a in acts[0] if a in ("berjalan", "berlari"))

    TR = {k: np.zeros((2, N)) for k in ("tuba", "pah", "lead", "wah", "perc", "fx", "amb", "foley")}
    SEND = {"tuba": 0.10, "pah": 0.14, "lead": 0.22, "wah": 0.16, "perc": 0.14, "fx": 0.12, "amb": 0.0, "foley": 0.06}
    LEVEL = {"tuba": -21.5, "pah": -23.5, "lead": -18.5, "wah": -17.5, "perc": -24.0, "fx": -18.0, "amb": -32.0, "foley": -23.5}

    def add(name, x, t, p=0.0, g=1.0):
        place(TR[name], pan(x, p) if np.ndim(x) == 1 else x, t, g)

    CH = {
        "C": (36, [60, 64, 67]),
        "F": (41, [60, 65, 69]),
        "G": (43, [62, 67, 71]),
        "Am": (45, [60, 64, 69]),
    }

    # ---- the bouncy oom-pah groove (120 bpm, beat = 0.5 s, bar = 2 s) ----
    def pah(chord, tb, vel, spread=0.18):
        for j, m in enumerate(chord):
            add("pah", I.pluck(F(m), 0.55 * vel, R, dur=0.42, bright=0.62), tb + 0.006 * j, spread + 0.08 * j, 1.0)

    def groove(t0, t1, chords, vel=1.0, offbeat=True):
        b = 0.5
        k = 0
        while t0 + k * b < t1 - 0.03:
            tb = t0 + k * b
            bar, pos = k // 4, k % 4
            bass, chord = CH[chords[(bar // 1) % len(chords)]]
            if pos in (0, 2):
                m = bass + 12 if pos == 0 else bass + 19       # an octave up: clear of the voice's own floor
                u = min(1.0, max(0.0, (tb - t0) / max(0.5, t1 - t0)))
                add("tuba", I.brass(F(m), 0.30, (0.74 + 0.1 * u) * vel, R, kind="tuba", scoop=-28.0), tb, -0.05, 1.0)
                add("perc", I.brush(0.22 * vel, R, dur=0.1), tb + 0.25 if offbeat and tb + 0.25 < t1 - 0.03 else tb, 0.12, 1.0)
            else:
                pah(chord, tb, vel)
                add("perc", I.snare(0.34 * vel, R, dur=0.2, snappy=0.8), tb, 0.0, 1.0)
                if offbeat and tb + 0.25 < t1 - 0.03:
                    pah(chord, tb + 0.25, 0.55 * vel, spread=0.1)
            k += 1

    CHEER = [(0.00, 0.20, 72), (0.25, 0.20, 76), (0.50, 0.20, 79), (0.75, 0.20, 76),
             (1.00, 0.42, 81), (1.50, 0.20, 79), (1.75, 0.20, 76),
             (2.00, 0.20, 72), (2.25, 0.20, 76), (2.50, 0.20, 79), (2.75, 0.20, 76),
             (3.00, 0.42, 81), (3.50, 0.20, 79), (3.75, 0.20, 77),
             (4.00, 0.20, 76), (4.25, 0.20, 79), (4.50, 0.42, 84),
             (5.00, 0.20, 79), (5.25, 0.20, 76), (5.50, 0.20, 72), (5.75, 0.20, 76),
             (6.00, 0.42, 74), (6.50, 0.20, 76), (6.75, 0.20, 79),
             (7.00, 0.20, 76), (7.25, 0.20, 72), (7.50, 0.42, 79), (8.00, 0.42, 72)]

    def cheer(t0, t1, lead=1.0):
        if t1 - t0 < 0.4:
            return
        groove(t0, t1, ["C", "F", "C", "G"], 1.0)
        for dt, dur, m in CHEER:
            if dt >= t1 - t0 - 0.08:
                break
            add("lead", I.vibes(F(m), 0.72 * lead, R, dur=min(1.2, dur + 0.55), damp=dur + 0.12), t0 + dt, 0.05, 1.0)
            add("lead", I.glock(F(m), 0.24 * lead, R, dur=0.7), t0 + dt, -0.18, 1.0)

    # ---- the panic film: sleepy opening -> alarm -> the sprint -> the uniform -> the frozen-frame chord ----
    def sleepy(t0, t1):
        """the opening under a sleeping boy: a music box on the bed, a breezy pad, no percussion"""
        if t1 - t0 < 0.3:
            return
        pad = I.pad([F(48), F(55), F(60)], t1 - t0, 0.42, R, att=0.5, rel=0.4, warm=700.0)
        add("pah", pad, t0, 0.0, 1.0)
        SLEEPY = [(0.0, 48), (0.75, 55), (1.5, 52), (2.25, 55), (3.0, 50), (3.75, 57), (4.5, 55), (5.25, 60)]
        k = 0
        while t0 + k * 0.75 < t1 - 0.05:
            m = SLEEPY[k % len(SLEEPY)][1]
            add("lead", I.musicbox(F(m), 0.5 - 0.03 * (k % 3), R, dur=1.1), t0 + k * 0.75, 0.12 - 0.08 * (k % 2), 1.0)
            k += 1
        add("amb", S.crickets(1.6, R, voices=2), t0 + 0.1, 0.25, 0.5)

    def alarm(t0, t1):
        """the alarm clock: a mechanical trill that rattles faster the longer it goes, and a cartoon spring"""
        if t1 - t0 < 0.2:
            return
        ts, k = t0, 0
        while ts < t1 - 0.04:
            u = (ts - t0) / max(0.2, t1 - t0)
            add("fx", bell(1760.0 + 40 * (k % 2), R, 0.22, 0.12), ts, 0.18, 0.45 + 0.3 * u)
            add("foley", S.rattle(0.1, R, density=90, heavy=False), ts, 0.18, 0.5 + 0.3 * u)
            ts += 0.11 - 0.03 * u
            k += 1
        add("fx", boing(205.0, 1.15, R), t0 + 0.16, 0.0, 0.9)

    def bolt(t0, t1):
        """the sprint: a horse-gallop under the band, a whoosh at the cut, a gasp and the odd yard dog"""
        if t1 - t0 < 0.3:
            return
        add("fx", S.whoosh(min(0.5, t1 - t0), R, peak=0.22, f_lo=280, f_hi=1800, width=0.9, tail=0.2, air=0.16), t0, 0.1, 0.55)
        ts, k = t0 + 0.06, 0
        while ts < t1 - 0.04:
            # gallop: da-da-dum, three hooves per cycle
            for j, gap in enumerate((0.0, 0.1, 0.19)):
                if ts + gap > t1 - 0.02:
                    break
                add("foley", S.stroll_step(R, scuff=0.8), ts + gap, 0.24 * (-1) ** ((k + j) % 2), 0.6 - 0.06 * j)
            ts += 0.31
            k += 1
        for j in range(2):
            tb = t0 + 0.9 + j * max(1.1, (t1 - t0) / 2.2)
            if tb < t1 - 0.35:
                add("fx", S.whoa(R, base=240.0 + 46 * j, dur=0.5), tb, -0.5 + 0.8 * j, 0.85)
        if t1 - t0 > 1.4:
            add("amb", S.bird_chirps(min(1.2, t1 - t0), R, density=0.9), t0 + 0.4, 0.55, 0.6)

    def panic_score(sec, pm, n, shot, add, pah, groove, cheer, button, R, acts, cast, walkers,
                    cues=None, twistAt=None, buttonAt=None):
        cues = cues or {}
        splash_at = cues.get("splash")
        wake = cues.get("wake")
        if wake is None:
            wake = pm["bangun"] if pm["bangun"] is not None else shot * 0.3
        run0 = cues.get("run0")
        if run0 is None:
            run0 = pm["lari"]
        strap = cues["strap"] if cues else pm["pakai"]
        if run0 is None:
            run0 = min(sec - 1.6, wake + shot)
        gate = cues.get("gate")
        if gate is not None and gate > run0 + 0.5:
            end_run = gate
        elif strap is not None and strap > run0:
            end_run = strap
        else:
            end_run = min(sec - 0.9, run0 + shot * 2)
        if run0 > wake + 0.4:
            # the scramble, as suspense instead of an oom-pah: ticks, a creeping pizzicato and a low pad, so the panic
            # dialogue lands on music without a brass or snare attack cutting through the words
            s0, s1 = wake + 0.55, run0 - 0.05
            SPY = [(0.0, "C", 48), (1.5, "Am", 45), (3.0, "F", 41), (4.5, "G", 43)]
            ts, k = s0, 0
            while ts < s1 - 0.08:
                ch = SPY[(k // 3) % len(SPY)]
                add("pah", I.pluck(F(ch[2]), 0.4 if k % 3 == 0 else 0.28, R, dur=0.16, bright=0.35), ts, -0.3, 1.0)
                if k % 2 == 0:
                    add("perc", I.brush(0.16, R, dur=0.05), ts, 0.35, 0.8)
                ts += 0.5
                k += 1
            for u, ch in enumerate(SPY):
                cb = s0 + u * 1.5
                ce = min(s1, cb + 1.5)
                if ce - cb > 0.4:
                    add("pah", I.pad([F(ch[2]), F(ch[2] + 7)], ce - cb, 0.3, R, att=0.3, rel=0.3, warm=600.0),
                        cb, 0.0, 1.0)
            # a heartbeat under it: two soft thumps per beat - but the thumps land in the gaps of the dialogue
            # (their low thud is right in the speech band's floor, and a thump under a word is a lost word)
            ts = s0
            while ts < s1 - 0.2:
                add("perc", I.timpani(F(31), 0.42, R, dur=0.3), ts, 0.0, 0.9)
                add("perc", I.timpani(F(31), 0.3, R, dur=0.3), ts + 0.19, 0.0, 0.9)
                ts += 1.25
        # 1) sleep: clock tick under a music box, right up to the wake beat (the wake action's own shot)
        tick_t0, tick_t1 = 0.0, max(0.4, wake - 0.05)
        ts = tick_t0
        while ts < tick_t1:
            add("foley", bell(2900.0, R, 0.1, 0.06), ts, -0.2, 0.16)
            add("foley", bell(2200.0, R, 0.09, 0.05), ts + 0.5, -0.2, 0.11)
            ts += 1.0
        bell(2640.0, R, 0.5, 0.2)  # warm the cache once, cheap
        sleepy(0.0, wake)
        # 2) the alarm and the jolt: the jolt lands with Bima's scramble, 0.45 s in (so its crack does not sit on top
        #    of the first spoken line), and the alarm rings above it
        jolt = max(wake, 0.35)
        # a storyboard film's clock scene is the alarm's build: it starts ringing over the close-up of 06:55
        alarm(max(0.3, jolt - (1.35 if cues else 0.55)), jolt + 0.3)
        add("fx", I.cymbal(0.7, R, dur=1.3, bright=1.2), jolt, 0.0, 0.8)
        add("fx", I.timpani(F(36), 0.85, R, dur=1.2), jolt, 0.0, 0.9)
        add("foley", pan(S.whoa(R, base=250.0, dur=0.34), 0.0), jolt + 0.14, 0.0, 0.95)
        # 3) scramble: the band arrives, fast and frantic (a tiptoe groove at double-time accents)
        # 4) the sprint: a driving march, until the uniform goes on (or to the last shot) - a light kit (kick on the
        #    beat, snare off it), because the oom-pah's own accents would otherwise sit on the middle of the voice
        if run0 < end_run - 0.1:
            ts, k = run0, 0
            while ts < end_run - 0.12:
                if k % 2 == 0:
                    add("perc", I.timpani(F(31), 0.5, R, dur=0.32), ts, 0.0, 1.0)
                else:
                    add("perc", I.snare(0.3, R, dur=0.12, snappy=0.6), ts, 0.0, 0.9)
                ts += 0.5
                k += 1
            # the treadmill: a horse-clop on the off-beats, soft enough to sit between the words
                k += 1
            # a terror-trio gallop on top: tense, driving, and comic because it takes him so seriously
            OST = [48, 48, 55, 48, 51, 48, 55, 48]
            ts, k = run0, 0
            while ts < end_run - 0.12:
                m = OST[k % len(OST)]
                add("pah", I.pluck(F(m), 0.5 if k % 2 == 0 else 0.36, R, dur=0.22, bright=0.5), ts, -0.18, 1.0)
                if k % 4 == 0:
                    add("perc", I.timpani(F(36 if (k // 4) % 2 == 0 else 31), 0.55, R, dur=0.5), ts, 0.0, 0.9)
                if k % 8 == 6:
                    add("perc", I.snare(0.22, R, dur=0.1, snappy=0.6), ts, 0.1, 0.6)
                ts += 0.25
                k += 1
            # a nervous shaker in the gaps
            ts = run0 + 0.125
            while ts < end_run - 0.1:
                add("perc", I.brush(0.16, R, dur=0.08), ts, 0.3, 0.9)
                ts += 0.25
            # a heroic horn on top, one long note per bar
            MAR = [(0, 2.0, 72), (2, 2.0, 74), (4, 1.0, 76), (5, 3.0, 79)]
            bar, k = run0, 0
            while bar < end_run - 0.2:
                for dt, dur, m in MAR:
                    tb = bar + dt
                    if tb >= end_run - 0.15 or (k % 2 and dt > 2):
                        continue
                    take = min(dur, end_run - 0.1 - tb)
                    add("wah", I.brass(F(m), take, 0.5, R, kind="horn", scoop=-20.0), tb, -0.1, 1.0)
                bar += 6.0
                k += 1
            bolt(run0, end_run)
        # 5) water: the splash that soaks the kid - from the storyboard's `ciprat` fx when it has one, else a third of
        #    the way into the sprint, where the gang's gutter is
        if splash_at is None:
            splash_at = min(sec - 1.2, run0 + 3.1 * 1.45)
        if run0 + 0.4 < splash_at < end_run - 0.2:
            add("foley", S.splash_big(R), splash_at, 0.1, 0.95)
            add("foley", S.water_bed(1.2, R, close=1.0, slosh_rate=2.2), splash_at + 0.05, 0.1, 0.6)
            add("foley", pan(S.whoa(R, base=310.0, dur=0.4), 0.3), splash_at + 0.05, 0.3, 0.9)
            for tr_, vr in I.snare_roll(splash_at + 0.02, min(end_run - 0.05, splash_at + 0.6), 0.5, 0.2, R, rate=13.0):
                add("perc", I.snare(vr, R, dur=0.14, snappy=0.4, tune=0.7), tr_, 0.0, 0.5)
        # 6) the gate: the sprint slows to a stop against a closed gate, a sad trombone, and a second chorus under the
        #    guard's scolding
        if art0 is not None:
            sad = art0 + 0.35
            add("foley", S.rattle(0.5, R, density=55, heavy=True), art0 + 0.06, 0.05, 0.55)   # the gate won't open
            add("fx", S.whoosh(min(0.6, max(0.3, sad - art0)), R, peak=0.16, f_lo=240, f_hi=1200, width=0.8,
                               tail=0.14, air=0.12), art0, 0.05, 0.4)
            for j, (dt, dur, m, fall) in enumerate(((0.0, 0.22, 55, 0.0), (0.38, 0.22, 55, 0.0), (0.76, 0.22, 55, 0.0), (1.14, 0.6, 51, -5.0))):
                if sad + dt + dur > artEnd - 0.1:
                    break
                add("wah", I.brass(F(m), dur, 0.78, R, kind="horn", scoop=-38.0, fall=fall), sad + dt, -0.12, 1.0)
            add("foley", S.stroll_step(R, scuff=1.0), sad + 0.05, 0.05, 0.5)
            add("foley", S.stroll_step(R, scuff=1.0), sad + 0.45, 0.05, 0.4)
            if artEnd - (sad + 1.9) > 1.2:
                cheer(sad + 1.9, artEnd, lead=0.8)
        # 7) the uniform: the band stops, the zip and the final chord under the frozen frame
        if strap is not None and strap < sec - 0.7:
            zt = strap + 0.1
            add("foley", S.clink(R, f0=4200.0, dur=0.1, bright=1.2), zt - 0.24, -0.1, 0.5)   # belt buckle
            zipy = S.rattle(0.34, R, density=70, heavy=False)
            add("foley", zipy, zt, -0.1, 0.7)
            add("fx", ka_ching(R, 0.7), zt + 0.18, 0.05, 0.7)
            for j, m in enumerate((72, 76, 79, 84)):
                add("lead", I.glock(F(m), 0.58 - 0.05 * j, R, dur=0.9), zt + 0.24 + 0.06 * j, -0.1 + 0.08 * j, 1.0)
            # the kit's tail: where the gutters drip on him, the wind chimes by the gate answer
            for j, m in enumerate((79, 76)):
                add("lead", I.vibes(F(m), 0.45, R, dur=1.4, damp=1.4), strap + 4.6 + 0.45 * j, 0.2, 0.7)
            add("lead", I.glock(F(72), 0.5, R, dur=1.2), strap + 5.6, -0.1, 0.7)
        # 7) the button: one big chord under the freeze frame, held to the last frame when the picture freezes early
        hold = max(0.0, sec - buttonAt - 0.02)
        if not (strap is not None and abs(buttonAt - strap) < 0.05):
            button(buttonAt, 1.0, hold if 0.25 <= hold < 1.15 else 1.15)
        elif artEnd is not None:
            # the uniform is where the final chord lands: a held chord right through the gate scene, so the twist
            # (and Pak Budi's line) changes what the music MEANS instead of what it plays
            hold = min(twistAt - strap, sec - strap - 0.3) if twistAt is not None and twistAt > strap else 0.0
            if hold > 0.8:
                button(strap, 1.0, hold)
                # the frozen chord ends in a little wind-chime kit by the gate: the guard's line plays over music
                # that still means something, and the freeze-frame caption lands on the last two notes
                for j, m in enumerate((84, 88, 91, 96)):
                    add("lead", I.glock(F(m), 0.5 - 0.05 * j, R, dur=0.9), strap + 1.3 + 0.35 * j, -0.15 + 0.1 * j, 0.6)
                for dt, m in ((2.1, 79), (2.45, 76), (2.8, 72)):
                    add("lead", I.vibes(F(m), 0.4, R, dur=1.6, damp=1.6), strap + dt, 0.2, 0.6)
                add("foley", S.breeze(2.6, R, level=0.5, bright=1200), strap + 1.1, 0.45, 0.3)
            else:
                add("perc", I.cymbal(0.55, R, dur=1.2, bright=1.3), buttonAt, 0.0, 0.8)
        else:
            add("perc", I.cymbal(0.55, R, dur=1.2, bright=1.3), buttonAt, 0.0, 0.8)
        # foley: the household of a panic morning - a door, feet on the boards, a dog outside
        if run0 > 1.0:
            add("foley", S.creak(0.55, R, rate0=95, rate1=150, rough=0.16), wake + 0.5, 0.05, 0.6)
            add("foley", S.stroll_step(R, scuff=0.9), run0 - 0.3, -0.2, 0.4)
            add("amb", S.breeze(1.4, R, level=0.6, bright=900), wake + 0.4, 0.5, 0.3)
        else:
            add("foley", S.stroll_step(R, scuff=0.9), 0.6, -0.2, 0.4)


    def quest_score(sec, n, shot, add, pah, groove, cheer, button, R, acts, cast, walkers,
                    cues=None, twistAt=None, buttonAt=None, ends=None):
        """the signal-quest film: a hushed bedroom hunt under the ticking clock, the panic jolt, the epic sprint for
        one bar of signal (gallop foley, marching oom-pah, heroic horn), the sunrise fanfare at the paddy field, the
        gentle voice note, the trickster's sneaky arrival, the airplane-mode twist jingle, the deflating trombone and
        the held chord on the frozen frame. Every beat is anchored on the storyboard's own scene boundaries."""
        cues = cues or {}
        run0 = cues.get("run0")
        if run0 is None:
            run0 = min(sec - 8.0, 12.6)
        end_run = cues.get("end_run")
        if end_run is None or end_run <= run0 + 0.5:
            end_run = min(sec - 6.0, run0 + 14.5)
        splash_at = cues.get("splash")
        jolt = cues.get("jolt")
        if jolt is None or jolt >= run0 - 0.4:
            jolt = max(0.6, run0 - 4.6)
        if twistAt is None:
            twistAt = min(sec - 9.0, end_run + 22.8)
        if buttonAt is None:
            buttonAt = sec - 0.8
        scenes = script.get("scenes") or []
        spans = spans_of(ends)[: len(scenes)] if ends else []
        # the recording scene (the first `pesan` scene after the run ends) and the reveal scene holding the twist
        rec0 = None
        for si, sc in enumerate(scenes):
            if si < len(spans) and spans[si][0] > end_run + 0.3 and isinstance(sc, dict) and any(
                    isinstance(c, dict) and c.get("action") == "pesan" for c in (sc.get("cast") or [])):
                rec0 = spans[si][0]
                break
        if rec0 is None:
            rec0 = end_run + 6.0
        reveal0 = None
        for si, sc in enumerate(scenes):
            if si < len(spans) and spans[si][0] <= twistAt < spans[si][1]:
                reveal0 = spans[si][0]
                break
        if reveal0 is None:
            reveal0 = max(rec0 + 3.0, twistAt - 6.6)

        # ---- A) the bedroom hunt: a curious pizzicato and a sparse glock call under the clock tick; over the clock
        #         close-up the ticks quicken, a heartbeat comes in and a snare roll leads into the jolt ----
        for t0, dur, notes in ((0.0, min(4.8, max(0.8, jolt - 0.3)), [45, 52, 60, 64]),
                               (4.8, max(0.8, jolt - 4.8), [41, 53, 57, 60])):
            if dur > 0.4 and t0 < jolt - 0.4:
                add("pah", I.pad([F(m) for m in notes], dur, 0.36, R, att=0.5, rel=0.5, warm=760.0), t0, 0.0, 1.0)
        ts, k = 0.1, 0
        while ts < jolt - 0.06:
            fast = 1.0 - 0.5 * max(0.0, min(1.0, (ts - (jolt - 2.7)) / 2.7))   # interval 0.5 -> 0.25 s
            add("foley", bell(2900.0 if k % 2 == 0 else 2200.0, R, 0.1, 0.06), ts, -0.2, 0.17)
            ts += 0.5 * fast
            k += 1
        SEARCH_BASS = [45, 52, 45, 48, 45, 50, 45, 52]
        ts, k = 0.25, 0
        while ts < jolt - 0.35:
            u = (ts - 0.25) / max(0.5, jolt - 0.6)
            add("pah", I.pluck(F(SEARCH_BASS[k % len(SEARCH_BASS)]), 0.34 + 0.16 * u, R, dur=0.24, bright=0.42),
                ts, -0.16, 1.0)
            if k % 2 == 1:
                add("perc", I.brush(0.12 + 0.08 * u, R, dur=0.06), ts + 0.125, 0.3, 0.7)
            ts += 0.5
            k += 1
        SEARCH_TIP = [(0.55, 76, 0.36), (1.3, 74, 0.32), (2.05, 72, 0.34), (2.8, 69, 0.3), (3.55, 71, 0.34),
                      (4.3, 74, 0.36), (5.05, 76, 0.4), (5.8, 79, 0.38), (6.55, 77, 0.34), (7.0, 81, 0.36)]
        for tt, m, vel in SEARCH_TIP:
            if tt < jolt - 0.4:
                add("lead", I.vibes(F(m), vel, R, dur=0.9, damp=0.3), tt, 0.22, 0.9)
                add("lead", I.glock(F(m), 0.5 * vel, R, dur=0.6), tt, 0.1, 0.8)
        hb0 = max(2.6, jolt - 4.2)
        ts = hb0
        while ts < jolt - 0.18:
            u = (ts - hb0) / max(0.5, jolt - hb0)
            add("perc", I.timpani(F(31), 0.26 + 0.26 * u, R, dur=0.3), ts, 0.0, 0.85)
            add("perc", I.timpani(F(31), 0.18 + 0.2 * u, R, dur=0.3), ts + 0.17, 0.0, 0.85)
            ts += 0.6
        add("fx", S.whoosh(min(1.1, max(0.5, jolt - 0.1)), R, peak=0.2, f_lo=320, f_hi=2600, width=0.8, tail=0.12, air=0.14),
            max(0.2, jolt - 1.15), 0.0, 0.5)
        for tr_, vr in I.snare_roll(max(0.2, jolt - 1.25), jolt - 0.05, 0.2, 0.78, R, rate=24.0):
            add("perc", I.snare(vr, R, dur=0.12, snappy=0.6), tr_, 0.0, 0.6)
        add("perc", rev_cym(min(0.8, max(0.4, jolt - 0.2)), R), max(0.1, jolt - 0.8), 0.0, 0.7)

        # ---- B) the jolt (the 06:55 realization) and the frantic scramble until the sprint starts ----
        add("fx", I.cymbal(0.75, R, dur=1.3, bright=1.2), jolt, 0.0, 0.85)
        add("fx", I.timpani(F(36), 0.85, R, dur=1.2), jolt, 0.0, 0.9)
        add("foley", pan(S.whoa(R, base=310.0, dur=0.36), 0.05), jolt + 0.14, 0.0, 0.9)
        add("foley", S.clink(R, f0=3400.0, dur=0.09, bright=1.2), jolt + 0.06, 0.2, 0.4)   # the phone jumps in her hand
        sb_t0, sb_t1 = jolt + 0.5, run0 - 0.05
        SCR = [48, 48, 55, 48, 50, 48, 52, 55]
        ts, k = sb_t0, 0
        while ts < sb_t1 - 0.06:
            u = (ts - sb_t0) / max(0.4, sb_t1 - sb_t0)
            add("pah", I.pluck(F(SCR[k % len(SCR)]), 0.4 + 0.2 * u, R, dur=0.2, bright=0.5), ts, -0.18, 1.0)
            if k % 2 == 0:
                add("perc", I.timpani(F(36 if (k // 2) % 2 == 0 else 31), 0.34 + 0.16 * u, R, dur=0.24), ts, 0.0, 0.85)
            else:
                add("perc", I.brush(0.16 + 0.1 * u, R, dur=0.07), ts, 0.28, 0.8)
            ts += 0.25
            k += 1
        for tr_, vr in I.snare_roll(run0 - 0.85, run0 - 0.04, 0.24, 0.8, R, rate=27.0):
            add("perc", I.snare(vr, R, dur=0.11, snappy=0.65), tr_, 0.0, 0.65)
        add("perc", rev_cym(0.55, R), run0 - 0.55, 0.0, 0.65)

        # ---- C) the sprint for one bar of signal: gallop, marching oom-pah, heroic horn (a fife doubling every
        #         second phrase), whoops along the way, the bucket splash in the middle, a roll into the arrival ----
        add("perc", I.cymbal(0.8, R, dur=1.9, bright=1.25), run0, 0.0, 0.9)
        add("fx", S.whoosh(0.5, R, peak=0.22, f_lo=280, f_hi=1800, width=0.9, tail=0.2, air=0.16), max(0.0, run0 - 0.06), 0.1, 0.55)
        groove(run0, end_run, ["C", "F", "C", "G"], 1.0)
        ts, k = run0 + 0.05, 0
        while ts < end_run - 0.04:
            for j, gap in enumerate((0.0, 0.1, 0.19)):
                if ts + gap > end_run - 0.02:
                    break
                add("foley", S.stroll_step(R, scuff=0.8), ts + gap, 0.24 * (-1) ** ((k + j) % 2), 0.6 - 0.06 * j)
            ts += 0.31
            k += 1
        HP = [(0.0, 0.5, 72), (0.5, 0.25, 76), (0.75, 0.25, 79), (1.0, 0.75, 84), (1.75, 0.25, 79),
              (2.0, 0.5, 81), (2.5, 0.25, 79), (2.75, 0.25, 77), (3.0, 0.5, 76), (3.5, 0.25, 74), (3.75, 0.25, 76),
              (4.0, 0.5, 79), (4.5, 0.25, 76), (4.75, 0.25, 72), (5.0, 0.75, 74), (5.75, 0.25, 79),
              (6.0, 0.5, 84), (6.5, 0.25, 83), (6.75, 0.25, 81), (7.0, 0.75, 79)]
        bar, k = run0, 0
        while bar < end_run - 0.3:
            for dt, dur, m in HP:
                tb = bar + dt
                if tb >= end_run - 0.16:
                    break
                take = max(0.2, min(dur + 0.06, end_run - 0.06 - tb))
                add("wah", I.brass(F(m), take, 0.56, R, kind="horn", scoop=-20.0), tb, -0.1, 1.0)
                if k % 2 == 1:
                    add("lead", I.fife(F(m + 12), take, 0.3, R), tb + 0.01, 0.22, 0.8)
            bar += 8.0
            k += 1
        for j, tb in enumerate((run0 + 1.0, run0 + 5.1, run0 + 9.2)):
            if tb < end_run - 0.6:
                add("fx", S.whoa(R, base=250.0 + 40 * j, dur=0.46), tb, -0.45 + 0.45 * j, 0.8)
        for tb in (run0, run0 + 4.0, run0 + 8.0, run0 + 12.0):
            if tb < end_run - 0.3:
                add("lead", I.glock(F(96), 0.34, R, dur=0.9), tb, 0.15, 0.9)
        if splash_at is not None and run0 + 0.4 < splash_at < end_run - 0.25:
            add("foley", S.splash_big(R), splash_at, 0.1, 0.95)
            add("foley", S.water_bed(1.3, R, close=1.0, slosh_rate=2.2), splash_at + 0.05, 0.1, 0.6)
            add("foley", pan(S.whoa(R, base=330.0, dur=0.4), 0.3), splash_at + 0.05, 0.3, 0.9)
            for tr_, vr in I.snare_roll(splash_at + 0.02, min(end_run - 0.05, splash_at + 0.55), 0.45, 0.18, R, rate=13.0):
                add("perc", I.snare(vr, R, dur=0.14, snappy=0.4, tune=0.7), tr_, 0.0, 0.45)
        for tr_, vr in I.snare_roll(end_run - 0.9, end_run - 0.05, 0.25, 0.82, R, rate=28.0):
            add("perc", I.snare(vr, R, dur=0.12, snappy=0.7), tr_, 0.0, 0.7)
        add("perc", rev_cym(0.6, R), end_run - 0.6, 0.0, 0.7)

        # ---- D) the paddy field at sunrise: the four bars are found - a full fanfare (horns in thirds, timpani
        #         roll, glock cascade, pad bloom), then the band keeps skipping under the relief ----
        arr = end_run
        add("perc", I.cymbal(0.86, R, dur=2.2, bright=1.3), arr, 0.0, 0.95)
        add("fx", I.timpani(F(36), 0.9, R, dur=1.4), arr, 0.0, 0.9)
        for j, dt in enumerate((0.0, 0.115, 0.23, 0.345, 0.5)):
            add("perc", I.timpani(F(43), 0.34 + 0.1 * j, R, dur=0.3), arr + dt, 0.05, 0.85)
        add("pah", I.pad([F(48), F(55), F(64), F(72)], max(0.8, min(rec0 - arr, 5.6)), 0.4, R, att=0.25, rel=0.9, warm=1100.0),
            arr, 0.0, 1.0)
        FAN = [(0.0, 0.24, 67, 64), (0.25, 0.24, 67, 64), (0.5, 0.24, 67, 64), (0.75, 0.95, 72, 67),
               (1.75, 0.24, 76, 72), (2.0, 0.24, 76, 72), (2.25, 0.24, 76, 72), (2.5, 1.2, 79, 76),
               (3.75, 0.3, 84, 79), (4.05, 0.3, 83, 79)]
        for dt, dur, m, h2 in FAN:
            tb = arr + dt
            if tb >= rec0 - 0.15:
                break
            take = max(0.2, min(dur, rec0 - 0.06 - tb))
            add("wah", I.brass(F(m), take, 0.62, R, kind="horn", scoop=-16.0), tb, -0.1, 1.0)
            add("wah", I.brass(F(h2), take, 0.4, R, kind="horn", scoop=-16.0), tb, 0.24, 0.8)
        for j, m in enumerate((76, 79, 84, 88, 91, 96, 91, 96)):
            add("lead", I.glock(F(m), 0.5 - 0.035 * j, R, dur=1.0), arr + 0.06 + 0.09 * j, -0.25 + 0.07 * j, 1.0)
        g0 = arr + 0.45
        if rec0 - g0 > 1.0:
            groove(g0, rec0, ["C", "F", "C", "G"], 0.9)
            for dt, dur, m in CHEER:
                if dt >= rec0 - g0 - 0.12:
                    break
                add("lead", I.vibes(F(m), 0.62, R, dur=min(1.2, dur + 0.5), damp=dur + 0.1), g0 + dt, 0.06, 1.0)
                add("lead", I.glock(F(m), 0.22, R, dur=0.7), g0 + dt, -0.18, 1.0)

        # ---- E) the voice note: a warm pad, a music-box/vibes lullaby, a soft bass; a send whoosh + "ting!" as the
        #         message goes out ("...terkirim!") ----
        r0, r1 = rec0, reveal0
        if r1 - r0 > 1.0:
            REC_PAD = [(41, [53, 60, 65, 69]), (36, [48, 55, 64, 67]), (43, [55, 62, 67, 71]), (36, [48, 55, 64, 72])]
            seg = max(1.6, (r1 - r0) / len(REC_PAD))
            for j, (bass, notes) in enumerate(REC_PAD):
                tb = r0 + j * seg
                if tb >= r1 - 0.6:
                    break
                add("pah", I.pad([F(m) for m in notes], min(seg + 0.35, r1 - tb), 0.34, R, att=0.3, rel=0.5, warm=1000.0),
                    tb, 0.0, 1.0)
                add("pah", I.pluck(F(bass + 12), 0.4, R, dur=0.5, bright=0.3), tb, -0.1, 1.0)
                if tb + seg * 0.5 < r1 - 0.3:
                    add("pah", I.pluck(F(bass + 19), 0.28, R, dur=0.4, bright=0.3), tb + seg * 0.5, -0.1, 1.0)
            REC = [69, 72, 77, 76, 74, 72, 76, 79, 77, 72, 74, 79, 76, 74, 72, 76, 72]
            ts, k = r0 + 0.25, 0
            while ts < r1 - 0.2:
                m = REC[k % len(REC)]
                add("lead", I.musicbox(F(m + 12), 0.36, R, dur=1.2), ts, 0.16 - 0.1 * (k % 2), 0.9)
                add("lead", I.vibes(F(m), 0.4, R, dur=1.0, damp=0.4), ts, -0.14, 0.9)
                if k % 2 == 0:
                    add("fx", S.clink(R, f0=4200.0, dur=0.07, bright=1.1), ts, 0.3, 0.18)
                ts += 0.5
                k += 1
            sent = None
            for ln in script.get("dialog") or []:
                if isinstance(ln, dict) and "terkirim" in str(ln.get("text", "")).lower():
                    sent = float(ln.get("at", 0.0)) + 1.35
            if sent is None:
                sent = r0 + 6.1
            sent = min(r1 - 0.9, max(r0 + 1.0, sent))
            add("fx", S.whoosh(0.36, R, peak=0.2, f_lo=500, f_hi=3200, width=0.7, tail=0.14, air=0.2), sent - 0.3, 0.1, 0.5)
            add("fx", ka_ching(R, 0.75), sent, 0.05, 0.9)
            for j, m in enumerate((84, 88, 91, 96)):
                add("lead", I.glock(F(m), 0.5 - 0.04 * j, R, dur=0.9), sent + 0.04 + 0.06 * j, -0.1 + 0.08 * j, 1.0)
            add("perc", I.triangle(0.36, R, dur=1.0, f=1760.0), sent + 0.03, 0.24, 0.9)

        # ---- F) Joko arrives: the sneaky tiptoe - a creeping pizzicato, a suspicious glock tip-toe, a held minor
        #         pad, barefoot scuffs on the path, then a snare roll into the twist ----
        if twistAt - reveal0 > 0.8:
            add("pah", I.pad([F(45), F(52), F(60), F(64)], max(0.6, min(4.6, twistAt - reveal0 - 0.3)), 0.34, R,
                             att=0.4, rel=0.4, warm=700.0), reveal0 + 0.1, 0.0, 1.0)
            tb0, tb1 = reveal0 + 0.2, twistAt - 0.72
            TIPB = [45, 45, 48, 47, 45, 45, 40, 43]     # A2 A2 C3 B2 A2 A2 E2 G2
            TIPT = [69, 72, 71, 72, 76, 71, 72, 76]     # A4 C5 B4 C5 E5 B4 C5 E5
            ts, k = tb0, 0
            while ts + 0.08 < tb1:
                u = (ts - tb0) / max(0.3, tb1 - tb0)
                if k % 2 == 0:
                    add("pah", I.pluck(F(TIPB[(k // 2) % len(TIPB)]), 0.56 + 0.24 * u, R, dur=0.3, bright=0.45), ts, -0.12, 1.0)
                else:
                    add("lead", I.vibes(F(TIPT[((k - 1) // 2) % len(TIPT)]), 0.42 + 0.24 * u, R, dur=0.34, damp=0.1), ts, 0.26, 1.0)
                    add("perc", I.snare(0.16 + 0.14 * u, R, dur=0.1, snappy=0.55), ts, 0.2, 0.9)
                ts += 0.25
                k += 1
            for j in range(4):
                st = reveal0 + 0.72 + 0.34 * j
                if st < twistAt - 1.2:
                    add("foley", S.stroll_step(R, scuff=0.7), st, -0.35 + 0.16 * j, 0.45)
            for tr_, vr in I.snare_roll(twistAt - 0.72, twistAt - 0.04, 0.25, 0.74, R, rate=26.0):
                add("perc", I.snare(vr, R, dur=0.12, snappy=0.7), tr_, 0.0, 0.72)
            add("perc", rev_cym(0.5, R), twistAt - 0.5, 0.0, 0.68)

        # ---- G) the twist: the airplane-mode jingle (ka-ching + sparkle, six bouncy beats), then the deflating
        #         trombone for "Terus voice note-ku...?!" and the cheeky pluck tag under Joko's last giggle ----
        tw = twistAt
        tw_g = tw + 0.3
        add("fx", ka_ching(R, 0.8), tw, 0.05, 1.0)
        for j, m in enumerate((84, 88, 91, 96)):
            add("lead", I.glock(F(m), 0.5 - 0.04 * j, R, dur=0.9), tw + 0.045 + 0.065 * j, -0.1 + 0.08 * j, 1.0)
        add("perc", I.triangle(0.4, R, dur=1.0, f=1760.0), tw + 0.02, 0.25, 1.0)
        add("fx", I.cymbal(0.28, R, dur=0.9, bright=1.7), tw + 0.12, 0.0, 0.5)
        add("perc", I.timpani(F(48), 0.45, R, dur=0.9), tw, 0.0, 0.7)
        j_end = min(buttonAt - 2.0, tw + 3.3)
        jl = max(0.0, j_end - tw_g)
        JCH = ["C", "C", "F", "C", "F", "G", "C", "C"]
        JINGLE = [(0.00, 0.20, 76), (0.25, 0.20, 79), (0.50, 0.42, 84),
                  (1.00, 0.20, 81), (1.25, 0.20, 79), (1.50, 0.42, 76),
                  (2.00, 0.20, 77), (2.25, 0.20, 81), (2.50, 0.42, 83),
                  (3.00, 0.20, 84), (3.25, 0.20, 79), (3.50, 0.42, 76)]
        nbeats = max(0, int(np.floor(jl / 0.5 + 1e-6)))
        for k in range(nbeats):
            tb = tw_g + k * 0.5
            name = JCH[k % len(JCH)]
            if k == nbeats - 1 and name == "C":
                name = "G"   # the last beat before the trombone leans on the dominant
            bass, chord = CH[name]
            if k % 2 == 0:
                m = bass if (k // 2) % 2 == 0 else bass + 7
                add("tuba", I.brass(F(m), 0.28, 0.82, R, kind="tuba", scoop=-28.0), tb, -0.05, 1.0)
            else:
                pah(chord, tb, 1.0)
                add("perc", I.snare(0.36, R, dur=0.2, snappy=0.85), tb, 0.0, 1.0)
                if tb + 0.25 < j_end - 0.04:
                    pah(chord, tb + 0.25, 0.55, spread=0.1)
                    add("perc", I.brush(0.24, R, dur=0.1), tb + 0.25, 0.14, 1.0)
        for dt, dur, m in JINGLE:
            if dt >= jl - 0.03:
                break
            add("lead", I.glock(F(m), 0.62, R, dur=min(0.9, dur + 0.35)), tw_g + dt, -0.06, 1.0)
            add("lead", I.vibes(F(m), 0.32, R, dur=0.7, damp=dur + 0.1), tw_g + dt, 0.2, 1.0)
        sad = j_end + 0.05
        for dt, dur, m, fall in ((0.0, 0.22, 55, 0.0), (0.32, 0.22, 55, 0.0), (0.64, 0.22, 55, 0.0), (0.96, 0.6, 51, -5.0)):
            if sad + dt + dur > buttonAt - 2.4:
                break
            add("wah", I.brass(F(m), dur, 0.74, R, kind="horn", scoop=-38.0, fall=fall), sad + dt, -0.12, 1.0)
        tag0 = buttonAt - 2.55
        if tag0 > sad + 1.4:
            TAG = [43, 48, 43, 48, 45, 48, 43, 48]
            ts, k = tag0, 0
            while ts < buttonAt - 1.15:
                add("pah", I.pluck(F(TAG[k % len(TAG)]), 0.5, R, dur=0.22, bright=0.5), ts, -0.14, 1.0)
                if k % 2 == 1:
                    add("lead", I.vibes(F((79, 76, 79, 84)[(k // 2) % 4]), 0.34, R, dur=0.4, damp=0.15), ts, 0.24, 0.9)
                ts += 0.25
                k += 1
        for tr_, vr in I.snare_roll(buttonAt - 0.9, buttonAt - 0.05, 0.22, 0.76, R, rate=27.0):
            add("perc", I.snare(vr, R, dur=0.12, snappy=0.7), tr_, 0.0, 0.7)
        add("perc", rev_cym(0.55, R), buttonAt - 0.55, 0.0, 0.7)
        hold = max(0.0, sec - buttonAt - 0.02)
        button(buttonAt, 1.0, hold if 0.25 <= hold < 1.15 else 1.15)

        # ---- ambience + foley of the morning ----
        add("amb", S.bird_chirps(min(4.6, max(1.0, jolt - 0.4)), R, density=0.5), 0.2, 0.5, 0.45)
        add("amb", S.bird_chirps(min(1.4, max(0.6, run0 - 0.2)), R, density=0.8), 0.4, -0.5, 0.5)
        add("amb", S.bird_chirps(min(4.6, max(1.0, reveal0 - rec0 - 0.4)), R, density=0.45), rec0 + 0.2, 0.45, 0.5)
        add("amb", S.bird_chirps(min(4.0, max(1.0, twistAt - reveal0 - 0.4)), R, density=0.55), reveal0 + 0.3, -0.45, 0.55)
        add("amb", S.flag_flutter(min(2.4, max(0.8, rec0 - end_run - 0.8)), R), end_run + 0.8, 0.5, 0.4)
        add("foley", S.creak(0.5, R, rate0=95, rate1=150, rough=0.16), 0.45, 0.05, 0.5)

    # ---- buttons ----
    def button(tb, big=1.0, hold=0.0):
        """the final stab; with `hold` > 0 the horns and the sub are held for that long (a freeze-frame chord)"""
        add("tuba", I.brass(F(36), max(0.5, hold), 0.9 * big, R, kind="tuba", scoop=-30.0), tb, 0.0, 1.0)
        for j, m in enumerate((60, 64, 67)):
            add("wah", I.brass(F(m), max(0.4, hold * 0.92), 0.7 * big, R, kind="stab", fall=-3.0 if hold else 0.0),
                tb + 0.006 * j, -0.12 + 0.12 * j, 0.8)
        for j, m in enumerate((84, 88, 91, 96)):
            add("lead", I.glock(F(m), 0.62 - 0.05 * j, R, dur=1.0 if not hold else max(1.0, hold)), tb + 0.03 * j, -0.15 + 0.1 * j, 1.0)
        add("perc", I.cymbal(0.5, R, dur=1.4, bright=1.3), tb, 0.0, 0.8)
        add("perc", I.timpani(F(36), 0.7, R, dur=1.0), tb, 0.0, 0.8)
        add("perc", I.triangle(0.5, R, dur=1.0, f=1760.0), tb + 0.01, 0.2, 0.9)

    # ================================================== section: arrival / cheerful
    first_stop = reach0 if has_knock else (twistAt if twistAt is not None else buttonAt)
    if quest:
        # the signal-quest film: follows its own storyboard beats - bedroom hunt, jolt, epic sprint, sunrise
        # fanfare, voice note, sneaky arrival, airplane-mode twist, deflating trombone, held freeze chord
        quest_score(sec, n, shot, add, pah, groove, cheer, button, R, acts, cast, walkers,
                    cues=q_cues, twistAt=twistAt, buttonAt=buttonAt, ends=ends)
    elif panic:
        # the panic film: the same oom-pah band, but it follows the screenplay - sleepy crackle, the alarm, the
        # sprint, the uniform, and the final chord under the frozen frame
        panic_score(sec, pm, n, shot, add, pah, groove, cheer, button, R, acts, cast, walkers,
                    cues=cues, twistAt=twistAt, buttonAt=buttonAt)
    else:
        cheer(0.0, first_stop)

    # ================================================== section: sneaky tiptoe (stick out of reach -> knock)
    if has_knock:
        r0 = reach0
        rl = knock - r0
        add("fx", S.whoosh(rl, R, peak=max(0.08, rl - 0.16), f_lo=320, f_hi=1500, width=0.8, tail=0.12, air=0.12), r0, 0.15, 0.3)
        bass = [45, 45, 48, 47, 45, 45, 40, 43]   # A2 A2 C3 B2 A2 A2 E2 G2
        tip = [76, 77, 76, 77, 79, 76, 77, 79]    # E5 F5 E5 F5 G5 E5 F5 G5: half-step tiptoe
        ts, k = r0, 0
        while ts + 0.08 < knock:
            u = (ts - r0) / max(0.2, rl)
            if k % 2 == 0:
                add("pah", I.pluck(F(bass[(k // 2) % 8]), 0.72 + 0.25 * u, R, dur=0.3, bright=0.45), ts, -0.1, 1.0)
            else:
                add("lead", I.vibes(F(tip[((k - 1) // 2) % 8]), 0.5 + 0.25 * u, R, dur=0.36, damp=0.1), ts, 0.28, 1.0)
                add("perc", I.snare(0.2 + 0.14 * u, R, dur=0.1, snappy=0.55), ts, 0.2, 1.0)
            ts += 0.25
            k += 1

        # ---- the knock ----
        kk = knock
        add("fx", I.cymbal(0.85, R, dur=1.5, bright=1.15), kk, 0.0, 1.0)
        add("fx", I.timpani(F(36), 0.9, R, dur=1.2), kk, 0.0, 1.0)
        add("fx", boing(185.0, 1.0, R), kk + 0.06, 0.12, 0.9)
        add("foley", S.rattle(0.6, R, density=60, env=np.exp(-np.linspace(0, 1, ns(0.6)) * 3.0), heavy=True), kk + 0.01, -0.05, 1.0)
        add("foley", S.rattle(0.45, R, density=30, env=np.exp(-np.linspace(0, 1, ns(0.45)) * 2.5)), kk + 14 / 100, 0.15, 0.6)
        for j, dt in enumerate((0.28, 0.40, 0.52, 0.66)):
            add("foley", S.stroll_step(R, scuff=0.35), kk + dt, -0.25 + 0.18 * j, 0.42 - 0.05 * j)
        # the three gasps (Dwi, Susi, Joko) on the impact
        add("foley", pan(S.whoa(R, base=228.0, dur=0.34), -0.3), kk + 0.02, 0.95)
        add("foley", pan(S.whoa(R, base=300.0, dur=0.32), -0.5), kk + 0.07, 0.9)
        add("foley", pan(S.whoa(R, base=410.0, dur=0.28), 0.35), kk + 0.11, 0.95)

        # ---- mock-serious scolding: sad-trombone "wah wah wah waaah", then a pomping build ----
        end_c = twistAt if twistAt is not None else buttonAt
        WAH = [(0.0, 0.24, 55, 0.0), (0.4, 0.24, 55, 0.0), (0.8, 0.24, 55, 0.0), (1.2, 0.66, 51, -5.0)]
        t0w = scold0 + 0.08
        for j, (dt, dur, m, fall) in enumerate(WAH):
            tw = t0w + dt
            if tw + dur > end_c - 0.08:
                break
            add("wah", I.brass(F(m), dur, 0.82, R, kind="horn", scoop=-38.0, fall=fall), tw, -0.12, 1.0)
            if j < 3:
                add("tuba", I.brass(F(36 if j % 2 == 0 else 43), 0.22, 0.62, R, kind="tuba", scoop=-30.0), tw, -0.02, 0.9)
                add("perc", I.snare(0.3, R, dur=0.14, snappy=0.7), tw, 0.0, 1.0)
        t0p = t0w + 2.08
        if t0p < end_c - 0.5:
            ts, k = t0p, 0
            while ts + 0.1 < end_c - 0.05:
                u = (ts - t0p) / max(0.2, end_c - t0p)
                m = 36 if k % 2 == 0 else 43
                add("tuba", I.brass(F(m), 0.2, 0.6 + 0.32 * u, R, kind="tuba", scoop=-30.0), ts, -0.04, 1.0)
                if k % 2 == 1:
                    add("perc", I.snare(0.26 + 0.3 * u, R, dur=0.15, snappy=0.75), ts, 0.05, 1.0)
                ts += 0.25
                k += 1
        # snare roll into the turn (or into the button)
        for tr_, vr in I.snare_roll(end_c - 0.72, end_c - 0.04, 0.25, 0.72, R, rate=26.0):
            add("perc", I.snare(vr, R, dur=0.12, snappy=0.7), tr_, 0.0, 0.75)
        add("perc", rev_cym(0.5, R), end_c - 0.5, 0.0, 0.7)

    # ================================================== section: the twist -> sales jingle
    if twistAt is not None and not quest:
        tw = twistAt
        tw_g = tw + 0.3   # the jingle's own downbeat waits 0.3 s so the guard's one-liner starts on the sparkle, not the band
        add("fx", ka_ching(R, 0.8), tw, 0.05, 1.0)
        for j, m in enumerate((84, 88, 91, 96)):   # C6 E6 G6 C7 sparkle
            add("lead", I.glock(F(m), 0.5 - 0.04 * j, R, dur=0.9), tw + 0.045 + 0.065 * j, -0.1 + 0.08 * j, 1.0)
        add("perc", I.triangle(0.4, R, dur=1.0, f=1760.0), tw + 0.02, 0.25, 1.0)
        add("fx", I.cymbal(0.28, R, dur=0.9, bright=1.7), tw + 0.12, 0.0, 0.5)
        add("perc", I.timpani(F(48), 0.45, R, dur=0.9), tw, 0.0, 0.7)

        # the band plays its jingle through the scolding scene, then cuts at the cut to the boy's close-up: his last
        # line is heard in a hush, and the freeze-frame chord lands on his realization
        jingle_end = min(buttonAt - 0.35, tw + 3.3)
        jl = jingle_end - tw_g
        JCH = ["C", "C", "C", "C", "F", "G", "C", "C"]
        nbeats = max(0, int(np.floor(jl / 0.5 + 1e-6)))
        for k in range(nbeats):
            tb = tw_g + k * 0.5
            name = JCH[k % len(JCH)]
            if k == nbeats - 1 and name == "C":
                name = "G"   # the last beat before the button leans on the dominant
            bass, chord = CH[name]
            if k % 2 == 0:
                m = bass if (k // 2) % 2 == 0 else bass + 7
                add("tuba", I.brass(F(m), 0.28, 0.82, R, kind="tuba", scoop=-28.0), tb, -0.05, 1.0)
            else:
                pah(chord, tb, 1.0)
                add("perc", I.snare(0.36, R, dur=0.2, snappy=0.85), tb, 0.0, 1.0)
                if tb + 0.25 < buttonAt - 0.04:
                    pah(chord, tb + 0.25, 0.55, spread=0.1)
                    add("perc", I.brush(0.24, R, dur=0.1), tb + 0.25, 0.14, 1.0)
        JINGLE = [(0.00, 0.20, 76), (0.25, 0.20, 79), (0.50, 0.42, 84),
                  (1.00, 0.20, 81), (1.25, 0.20, 79), (1.50, 0.42, 76),
                  (2.00, 0.20, 77), (2.25, 0.20, 81), (2.50, 0.20, 79), (2.75, 0.20, 83),
                  (3.00, 0.20, 84), (3.25, 0.20, 79), (3.50, 0.42, 76),
                  (4.00, 0.20, 77), (4.25, 0.20, 79), (4.50, 0.42, 84)]
        for dt, dur, m in JINGLE:
            if dt >= jl - 0.03:
                break
            add("lead", I.glock(F(m), 0.62, R, dur=min(0.9, dur + 0.35)), tw_g + dt, -0.06, 1.0)
            add("lead", I.vibes(F(m), 0.32, R, dur=0.7, damp=dur + 0.1), tw_g + dt, 0.2, 1.0)
        # (the hush under the last line is the point: only the cymbal swell leads into the freeze-frame button)

    # ---- final button ring inside the last 0.7 s (the panic and quest films already ring their own, once) ----
    if not panic and not quest:
        button(buttonAt)

    # ================================================== ambience + foley
    amb = S.breeze(sec + 0.4, R, level=0.7, bright=820)
    add("amb", amb[:, : min(N, amb.shape[1])] if amb.shape[1] >= N else amb, 0.0, 0.0, 1.0)
    if not panic and not quest:
        add("amb", S.bird_chirps(sec, R, density=0.45), 0.0, -0.2, 0.5)
    if walkers and not panic and not quest:
        endw = reach0 if has_knock else min(shot, sec)
        k, ts = 0, 0.2
        while ts < endw - 0.15:
            add("foley", S.stroll_step(R, scuff=0.45), ts, 0.3 * (-1) ** k, 0.5)
            ts += 0.42
            k += 1

    # ================================================== mix
    dry = np.zeros((2, N))
    wet = np.zeros((2, N))
    for k, x in TR.items():
        if not np.any(x):
            continue
        active = np.flatnonzero(np.abs(x).max(0) > 1e-4)
        span = x[:, active[0]: active[-1] + 1] if len(active) else x
        L = integrated(span)
        if not np.isfinite(L):
            g = 1.0
        else:
            g = dbg(LEVEL[k] - L)
        x = x * g
        dry += x
        wet += SEND[k] * x
        print(f"  {k:6s} active {active[0] / SR:5.2f}-{active[-1] / SR:5.2f} s  {L:6.1f} LUFS -> {LEVEL[k]:6.1f}  gain {20 * np.log10(g):+5.1f} dB")

    hall = make_ir(1.25, 23, pre=0.02, hf=1.4)
    music = dry + 0.62 * convolve_st(wet.mean(0), hall)
    music = hp(music, 30, 2)
    music = shelf(music, 3500, 1.6, "high")
    music = music / max(1e-9, np.abs(music).max()) * dbg(-6 / 20)
    music = fades(music, 0.015, 0.42)

    # ================================================== dialogue bus + sidechain duck
    spans, line_info = [], []
    V = np.zeros((2, N))
    if dlg["lines"]:
        # evenness: every take in its FINAL tone (profile gain included) is measured in the voice band and levelled
        # towards the film's median take, so a muffled take is not buried in the bed.
        pre = np.zeros(len(dlg["lines"]))
        for idx, m in enumerate(dlg["lines"]):
            xf = m["x"] * dbg(m["profile"]["gain"])
            xs = np.abs(sosfilt(SOS_SPEECH, xf))
            nk = ns(0.05)
            kk = len(xs) // nk
            if not kk:
                pre[idx] = -60.0
                continue
            fr = 20 * np.log10(np.sqrt((xs[: kk * nk].reshape(kk, nk) ** 2).mean(1)) + 1e-12)
            gate = fr > np.percentile(fr, 25) + 3.0
            pre[idx] = float(np.median(fr[gate])) if gate.any() else float(np.median(fr))
        med = float(np.median(pre))
        for idx, m in enumerate(dlg["lines"]):
            # pull every take towards the film's median take: at most 5 dB each way, so the performance's own
            # dynamics survive and no line is left so quiet that the music has to vanish under it
            gline = float(np.clip((med - pre[idx]) * 0.8, -5.0, 5.0))
            if abs(gline) > 0.3:
                print(f"  even   {m['at']:5.2f} s  {pre[idx]:6.1f} dB -> {gline:+.1f} dB")
            m["x"] = m["x"] * dbg(gline)
        for m in dlg["lines"]:
            prof = m["profile"]
            x = m["x"] * dbg(prof["gain"])
            rms = float(np.sqrt((x ** 2).mean()))
            pan_x = PAN_BY_INDEX[m["pi"]]
            place(V, pan(x, pan_x), m["at"], 1.0)
            a, b = max(0.0, m["at"]), min(sec, m["at"] + m["dur"])
            spans.append((a, b))
            line_info.append({"src": m["src"], "at": round(a, 2), "dur": round(m["dur"], 2),
                              "characterId": m["characterId"], "voice": prof["key"], "tts": prof.get("provider", "edge")})
            if prof.get("provider") == "gemini":
                sp = f" x{m['tempo']:.2f}" if abs(m.get("tempo", 1.0) - 1.0) >= 0.01 else ""
                print(f"  voice  {a:5.2f}-{b:5.2f} s  p{pan_x:+.2f}  {prof['label']:<9s} {m['voice']:<22s}"
                      f" {m['tone']:<6s}{sp} {m['text']}")
            else:
                print(f"  voice  {a:5.2f}-{b:5.2f} s  p{pan_x:+.2f}  {prof['label']:<9s} {m['voice'].split('-')[-1][:6]}"
                      f" {m['rate']:>4s} {m['pitch']:>5s} shift{prof['shift']:+.1f}  {m['text']}")
        room = make_ir(0.55, 51, pre=0.012, hf=2.2)
        V = V + 0.09 * convolve_st(V.mean(0), room)
        active = np.zeros(N, bool)
        for a, b in spans:
            active[max(0, ns(a)):min(N, ns(b))] = True
        Lv = integrated(V[:, active]) if active.any() else integrated(V)
        dlg_level = float(style_value("dlg_level", DLG_LEVEL))
        duck_db = float(style_value("duck_db", DLG_DUCK_DB))
        # while a line is being spoken the music sits this much lower than its own level (a busy cartoon bed needs
        #  more than the classic 6 dB dip for the words to sit comfortably on top)
        duck = min(duck_db, -9.0)
        # the music and the voice at the same loudness is a shouting match: give the voice the headroom, and let the
        # limiter take the peaks of the bed (the bed only has to stay under the words, not match them)
        dlg_level += 3.5
        gv = dbg(VOICE_RMS - Lv - 0.0) if np.isfinite(Lv) else 1.0
        V = V * gv
        dk = duck_gain(N, spans, depth_db=duck, att=0.28, rel=0.3)
        # the quest film's bed is dense right up to the scene cuts (arrival fanfare, sprint horn), so its ride holds
        # the music down through the breath before/after each line instead of only 0.1 s around it
        hold_f = 12 if quest else 2
        duck_env = dk.copy()           # the full dialogue-aware bed gain (duck * ride), applied to the quest master
        bed = music * dk[None, :]
        Lbed = integrated(bed[:, active])
        print(f"  voice bus: {len(dlg['lines'])} lines, active {Lv:.1f} LUFS -> {dlg_level:.1f} (gain {20 * np.log10(gv):+.1f} dB); "
              f"music ducks {duck:.1f} dB -> bed under speech {Lbed:.1f} LUFS ({dlg_level - Lbed:+.1f} dB voice-over-music)")
        # make it true, not just numeric: the bed is held a fixed distance under the voice everywhere the voice
        # carries words. A plain duck of the line's span rides the edge only, and the K-weighting hides a rocking band
        # behind the bass - so the bed is gated where the voice actually sounds (2 dB above the line's floor), the ride
        # follows the whole span (a syllable does not open a hole for the band), and the level MAP is what gets the bed
        # out of the words' way: inside the spans and a breath either side of them. The voice band decides, because
        # that is where the words are.
        vb = sosfilt(SOS_SPEECH, V[0] + V[1])
        mb_ = sosfilt(SOS_SPEECH, music[0] + music[1])
        nb = max(1, ns(0.05))
        nf2 = N // nb
        vdb = 20 * np.log10(np.sqrt((vb[: nf2 * nb].reshape(nf2, nb) ** 2).mean(1)) + 1e-12)
        mdb = 20 * np.log10(np.sqrt((mb_[: nf2 * nb].reshape(nf2, nb) ** 2).mean(1)) + 1e-12)
        fix = np.full(nf2, np.nan)
        for a_, b_ in spans:
            f0, f1 = max(0, int(a_ / 0.05)), min(nf2, int(np.ceil(b_ / 0.05)))
            if f1 - f0 < 2:
                continue
            floor = float(np.percentile(vdb[f0:f1], 25))
            gate = vdb[f0:f1] > floor + 2.0
            ref = float(np.median(vdb[f0:f1][gate])) if gate.any() else floor
            lo, hi = max(0, f0 - hold_f), min(nf2, f1 + hold_f)
            want = max(-60.0, ref - DLG_OVER_BED)
            fix[lo:hi] = np.fmin(fix[lo:hi], want)
        good = np.flatnonzero(~np.isnan(fix))
        if good.size:
            ride = np.interp(np.arange(nf2), good, fix[good])
        else:
            ride = np.full(nf2, 60.0)
        dmp = np.minimum(1.0, np.power(10.0, (ride - mdb) / 20.0))
        dmp = np.interp(np.arange(N), (np.arange(nf2) + 0.5) * nb, dmp)
        wf = np.hanning(max(1, ns(0.02)))
        wf /= wf.sum()
        dmp = np.convolve(dmp, wf, mode="same")
        duck_env = duck_env * dmp
        bed = music * dk[None, :] * dmp[None, :]
        Lbed2 = integrated(bed[:, active])
        print(f"  mixer: bed under speech {Lbed2:.1f} LUFS after riding it to {dlg_level:.1f} dB voice level "
              f"({dlg_level - Lbed2:+.1f} dB apart)")
        # diag: how deep does the bed have to sit under the words for every line to stand clear?
        sb2 = sosfilt(SOS_SPEECH, V[0] + V[1])
        mb2 = sosfilt(SOS_SPEECH, bed[0] + bed[1])
        kk2 = ns(0.05)
        nfk2 = N // kk2
        vdb2 = 20 * np.log10(np.sqrt((sb2[: nfk2 * kk2].reshape(nfk2, kk2) ** 2).mean(1)) + 1e-12)
        mdb2 = 20 * np.log10(np.sqrt((mb2[: nfk2 * kk2].reshape(nfk2, kk2) ** 2).mean(1)) + 1e-12)
        for gapd in (6, 8, 10, 12, 14, 16, 18, 20):
            ride2 = np.ones(N)
            for a2, b2 in spans:
                f0, f1 = max(0, int(a2 / 0.05)), min(nfk2, int(np.ceil(b2 / 0.05)))
                lo, hi = max(0, f0 - 2), min(nfk2, f1 + 2)
                seg_v = vdb2[f0:f1] if f1 > f0 else vdb2[f0:f0 + 1]
                ref2 = float(np.percentile(seg_v, 60))
                want2 = np.power(10.0, (ref2 - gapd) / 20.0)
                ride2[lo * kk2:hi * kk2] = np.minimum(ride2[lo * kk2:hi * kk2],
                                                     np.minimum(1.0, want2 / np.maximum(np.power(10.0, mdb2[lo:hi].mean() / 20.0), 1e-9)))
            yy = (music * dk[None, :]) * ride2[None, :] + V
            yy, _ = limiter(yy)
            w3 = sosfilt(SOS_SPEECH, yy[0] + yy[1])
            l3 = 20 * np.log10(np.sqrt((w3[: nfk2 * kk2].reshape(nfk2, kk2) ** 2).mean(1)) + 1e-12)
            ok2 = 0
            for a2, b2 in spans:
                f0, f1 = max(0, int(a2 / 0.05)), min(nfk2, int(np.ceil(b2 / 0.05)))
                pr2 = l3[max(0, f0 - 8):max(1, f0 - 1)]
                po2 = l3[min(nfk2 - 1, f1 + 1):min(nfk2, f1 + 8)]
                pool2 = np.concatenate([pr2, po2])
                if not pool2.size:
                    continue
                ok2 += 1 if (float(np.percentile(l3[f0:f1], 60)) - float(np.median(pool2))) >= 6.0 else 0
            print(f"  diag gap {gapd}: {ok2}/{len(spans)} clear, bed rms {20 * np.log10(np.sqrt((yy ** 2).mean())):.1f}")
        # BALANCE, baked in: the loudness average is dominated by the bass, so a mix can hit the target and still have
        # the words buried in the speech band - and the final master limiter then lands on the loud cues, pulling the
        # voice down with them. So the bed is taken down to a fixed depth under the spoken voice in the speech band,
        # measured per line on the mix itself (a line's own, slightly low take is not special-cased: it just needs the
        # music out of its way), and the ride is baked into the score. The voice keeps its level throughout.
        vb = sosfilt(SOS_SPEECH, V[0] + V[1])
        mb = sosfilt(SOS_SPEECH, bed[0] + bed[1])
        nk = ns(0.05)
        nfk = N // nk
        vdb = 20 * np.log10(np.sqrt((vb[: nfk * nk].reshape(nfk, nk) ** 2).mean(1)) + 1e-12)
        mdb = 20 * np.log10(np.sqrt((mb[: nfk * nk].reshape(nfk, nk) ** 2).mean(1)) + 1e-12)
        fix = np.full(nfk, np.nan)
        for a_, b_ in spans:
            f0, f1 = max(0, int(a_ / 0.05)), min(nfk, int(np.ceil(b_ / 0.05)))
            if f1 - f0 < 2:
                continue
            ref = float(np.percentile(vdb[f0:f1], 60))       # the line's typical level in this mix
            mref = float(np.percentile(mdb[f0:f1], 20))      # the bed where it sits under the words
            lo, hi = max(0, f0 - hold_f), min(nfk, f1 + hold_f)
            want = max(-80.0, ref - DLG_OVER_BED)
            if mref <= want:
                continue                                     # already under the words: leave the score alone
            fix[lo:hi] = np.fmin(fix[lo:hi], want)
        good = np.flatnonzero(~np.isnan(fix))
        if good.size:
            ride_db = np.interp(np.arange(nfk), good, fix[good])
            dmp2 = np.minimum(1.0, np.power(10.0, (ride_db - mdb) / 20.0))
            dmp2 = np.interp(np.arange(N), (np.arange(nfk) + 0.5) * nk, dmp2)
            wf2 = np.hanning(max(1, ns(0.025)))
            wf2 /= wf2.sum()
            dmp2 = np.convolve(dmp2, wf2, mode="same")
            duck_env = duck_env * dmp2
            bed = bed * dmp2[None, :]
        mix = bed + V
    else:
        mix = music

    # ================================================== master
    # The master is driven to the target by the music alone, limiter and all; the dialogue is then placed ON TOP of
    # that bed and gets its own "no clipping" pass: a limiter grabs the peaks - loud brass hits, the crash, the alarm -
    # and a voice going through the same limiter is pulled down with them, so the busier the section, the more the
    # words sink. After mastering the film is a little hotter than the target when it talks; solo films are untouched.
    tp_ceiling = -1.2
    G = TARGET_LUFS - integrated(music)
    y = music
    for it in range(6):
        y, g3 = limiter(music * dbg(G))
        L = integrated(y)
        print(f"master iter {it}: bed {G:+.2f} dB -> {L:.2f} LUFS, TP {true_peak(y):.2f} dBTP, "
              f"max GR {-20 * np.log10(g3.min()):.2f} dB")
        if abs(L - TARGET_LUFS) < 0.05:
            break
        G += TARGET_LUFS - L
    if dlg["lines"]:
        # the quest film's busy score (sprint horn, arrival fanfare) keeps its mastered solo level in the gaps but
        # is truly sidechain-ducked and ridden around every spoken line, so the words always sit on top of it.
        # Other films keep the plain mastered bed untouched (BIMA stays byte-identical).
        if quest:
            y = y * duck_env[None, :]
        y = y + V * dbg(VOICE_GAIN)
        # keep the film inside the loudness ceiling BEFORE the guard limiter: a talking cartoon may sit a little hot,
        # but not at -11.5 LUFS (that would be all limiter and no dynamics)
        Lt_pre = integrated(y)
        if Lt_pre > TARGET_LUFS + 1.0:
            y = y * dbg(TARGET_LUFS + 1.0 - Lt_pre)
        y, gr = limiter(y)
        if quest:
            # land the talking quest film on the house -15 LUFS target (the dialogue would otherwise ride the
            # mastered bed a few tenths hot); scaling after the guard limiter cannot raise a peak
            y = y * dbg(TARGET_LUFS - integrated(y))
        Lt = integrated(y)
        print(f"master: speech mix {Lt:.2f} LUFS, TP {true_peak(y):.2f} dBTP, guard GR {-20 * np.log10(gr.min()):.2f} dB")
        # dialogue diagnostics on the final master, 50 ms speech-band frames; frames belonging to any line are
        # speech, not bed, so the bed reference only uses clean frames beside the line (widened if a tight exchange
        # fills both shoulders)
        sos = butter(4, [300.0, 4000.0], btype="band", fs=SR, output="sos")
        fb = sosfilt(sos, y.mean(0))
        nfb = N // nb
        fdb = 20 * np.log10(np.sqrt((fb[: nfb * nb].reshape(nfb, nb) ** 2).mean(1)) + 1e-12)
        src_f = np.zeros(nfb, bool)
        for m in dlg["lines"]:
            src_f[max(0, int(m["at"] / 0.05)):min(nfb, int(np.ceil((m["at"] + m["dur"]) / 0.05)))] = True
        worst = []
        for m in dlg["lines"]:
            f0, f1 = max(0, int(m["at"] / 0.05)), min(nfb, int(np.ceil((m["at"] + m["dur"]) / 0.05)))
            if f1 - f0 < 4:
                continue
            pool = np.concatenate([np.arange(max(0, f0 - 11), f0), np.arange(f1, min(nfb, f1 + 11))])
            pool = pool[~src_f[pool]]
            if not pool.size:
                pool = np.concatenate([np.arange(max(0, f0 - 30), f0), np.arange(f1, min(nfb, f1 + 30))])
                pool = pool[~src_f[pool]]
            if not pool.size:
                continue
            lo10 = float(np.percentile(fdb[f0:f1], 10))
            bed_w = float(np.percentile(fdb[pool], 60))
            print(f"    check-like {m['at']:5.2f} s  low10 {lo10 - bed_w:+5.1f} dB over the bed")
            worst.append((float(np.percentile(fdb[f0:f1], 60)) - bed_w, m["at"]))
        if worst:
            worst.sort()
            n_ok = sum(1 for w in worst if w[0] >= 3.0)
            print(f"  dialogue check: {n_ok}/{len(worst)} baris >= +3 dB di atas musik (terlemah {worst[0][0]:+.1f} dB "
                  f"di {worst[0][1]:.2f} s)")

    assert y.shape == (2, N), y.shape
    info = {
        "id": sid, "seconds": sec, "knockAt": knock if has_knock else None, "twistAt": twistAt,
        "buttonAt": buttonAt, "sections": [round(float(v), 2) if v is not None else None for v in (reach0, scold0)],
        "lufs": float(integrated(y)), "tpt": float(true_peak(y)), "samples": int(N),
        "dialog": len(line_info), "lines": line_info, "voice": bool(dlg["lines"]), "warn": dlg["warn"],
        "tts": dlg.get("provider", "edge"), "style": style_value("id", ""),
    }
    return y, info


def main():
    args = sys.argv[1:]
    if "--tts" in args:
        i = args.index("--tts")
        if i + 1 >= len(args):
            sys.exit("--tts butuh nilai: gemini | edge | auto")
        os.environ["STUDIO_TTS"] = args[i + 1]
        del args[i:i + 2]
    if "--style" in args:
        i = args.index("--style")
        if i + 1 >= len(args):
            sys.exit("--style butuh nama style dari templates/audio/voice_styles.json")
        os.environ["STUDIO_VOICE_STYLE"] = args[i + 1]
        del args[i:i + 2]
    for a in list(args):
        if a.startswith("--tts="):
            os.environ["STUDIO_TTS"] = a.split("=", 1)[1]
            args.remove(a)
        elif a.startswith("--style="):
            os.environ["STUDIO_VOICE_STYLE"] = a.split("=", 1)[1]
            args.remove(a)
    flags = {a for a in args if a.startswith("--")}
    rest = [a for a in args if not a.startswith("--")]
    if not rest:
        sys.exit("pakai: python templates/audio/studio_score.py <id-naskah> [--no-voice] [--tts gemini|edge|auto] [--style <nama>]")
    sid = rest[0]
    SCRIPT_PATH = script_path(sid)
    INFO_PATH = os.path.join(ROOT, "out", "naskah", f"{sid}-score.json")
    script = load_script(sid)
    y, info = score(script, no_voice="--no-voice" in flags)
    print(f"studio score '{sid}': {info['seconds']:.0f} s, {info['samples']} samples; knock {info['knockAt']}, twist {info['twistAt']}, "
          f"button {info['buttonAt']:.2f}; dialog {info['dialog']} baris ({info['tts']}, style {info['style'] or '-'}); "
          f"master {info['lufs']:.2f} LUFS, TP {info['tpt']:.2f} dBTP")
    # store each spoken line's measured length in the script JSON so the film's captions follow the real voices
    # (a line that was skipped or not voiced loses any stale `dur`, so captions fall back to the estimate)
    spoken = {ln["src"]: ln["dur"] for ln in info["lines"] if "src" in ln}
    changed = False
    # a music-only pass knows nothing about the voices it did not render, so it never rewrites their lengths
    for i, ln in ([] if "--no-voice" in flags else enumerate(script.get("dialog") or [])):
        if not str(ln.get("text", "")).strip():
            continue
        d = spoken.get(i)
        if d is None:
            if "dur" in ln:
                ln.pop("dur")
                changed = True
        elif ln.get("dur") != d:
            ln["dur"] = d
            changed = True
    if changed and "--no-voice" not in flags:
        with open(SCRIPT_PATH, "w", encoding="utf-8") as f:
            json.dump(script, f, ensure_ascii=False, indent=2)
            f.write("\n")
        print(f"updated {SCRIPT_PATH}: dialog[].dur = {[ln.get('dur') for ln in script.get('dialog') or []]}")
    with open(INFO_PATH, "w", encoding="utf-8") as f:
        json.dump(info, f, ensure_ascii=False, indent=2)
        f.write("\n")
    for p in (os.path.join(ROOT, "public", "library", "audio", f"{sid}.wav"),
              os.path.join(ROOT, "out", "naskah", f"{sid}-score.wav")):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        write_wav(p, y)
        print(f"wrote {p}")


if __name__ == "__main__":
    main()
