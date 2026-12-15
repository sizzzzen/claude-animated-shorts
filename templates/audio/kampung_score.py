# Original soundtrack for "Layang-layang di Sawah" (15.0 s, 450 f): a golden-hour gamelan-flavoured cue in D, 72 bpm.
# Suling (bamboo flute), bonang / kenong (bronze gong-chimes), kendang (hand drum), gong ageng, evening crickets, valley
# wind and the kite's line / whoosh -- every sound synthesized from templates/audio/dsp.py + instruments.py.
#
# Picture beats are the contract (mirror templates/kampung/story.ts BEATS!):
#   6.0  s  the boy starts backing up, string pays out -> kendang jog, bonang imbal begins, line zip
#   7.6  s  the kite lifts                            -> kempul, rising suling, first whoosh
#   9.4  s  it soars over the terraces                -> gong, full bonang, high suling
#   11.6 s  the boy laughs                            -> bronze giggle answer, kendang fill
#   12.4 s  crane reveal, kite over the valley        -> big gong, suling resolves to D
#   15.0 s  end (the picture cuts; the gong tail is faded inside the master)
#
# Mastered like the rest of the house: own limiter to -15.0 LUFS integrated / -1.2 dBTP ceiling.
# Writes out/bridge/kampung_score.wav and a copy in public/bridge/ read by the composition through staticFile().
# Run from anywhere:  python templates/audio/kampung_score.py
import os
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from dsp import (SR, ns, rng, pan, place, fades, integrated, true_peak, write_wav, make_ir, convolve_st,
                 hp, lp, bp, shape, phase, tt, modal, dbg, shelf)  # noqa: E402
from mix import limiter, TARGET_LUFS  # noqa: E402
import instruments as I  # noqa: E402

FPS = 30
FRAMES = 450
DUR = FRAMES / FPS  # 15.000 s
N = ns(DUR)
Q = 60.0 / 72.0     # 0.8333 s
E = Q / 2           # 0.4167 s
F = I.m2f
R = rng(2026)

BEATS = {"run": 6.0, "launch": 7.6, "soar": 9.4, "laugh": 11.6, "reveal": 12.4, "end": 15.0}

# D minor pentatonic, the colour most Javanese five-note writing lands on for Western ears: D F G A C
D2, A2, D3, F3, G3, A3, C4, D4, F4, G4, A4, C5, D5, F5, G5, A5, C6, D6, F6, G6, A6 = (
    38, 45, 50, 53, 55, 57, 60, 62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86, 89, 91, 93)

TR = {k: np.zeros((2, N)) for k in ("gong", "kenong", "bonang", "peking", "suling", "kendang", "drone", "amb", "foley")}
SEND = {"gong": 0.32, "kenong": 0.30, "bonang": 0.26, "peking": 0.24, "suling": 0.22, "kendang": 0.14,
        "drone": 0.10, "amb": 0.0, "foley": 0.06}
LEVEL = {"gong": -23.0, "kenong": -26.0, "bonang": -25.5, "peking": -30.0, "suling": -16.5, "kendang": -22.5,
         "drone": -30.0, "amb": -30.5, "foley": -27.0}


def add(name, x, t, p=0.0, g=1.0):
    place(TR[name], pan(x, p) if np.ndim(x) == 1 else x, t, g)


# ---------------------------------------------------------------- bronze
def bonang(f, vel=0.6, r=None, dur=2.3):
    """bronze gong-chime: a near-unison pair beats gently, high partials die first"""
    r = r or rng(0)
    modes = [(f * 1.0015, 0.8, 2.3), (f * 0.9985, 0.55, 2.1), (f * 2.02, 0.34, 1.0),
             (f * 2.94, 0.17, 0.5), (f * 4.12, 0.09, 0.24), (f * 5.45, 0.05, 0.13)]
    y = modal(dur, modes, r)
    t = tt(dur)
    y += hp(r.standard_normal(len(t)), 3400) * np.exp(-t / 0.0015) * 0.05 * vel
    return fades(y * vel, 0.0008, 0.2)


def kenong(f, vel=0.6, r=None, dur=3.4):
    """pot gong: fatter, lower and longer than the bonang"""
    r = r or rng(0)
    modes = [(f, 1.0, 3.4), (f * 1.006, 0.6, 3.0), (f * 1.51, 0.4, 1.9), (f * 2.01, 0.24, 1.1),
             (f * 2.72, 0.12, 0.5), (f * 3.9, 0.06, 0.24)]
    y = modal(dur, modes, r)
    t = tt(dur)
    y += lp(r.standard_normal(len(t)), 260, 2) * np.exp(-t / 0.05) * 0.25 * vel
    return fades(y * vel, 0.002, 0.3)


def gong(f, vel=1.0, r=None, dur=6.5):
    """gong ageng: low inharmonic modes, a slow bloom and a downward settle"""
    r = r or rng(0)
    modes = [(f, 1.0, 6.5), (f * 1.52, 0.42, 4.8), (f * 2.01, 0.28, 3.6),
             (f * 2.74, 0.15, 2.4), (f * 3.87, 0.08, 1.4), (f * 5.12, 0.04, 0.7)]
    y = modal(dur, modes, r, glide=-0.012, glide_tau=0.14)
    t = tt(dur)
    y += lp(r.standard_normal(len(t)), 200, 2) * np.exp(-t / 0.1) * 0.45 * vel
    y *= 1 - np.exp(-t / 0.035)
    return fades(y * vel, 0.004, 0.5)


# ---------------------------------------------------------------- drum
def kendang(f=150.0, vel=0.7, r=None, dur=0.45, slap=0.5, open_=False):
    """hand drum: a pitched head with a quick drop plus a skin slap"""
    r = r or rng(0)
    t = tt(dur)
    f0 = f * (1 + (0.42 if not open_ else 0.22) * np.exp(-t / 0.02))
    body = np.sin(phase(f0)) * np.exp(-t / (0.24 if open_ else 0.085))
    nz = bp(r.standard_normal(len(t)), 240, 3600, 1)
    skin = nz * np.exp(-t / (0.15 if open_ else 0.04))
    click = hp(r.standard_normal(len(t)), 2600) * np.exp(-t / 0.0015) * 0.2
    return fades((0.92 * body + slap * skin + click) * vel, 0.0005, 0.06)


# ---------------------------------------------------------------- air / insects
def whoosh(dur, r, lo=260.0, hi=2200.0, curve_=1.0):
    """band-limited noise whose centre sweeps lo -> hi with the given curve (a kite taking the air)"""
    n = ns(dur)
    u = np.arange(n) / SR
    nz = r.standard_normal(n)
    y = shape(nz, lambda T, Fq: np.exp(-0.5 * (np.log2(np.maximum(Fq, 20)[:, None] /
        np.interp(np.clip(T / dur, 0, 1) ** curve_ * dur, [0, dur], [lo, hi])[None, :]) / 0.55) ** 2), 1024, 256)
    env = np.sin(np.pi * np.clip(u / dur, 0, 1)) ** 1.4
    return y * env * 0.55


def cricket(t0, dur, r, f=4600.0, p=0.0):
    """a field cricket: bursts of fast wing pulses"""
    n = ns(dur)
    u = np.arange(n) / SR
    pulses = (0.5 + 0.5 * np.sin(2 * np.pi * 42 * u)) ** 5
    tone = np.sin(2 * np.pi * f * u + 0.4 * np.sin(2 * np.pi * 11 * u))
    env = np.minimum(1, u / 0.02) * np.minimum(1, (dur - u) / 0.08)
    return tone * pulses * env * 0.055


# ================================================================ music
# gong ageng at the top, the launch (a kempul answers), the soar and the reveal
add("gong", gong(F(D2), 0.9, R, dur=8.0), 0.0, 0.0)
add("gong", gong(F(D3), 0.42, R, dur=4.0), 7.6, -0.1)
add("gong", gong(F(D2), 0.7, R, dur=5.5), BEATS["soar"], 0.0)
add("gong", gong(F(D2), 1.0, R, dur=3.4), BEATS["reveal"], 0.0)
add("gong", gong(F(A2), 0.4, R, dur=2.6), 14.2, 0.08)

# kenong accents on the structural off-beats
for tm, m, p, v in ((2.5, D3, 0.2, 0.42), (5.0, A3, -0.2, 0.36), (10.0, G3, 0.15, 0.34),
                    (13.4, F3, -0.15, 0.3)):
    add("kenong", kenong(F(m), v, R), tm, p)

# opening bonang: sparse, breathing with the suling
for tm, m, p, v in ((0.0, D4, -0.3, 0.46), (0.83, A4, 0.35, 0.40), (1.67, F4, -0.2, 0.34),
                    (2.5, C5, 0.3, 0.4), (3.33, A4, -0.25, 0.34), (4.17, F4, 0.3, 0.3),
                    (5.0, G4, -0.2, 0.3), (5.83, D5, 0.3, 0.28)):
    add("bonang", bonang(F(m), v * R.uniform(0.94, 1.05), R), tm, p)

# interlocking bonang (imbal): low voice on the beat, high voice between
def imbal(t0, t1, step, lo, hi, vel, stem="bonang", dur=1.9, r=R):
    t = t0
    k = 0
    while t < t1:
        if k % 2 == 0:
            m, p = lo[(k // 2) % len(lo)], -0.32
        else:
            m, p = hi[((k - 1) // 2) % len(hi)], 0.34
        add(stem, bonang(F(m), vel * r.uniform(0.85, 1.12), r, dur=dur), t, p)
        t += step
        k += 1


imbal(6.0, 9.35, E * 0.75, [D4, F4, G4, A4], [D5, F5, G5, A5], 0.34)
imbal(9.45, 12.3, E * 0.5, [G4, A4, C5, A4], [G5, A5, C6, A5], 0.30)
# peking sparkle on the soar: the same interlock an octave up and thinner, very soft
imbal(9.5, 11.5, E * 0.5, [D5, F5, G5, A5], [D6, F6, G6, A6], 0.12, stem="peking", dur=1.15)
# the laugh: a quick bronze giggle
for k, (dt, m) in enumerate(((0.0, D6), (0.11, F6), (0.22, D6), (0.34, A5))):
    add("bonang", bonang(F(m), 0.36 - 0.03 * k, R, dur=1.4), BEATS["laugh"] + dt, 0.25 - 0.12 * k)
# and the reveal settles: four slow notes into the final gong ring
for dt, m, p, v in ((0.0, D4, -0.2, 0.4), (0.55, A4, 0.25, 0.32), (1.15, F4, -0.2, 0.3),
                    (1.75, C5, 0.25, 0.26), (2.35, D5, 0.0, 0.22)):
    add("bonang", bonang(F(m), v, R, dur=3.0), BEATS["reveal"] + dt, p)

# suling: four breathy phrases, the last resolving to D as the kite hangs over the valley
PH1 = [(0.95, 0.55, D4, 0.62), (1.55, 0.42, F4, 0.58), (2.0, 0.5, G4, 0.6), (2.55, 0.85, A4, 0.68),
       (3.45, 1.0, C5, 0.74), (4.5, 0.4, A4, 0.56), (4.95, 0.5, G4, 0.54), (5.45, 0.55, F4, 0.5)]
PH2 = [(6.08, 0.3, A4, 0.6), (6.42, 0.28, C5, 0.64), (6.75, 0.3, D5, 0.68), (7.1, 0.4, F5, 0.72),
       (7.62, 0.5, G5, 0.78), (8.15, 0.6, A5, 0.82), (8.32, 0.09, C6, 0.42), (8.75, 0.55, G5, 0.72),
       (9.2, 0.35, F5, 0.62)]
PH3 = [(9.55, 0.6, A5, 0.86), (10.15, 0.5, G5, 0.76), (10.6, 0.5, F5, 0.72), (11.05, 0.55, D5, 0.74)]
PH4 = [(12.42, 0.5, C5, 0.8), (12.88, 0.45, A4, 0.72), (13.35, 0.5, G4, 0.66), (13.9, 0.55, F4, 0.6),
       (14.45, 1.2, D4, 0.64)]

for ph, jit in ((PH1, 0.008), (PH2, 0.006), (PH3, 0.006), (PH4, 0.009)):
    t0, y = I.whistle(ph, R, jit=jit, vib_rate=4.8, vib_depth=19.0, breath=0.16, bright=0.08, scoop=-34.0)
    add("suling", y, t0, 0.02, 1.0)

# kendang: a light jog at the run, busier as the kite climbs, a fill into the laugh
add("kendang", kendang(120, 0.8, R, dur=0.5, open_=True), 6.0, 0.0)
for k in range(6):
    t = 6.35 + 0.28 * k
    add("kendang", kendang(300 if k % 2 else 175, 0.42 if k % 2 else 0.55, R), t, -0.08 + 0.16 * (k % 2))
add("kendang", kendang(120, 0.7, R, dur=0.5, open_=True), 7.15, 0.0)
for k in range(6):
    t = 7.6 + 0.29 * k
    add("kendang", kendang(310 if k % 2 else 165, 0.46 if k % 2 else 0.58, R), t, 0.12 - 0.24 * (k % 2))
for k in range(8):
    t = 9.45 + 0.25 * k
    add("kendang", kendang(330 if k % 2 else 150, 0.4 if k % 2 else 0.6, R), t, -0.1 + 0.2 * (k % 2))
# fill into the laugh: accelerating tak-tak-tak
t = 11.05
step = 0.12
while t < BEATS["laugh"]:
    add("kendang", kendang(360, 0.36 + 0.3 * (t - 11.05), R, dur=0.3), t, 0.18)
    t += step
    step *= 0.92
add("kendang", kendang(110, 0.9, R, dur=0.6, open_=True), 12.4, 0.0)

# a quiet drone under it all (root + fifth, no thirds) for cinematic warmth
add("drone", I.pad([F(D3), F(A3), F(D2)], 14.6, 0.12, R, att=1.4, rel=1.4, warm=420.0, detune=5.0), 0.0, 0.0, 1.0)

# ================================================================ air, insects, foley
tt_ = np.arange(N) / SR
wind = lp(R.standard_normal(N), 650, 2) + 0.4 * lp(R.standard_normal(N), 240, 2)
wind = hp(wind, 45, 2) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.09 * tt_ + 0.4) ** 2)
add("amb", wind, 0.0, 0.0, 1.0)

for k, (t0, dur, p, f) in enumerate(((0.4, 0.55, -0.5, 4700), (0.75, 0.4, -0.45, 4950), (2.2, 0.5, 0.5, 4400),
                                    (3.1, 0.45, -0.35, 5100), (4.6, 0.55, 0.45, 4600), (10.2, 0.5, -0.5, 4800),
                                    (13.2, 0.6, 0.5, 4500), (13.7, 0.5, -0.4, 5000), (14.3, 0.7, 0.3, 4650))):
    add("amb", cricket(t0, dur, R, f=f), t0, p, 1.0)

# the string pays out: a quick zip as the boy backs up
zip_n = int(0.22 * SR)
zu = np.arange(zip_n) / SR
z = hp(R.standard_normal(zip_n), 1800, 2) * np.sin(np.pi * zu / 0.22) ** 2
add("foley", z, BEATS["run"], -0.1, 0.5)
# the kite takes the air: two rising whooshes, one soft one at the reveal
add("foley", whoosh(1.05, R, 300, 2600, 0.7), 7.55, 0.15, 0.9)
add("foley", whoosh(1.5, R, 500, 3800, 0.9), 9.35, 0.1, 0.7)
add("foley", whoosh(1.1, R, 260, 1800, 0.6), 12.35, -0.05, 0.5)

# soft footfalls on the dry bund while he backs up (1.35 steps/s cycle, two steps per cycle)
for k in range(9):
    t = 6.12 + 0.37 * k
    n = int(0.1 * SR)
    u = np.arange(n) / SR
    step = bp(R.standard_normal(n), 180, 1500, 2) * np.exp(-u / 0.018)
    add("foley", step, t, (-0.15 if k % 2 else 0.1), 0.5)

# ================================================================ mix
dry = np.zeros((2, N))
wet = np.zeros((2, N))
for k, x in TR.items():
    if not np.any(x):
        continue
    active = np.flatnonzero(np.abs(x).max(0) > 1e-4)
    span = x[:, active[0]: active[-1] + 1] if len(active) else x
    L = integrated(span)
    g = dbg(LEVEL[k] - L)
    x = x * g
    dry += x
    wet += SEND[k] * x
    print(f"  {k:9s} active {active[0] / SR:5.2f}-{active[-1] / SR:5.2f} s  {L:6.1f} LUFS -> {LEVEL[k]:6.1f}  gain {20 * np.log10(g):+5.1f} dB")

hall = make_ir(1.7, 17, pre=0.03, hf=1.35)
mix = dry + 0.7 * convolve_st(wet.mean(0), hall)
mix = hp(mix, 28, 2)
mix = shelf(mix, 3500, 2.0, "high")
mix = mix / max(1e-9, np.abs(mix).max()) * dbg(-6 / 20)
mix = fades(mix, 0.02, 0.65)

G = TARGET_LUFS - integrated(mix)
for it in range(5):
    y, g3 = limiter(mix * dbg(G))
    L = integrated(y)
    print(f"master iter {it}: {G:+.2f} dB -> {L:.2f} LUFS, TP {true_peak(y):.2f} dBTP, max GR {-20 * np.log10(g3.min()):.2f} dB")
    if abs(L - TARGET_LUFS) < 0.03:
        break
    G += TARGET_LUFS - L

assert y.shape == (2, N), y.shape
print(f"kampung score: {FRAMES} f = {DUR:.3f} s, {N} samples; master {integrated(y):.2f} LUFS, TP {true_peak(y):.2f} dBTP")

for d in (("..", "..", "out", "bridge", "kampung_score.wav"), ("..", "..", "public", "bridge", "kampung_score.wav")):
    p = os.path.normpath(os.path.join(HERE, *d))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    write_wav(p, y)
    print(f"wrote {p}")
