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
# Comedy dialogue: when the script has `dialog` lines, each one is voiced with Microsoft Edge's neural Indonesian voices
# (edge-tts: id-ID-GadisNeural / id-ID-ArdiNeural — `pip install edge-tts`, cached per line under
# public/library/audio/voice/ so repeat renders are offline and identical), trimmed, EQ'd and panned by the character.
# The music ducks under each line, then the whole mix is mastered to the house target.
#
# Mastered like the rest of the house: own limiter to -15.0 LUFS integrated / -1.2 dBTP ceiling, exact film length.
# Writes public/library/audio/<id>.wav (read by StudioFilm through staticFile) and out/naskah/<id>-score.wav.
# Run:  python templates/audio/studio_score.py <script-id> [--no-voice]
import asyncio
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import numpy as np
from scipy.signal import lfilter, resample

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

from dsp import (SR, TAU, ns, rng, pan, place, fades, integrated, true_peak, write_wav, make_ir, convolve_st,
                 hp, phase, tt, modal, dbg, shelf, biquad)  # noqa: E402
from mix import limiter, TARGET_LUFS  # noqa: E402
import instruments as I  # noqa: E402
import sfx_gen as S  # noqa: E402

DLG_LEVEL = -15.5      # active-speech loudness of the dialogue bus (LUFS) before the final master
DLG_DUCK_DB = -6.0     # how far the music bed dips under a spoken line
VOICE_DIR = os.environ.get("STUDIO_VOICE_DIR") or os.path.join(ROOT, "public", "library", "audio", "voice")
CHAR_DIR = os.path.join(ROOT, "public", "library", "characters")
FEMALE_ROLES = {"ibu", "muslimah", "pemudi", "nenek"}
TONE_MOD = {"biasa": (0, 0), "jual": (6, 8), "kesal": (8, -8), "usil": (0, 4), "takut": (10, 6), "kaget": (4, 10)}
PAN_BY_INDEX = [0.0, -0.28, 0.24, -0.4, 0.4, -0.2]

FPS = 30
F = I.m2f
R0 = rng(2026)


# ---------------------------------------------------------------- read the script
def load_script(sid):
    p = os.path.join(ROOT, "public", "library", "scripts", f"{sid}.json")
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


# ---------------------------------------------------------------- dialogue voices (edge-tts, cached)
# Edge only ships two Indonesian neural voices, so the cast is built from those two bases plus a per-character
# "actor" chain: TTS rate/pitch, a resample pitch/formant shift (different body size, not just a higher voice),
# EQ (chest vs. head voice), phrase gaps and a small gain offset. Two women therefore do not share one timbre.
VOICE_ACTORS = {
    "muslimah": dict(label="Bu Dwi", voice="id-ID-GadisNeural", rate=50, pitch=-28, shift=-0.6,
                     hp=95, lowf=260, low=2.2, presf=3800, pres=0.8, airf=7500, air=0.0, gain=0.8, gap=0.09, drive=0.25),
    "ibu": dict(label="Bu Susi", voice="id-ID-GadisNeural", rate=50, pitch=18, shift=0.0,
                hp=150, lowf=300, low=-1.8, presf=4300, pres=2.4, airf=7500, air=1.8, gain=-0.6, gap=0.12, drive=0.0),
    "pemudi": dict(label="pemudi", voice="id-ID-GadisNeural", rate=48, pitch=16, shift=0.2,
                   hp=140, lowf=300, low=-1.0, presf=4400, pres=1.6, airf=7500, air=1.0, gain=-0.2, gap=0.06, drive=0.05),
    "nenek": dict(label="nenek", voice="id-ID-GadisNeural", rate=30, pitch=-18, shift=-0.5,
                  hp=110, lowf=280, low=1.2, presf=3600, pres=0.4, airf=7000, air=-0.5, gain=0.0, gap=0.09, drive=0.15),
    "anak": dict(label="anak", voice="id-ID-ArdiNeural", rate=62, pitch=100, shift=4.0,
                 hp=190, lowf=260, low=-4.0, presf=4800, pres=3.2, airf=7500, air=2.0, gain=0.4, gap=0.05, drive=0.15),
    "bapak": dict(label="bapak", voice="id-ID-ArdiNeural", rate=36, pitch=-26, shift=-0.7,
                  hp=80, lowf=220, low=2.5, presf=3600, pres=0.2, airf=7000, air=-0.5, gain=0.2, gap=0.06, drive=0.15),
    "kakek": dict(label="kakek", voice="id-ID-ArdiNeural", rate=22, pitch=-38, shift=-1.0,
                  hp=90, lowf=240, low=1.8, presf=3400, pres=0.0, airf=6800, air=-0.8, gain=0.0, gap=0.10, drive=0.2),
    "pria": dict(label="pria", voice="id-ID-ArdiNeural", rate=40, pitch=0, shift=0.0,
                 hp=90, lowf=260, low=0.8, presf=3800, pres=0.8, airf=7500, air=0.0, gain=0.0, gap=0.055, drive=0.1),
    "wanita": dict(label="wanita", voice="id-ID-GadisNeural", rate=46, pitch=10, shift=0.0,
                   hp=130, lowf=300, low=-0.6, presf=4200, pres=1.2, airf=7500, air=0.6, gain=-0.2, gap=0.06, drive=0.05),
}


def voice_profile(ch, tone="biasa"):
    """character document + line tone -> an acting profile (edge voice, prosody, timbre shift, EQ, gaps)."""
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
    prof = dict(VOICE_ACTORS[key])
    # a character document may override any part of its voice (e.g. "voice": {"pitch": -34, "rate": 56})
    override = ch.get("voice") or {}
    if isinstance(override, dict):
        for k in ("voice", "rate", "pitch", "shift", "hp", "lowf", "low", "presf", "pres", "airf", "air", "gain", "gap", "drive"):
            if k in override:
                prof[k] = override[k]
    dr, dp = TONE_MOD.get(tone or "biasa", (0, 0))
    prof["rate"] = int(max(-20, min(100, int(prof["rate"]) + dr)))
    prof["pitch"] = int(max(-50, min(100, int(prof["pitch"]) + dp)))
    prof["key"] = key
    prof["tone"] = tone or "biasa"
    return prof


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


async def _synth_all(jobs):
    import edge_tts
    sem = asyncio.Semaphore(3)

    async def one(job):
        async with sem:
            await edge_tts.Communicate(job["text"], job["voice"], rate=job["rate"], pitch=job["pitch"]).save(job["tmp"])

    await asyncio.gather(*(one(j) for j in jobs))


def decode_voice(mp3_path, ffmpeg):
    """mp3 -> mono 48 kHz float, leading/trailing edge-tts silence trimmed"""
    raw = subprocess.check_output([ffmpeg, "-v", "error", "-i", mp3_path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"])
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
    """one actor chain per line: timbre shift, high-pass, chest/head shelves, presence peak, fades."""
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


def prepare_dialog(script, no_voice=False):
    """Synthesize the script's `dialog` lines (cached mp3 per acted phrase) and return shaped mono buffers."""
    lines = [l for l in (script.get("dialog") or []) if str(l.get("text", "")).strip()]
    res = {"lines": [], "warn": "", "skipped": no_voice or not lines}
    if res["skipped"]:
        return res
    try:
        import edge_tts  # noqa: F401
    except Exception as e:
        res["warn"] = f"edge-tts belum terpasang ({e.__class__.__name__}); dialog dilewati (pip install edge-tts)"
        return res
    ffmpeg = ffmpeg_exe()
    if not ffmpeg:
        res["warn"] = "ffmpeg tidak ditemukan; dialog dilewati"
        return res
    cast = load_cast(script)
    idx = {c["characterId"]: i for i, c in enumerate(script.get("cast", []))}
    os.makedirs(VOICE_DIR, exist_ok=True)
    jobs, metas = [], []
    for order, l in enumerate(sorted(lines, key=lambda l: float(l.get("at", 0.0)))):
        cid = str(l.get("characterId", ""))
        text = str(l["text"]).strip()
        tone = l.get("tone", "biasa")
        prof = voice_profile(cast.get(cid), tone)
        chunks = []
        for c in performance_chunks(text, prof, tone):
            rate, pitch = f"{c['rate']:+d}%", f"{c['pitch']:+d}Hz"
            path = voice_cache_path(prof["voice"], rate, pitch, c["text"])
            cm = {**c, "rate": rate, "pitch": pitch, "path": path}
            chunks.append(cm)
            if not os.path.exists(path):
                jobs.append({"text": c["text"], "voice": prof["voice"], "rate": rate, "pitch": pitch,
                             "path": path, "tmp": path + ".part.mp3"})
        metas.append({"order": order, "characterId": cid, "at": float(l.get("at", 0.0)), "text": text,
                      "tone": tone, "voice": prof["voice"], "rate": f"{prof['rate']:+d}%",
                      "pitch": f"{prof['pitch']:+d}Hz", "profile": prof, "chunks": chunks,
                      "pi": idx.get(cid, order) % len(PAN_BY_INDEX)})
    if jobs:
        try:
            asyncio.run(_synth_all(jobs))
            for j in jobs:
                if os.path.exists(j["tmp"]):
                    os.replace(j["tmp"], j["path"])
        except Exception as e:
            res["warn"] = f"voice online gagal ({e.__class__.__name__}); baris yang belum ter-cache dilewati"
            for j in jobs:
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
                x = decode_voice(cm["path"], ffmpeg)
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
        x = shape_voice(np.concatenate(xs), m["profile"])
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


# ---------------------------------------------------------------- score
def score(script, no_voice=False):
    sid = script.get("id", "studio")
    sec = float(script["seconds"])
    if sec not in (12.0, 15.0, 18.0):
        sec = 15.0
    N = ns(sec)
    shot = sec / 3.0
    R = rng(20260 + int(sec))
    cast = script.get("cast", [])
    acts = [[acts_of(c, si) for c in cast] for si in range(3)]
    dlg = prepare_dialog(script, no_voice=no_voice)
    if dlg["warn"]:
        print(f"  ! {dlg['warn']}")

    knock = None
    for s in script.get("set") or []:
        if s.get("kind") == "lapak-ayam" and s.get("knockAt") is not None:
            knock = float(s["knockAt"])
    has_knock = knock is not None and 0.5 < knock < sec - 1.0
    twist = script.get("twist")
    twistAt = float(twist["at"]) if twist and twist.get("at") is not None else None
    if twistAt is not None and not (0.6 < twistAt < sec - 0.4):
        twistAt = None
    reach0 = max(shot * 0.55, knock - 1.9) if has_knock else None
    scold0 = knock + 0.5 if has_knock else None
    buttonAt = sec - 0.72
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
                m = bass if pos == 0 else bass + 7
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

    # ---- buttons ----
    def button(tb, big=1.0):
        add("tuba", I.brass(F(36), 0.5, 0.9 * big, R, kind="tuba", scoop=-30.0), tb, 0.0, 1.0)
        for j, m in enumerate((60, 64, 67)):
            add("wah", I.brass(F(m), 0.4, 0.7 * big, R, kind="stab"), tb + 0.006 * j, -0.12 + 0.12 * j, 0.8)
        for j, m in enumerate((84, 88, 91, 96)):
            add("lead", I.glock(F(m), 0.62 - 0.05 * j, R, dur=1.0), tb + 0.03 * j, -0.15 + 0.1 * j, 1.0)
        add("perc", I.cymbal(0.5, R, dur=1.4, bright=1.3), tb, 0.0, 0.8)
        add("perc", I.timpani(F(36), 0.7, R, dur=1.0), tb, 0.0, 0.8)
        add("perc", I.triangle(0.5, R, dur=1.0, f=1760.0), tb + 0.01, 0.2, 0.9)

    # ================================================== section: arrival / cheerful
    first_stop = reach0 if has_knock else (twistAt if twistAt is not None else buttonAt)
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
    if twistAt is not None:
        tw = twistAt
        add("fx", ka_ching(R, 1.0), tw, 0.05, 1.0)
        for j, m in enumerate((84, 88, 91, 96)):   # C6 E6 G6 C7 sparkle
            add("lead", I.glock(F(m), 0.64 - 0.05 * j, R, dur=0.9), tw + 0.045 + 0.065 * j, -0.1 + 0.08 * j, 1.0)
        add("perc", I.triangle(0.5, R, dur=1.0, f=1760.0), tw + 0.02, 0.25, 1.0)
        add("fx", I.cymbal(0.4, R, dur=0.9, bright=1.7), tw + 0.12, 0.0, 0.5)
        add("perc", I.timpani(F(48), 0.55, R, dur=0.9), tw, 0.0, 0.7)

        jl = buttonAt - tw
        JCH = ["C", "C", "C", "C", "F", "G", "C", "C"]
        nbeats = max(0, int(np.floor(jl / 0.5 + 1e-6)))
        for k in range(nbeats):
            tb = tw + k * 0.5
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
            add("lead", I.glock(F(m), 0.8, R, dur=min(0.9, dur + 0.35)), tw + dt, -0.06, 1.0)
            add("lead", I.vibes(F(m), 0.4, R, dur=0.7, damp=dur + 0.1), tw + dt, 0.2, 1.0)

    # ---- final button ring inside the last 0.7 s ----
    button(buttonAt)

    # ================================================== ambience + foley
    amb = S.breeze(sec + 0.4, R, level=0.7, bright=820)
    add("amb", amb[:, : min(N, amb.shape[1])] if amb.shape[1] >= N else amb, 0.0, 0.0, 1.0)
    add("amb", S.bird_chirps(sec, R, density=0.45), 0.0, -0.2, 0.5)
    if walkers:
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
        for m in dlg["lines"]:
            prof = m["profile"]
            x = m["x"] * dbg(prof["gain"])
            rms = float(np.sqrt((x ** 2).mean()))
            x = x * (dbg(-18.0) / max(1e-9, rms))                 # even speech level line to line
            pan_x = PAN_BY_INDEX[m["pi"]]
            place(V, pan(x, pan_x), m["at"], 1.0)
            a, b = max(0.0, m["at"]), min(sec, m["at"] + m["dur"])
            spans.append((a, b))
            line_info.append({"at": round(a, 2), "dur": round(m["dur"], 2), "characterId": m["characterId"],
                              "voice": prof["key"]})
            print(f"  voice  {a:5.2f}-{b:5.2f} s  p{pan_x:+.2f}  {prof['label']:<9s} {m['voice'].split('-')[-1][:6]}"
                  f" {m['rate']:>4s} {m['pitch']:>5s} shift{prof['shift']:+.1f}  {m['text']}")
        room = make_ir(0.55, 51, pre=0.012, hf=2.2)
        V = V + 0.09 * convolve_st(V.mean(0), room)
        active = np.zeros(N, bool)
        for a, b in spans:
            active[max(0, ns(a)):min(N, ns(b))] = True
        Lv = integrated(V[:, active]) if active.any() else integrated(V)
        gv = dbg(DLG_LEVEL - Lv) if np.isfinite(Lv) else 1.0
        V = V * gv
        dk = duck_gain(N, spans)
        bed = music * dk[None, :]
        Lbed = integrated(bed[:, active])
        print(f"  voice bus: {len(dlg['lines'])} lines, active {Lv:.1f} LUFS -> {DLG_LEVEL:.1f} (gain {20 * np.log10(gv):+.1f} dB); "
              f"music ducks {DLG_DUCK_DB:.1f} dB -> bed under speech {Lbed:.1f} LUFS ({DLG_LEVEL - Lbed:+.1f} dB voice-over-music)")
        mix = bed + V
    else:
        mix = music

    G = TARGET_LUFS - integrated(mix)
    y = mix
    for it in range(6):
        y, g3 = limiter(mix * dbg(G))
        L = integrated(y)
        print(f"master iter {it}: {G:+.2f} dB -> {L:.2f} LUFS, TP {true_peak(y):.2f} dBTP, max GR {-20 * np.log10(g3.min()):.2f} dB")
        if abs(L - TARGET_LUFS) < 0.03:
            break
        G += TARGET_LUFS - L

    assert y.shape == (2, N), y.shape
    info = {
        "id": sid, "seconds": sec, "knockAt": knock if has_knock else None, "twistAt": twistAt,
        "buttonAt": buttonAt, "sections": [round(float(v), 2) if v is not None else None for v in (reach0, scold0)],
        "lufs": float(integrated(y)), "tpt": float(true_peak(y)), "samples": int(N),
        "dialog": len(line_info), "lines": line_info, "voice": bool(dlg["lines"]), "warn": dlg["warn"],
    }
    return y, info


def main():
    args = sys.argv[1:]
    flags = {a for a in args if a.startswith("--")}
    rest = [a for a in args if not a.startswith("--")]
    if not rest:
        sys.exit("pakai: python templates/audio/studio_score.py <id-naskah> [--no-voice]")
    sid = rest[0]
    script = load_script(sid)
    y, info = score(script, no_voice="--no-voice" in flags)
    print(f"studio score '{sid}': {info['seconds']:.0f} s, {info['samples']} samples; knock {info['knockAt']}, twist {info['twistAt']}, "
          f"button {info['buttonAt']:.2f}; dialog {info['dialog']} baris; master {info['lufs']:.2f} LUFS, TP {info['tpt']:.2f} dBTP")
    for p in (os.path.join(ROOT, "public", "library", "audio", f"{sid}.wav"),
              os.path.join(ROOT, "out", "naskah", f"{sid}-score.wav")):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        write_wav(p, y)
        print(f"wrote {p}")


if __name__ == "__main__":
    main()
