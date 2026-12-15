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
# Mastered like the rest of the house: own limiter to -15.0 LUFS integrated / -1.2 dBTP ceiling, exact film length.
# Writes public/library/audio/<id>.wav (read by StudioFilm through staticFile) and out/naskah/<id>-score.wav.
# Run:  python templates/audio/studio_score.py <script-id>
import json
import os
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

from dsp import (SR, TAU, ns, rng, pan, place, fades, integrated, true_peak, write_wav, make_ir, convolve_st,
                 hp, phase, tt, modal, dbg, shelf)  # noqa: E402
from mix import limiter, TARGET_LUFS  # noqa: E402
import instruments as I  # noqa: E402
import sfx_gen as S  # noqa: E402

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


# ---------------------------------------------------------------- score
def score(script):
    sid = script.get("id", "studio")
    sec = float(script["seconds"])
    if sec not in (12.0, 15.0, 18.0):
        sec = 15.0
    N = ns(sec)
    shot = sec / 3.0
    R = rng(20260 + int(sec))
    cast = script.get("cast", [])
    acts = [[acts_of(c, si) for c in cast] for si in range(3)]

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
    mix = dry + 0.62 * convolve_st(wet.mean(0), hall)
    mix = hp(mix, 30, 2)
    mix = shelf(mix, 3500, 1.6, "high")
    mix = mix / max(1e-9, np.abs(mix).max()) * dbg(-6 / 20)
    mix = fades(mix, 0.015, 0.42)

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
    }
    return y, info


def main():
    if len(sys.argv) < 2:
        sys.exit("pakai: python templates/audio/studio_score.py <id-naskah>")
    sid = sys.argv[1]
    script = load_script(sid)
    y, info = score(script)
    print(f"studio score '{sid}': {info['seconds']:.0f} s, {info['samples']} samples; knock {info['knockAt']}, twist {info['twistAt']}, "
          f"button {info['buttonAt']:.2f}; master {info['lufs']:.2f} LUFS, TP {info['tpt']:.2f} dBTP")
    for p in (os.path.join(ROOT, "public", "library", "audio", f"{sid}.wav"),
              os.path.join(ROOT, "out", "naskah", f"{sid}-score.wav")):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        write_wav(p, y)
        print(f"wrote {p}")


if __name__ == "__main__":
    main()
