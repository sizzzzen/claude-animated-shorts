# Original soundtrack for "The First Whistle" (11.0 s, 330 f): a small music-box waltz in Bb, 84 bpm, with the kid's
# first whistle arriving exactly on BEATS.whistle (6.65 s) and resolving on the tonic as the camera cranes over the
# bridge. Everything is synthesized here from templates/audio/instruments.py, the same suite the bridge film uses.
#
# The picture beats are the contract (mirror templates/whistle/story.ts BEATS!):
#   3.05 / 3.85 / 4.65 s  three tries -> three air puffs (and the music steps back to leave them room)
#   6.65 s                the first note -> the whistle phrase enters
#   8.35 s                the kid beams   -> a glock "giggle" answer
#   9.2 - 11.0 s          crane reveal   -> the phrase resolves and rings out
#
# Mastered like the rest of the house: the suite's limiter to -15.0 LUFS integrated / -1.2 dBTP ceiling.
# Writes out/bridge/whistle_score.wav and a copy in public/bridge/ read by the composition through staticFile().
# Run from anywhere:  python templates/audio/whistle_score.py
import os
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from dsp import SR, ns, rng, pan, place, fades, integrated, true_peak, write_wav, make_ir, convolve_st, hp, lp, bp, dbg  # noqa: E402
from mix import limiter, TARGET_LUFS  # noqa: E402
import instruments as I  # noqa: E402

FPS = 30
FRAMES = 330
DUR = FRAMES / FPS  # 11.000 s
N = ns(DUR)
Q = 60.0 / 84.0  # waltz quarter note
BAR = 3 * Q
F = I.m2f
R = rng(2026)

BEATS = {"try0": 3.05, "try1": 3.85, "try2": 4.65, "whistle": 6.65, "laugh": 8.35}

# bar: (bass root, chord tones for the pad, music-box arpeggio) - Bb | F | Gm | Eb | Bb
BARS = [
    (46, [58, 62, 65], [70, 74, 77, 82, 77, 74]),
    (41, [53, 57, 60], [65, 69, 72, 77, 72, 69]),
    (43, [55, 58, 62], [67, 70, 74, 79, 74, 70]),
    (39, [51, 55, 58], [63, 67, 70, 75, 70, 67]),
    (46, [58, 62, 65], [70, 74, 77, 82]),
]
ARP_V = [0.30, 0.19, 0.23, 0.19, 0.26, 0.19]

TR = {k: np.zeros((2, N)) for k in ("musicbox", "glock", "pluck", "pad", "whistle", "amb", "foley")}
SEND = {"musicbox": 0.18, "glock": 0.22, "pluck": 0.10, "pad": 0.26, "whistle": 0.12, "amb": 0.0, "foley": 0.05}
LEVEL = {"musicbox": -22.0, "glock": -26.0, "pluck": -24.0, "pad": -26.0, "whistle": -17.0, "amb": -30.0, "foley": -25.0}


def add(name, x, t, p=0.0, g=1.0):
    place(TR[name], pan(x, p) if np.ndim(x) == 1 else x, t, g)


# ---------------- music ----------------
def bar_t(b):
    return b * BAR


for b, (root, triad, arp) in enumerate(BARS):
    t0 = bar_t(b)
    last = b == len(BARS) - 1
    # music box: waltz eighths, the last bar lets the tonic ring instead of running on
    for k, m in enumerate(arp):
        tk = t0 + k * Q / 2
        if tk >= DUR - 0.35:
            break
        v = ARP_V[k] * (0.85 if last else 1.0) * R.uniform(0.94, 1.04)
        add("musicbox", I.musicbox(F(m), v, R), tk, (-0.45 if k % 2 else 0.4), 0.9)
    # warm pad holds the harmony; the bass plucks the root on the downbeat
    if not last:
        add("pad", I.pad([F(m) for m in [root + 12] + triad], BAR + 0.4, 0.16, R, att=0.55, rel=0.7, warm=800.0), t0, 0.0)
        add("pluck", I.pluck(F(root), 0.42, R, dur=1.35, bright=0.38), t0, -0.1)
        add("pluck", I.pluck(F(root + 7), 0.24, R, dur=0.9, bright=0.45), t0 + Q, -0.1)
    else:
        add("pad", I.pad([F(m) for m in [root + 12] + triad], 2.0, 0.15, R, att=0.4, rel=0.9, warm=800.0), t0, 0.0)
        add("pluck", I.pluck(F(root), 0.40, R, dur=1.6, bright=0.38), t0, -0.1)

# glock: two downbeat sparkles early, then the "giggle" answer on the laugh beat
for tm, m, p, v in ((0.0, 82, 0.5, 0.30), (BAR, 77, -0.35, 0.22),
                    (BEATS["laugh"], 82, 0.25, 0.26), (BEATS["laugh"] + 0.11, 84, 0.3, 0.22),
                    (BEATS["laugh"] + 0.22, 82, 0.25, 0.18)):
    add("glock", I.glock(F(m), v * R.uniform(0.95, 1.05), R), tm, p)

# the kid's whistle: a little rising question, answered by a phrase that lands on Bb as the crane reveals the bridge
PHRASE = [
    (BEATS["whistle"], 0.26, 74, 0.85), (BEATS["whistle"] + 0.29, 0.22, 77, 0.80),
    (BEATS["whistle"] + 0.53, 0.42, 79, 0.88), (BEATS["whistle"] + 1.03, 0.20, 77, 0.72),
    (BEATS["whistle"] + 1.27, 0.30, 74, 0.78),
    (9.55, 0.26, 70, 0.82), (9.84, 0.22, 74, 0.86), (10.08, 0.28, 77, 0.90), (10.40, 0.58, 82, 0.95),
]
t0, y = I.whistle(PHRASE, R, jit=0.007, vib_rate=5.6, vib_depth=17.0, breath=0.045, bright=0.04)
add("whistle", y, t0, 0.0, 1.0)

# ---------------- foley + air ----------------
tt = np.arange(N) / SR
air = lp(R.normal(0, 1, N), 900, 2) + 0.5 * lp(R.normal(0, 1, N), 300, 2)
air = hp(air, 50, 2) * (1 + 0.16 * np.sin(2 * np.pi * 0.13 * tt) + 0.07 * np.sin(2 * np.pi * 0.31 * tt + 1))
add("amb", air, 0.0, 0.0)


def chirp(t0: float, p: float):
    n = int(0.18 * SR)
    u = np.arange(n) / SR
    f = 2900 + 700 * np.sin(np.pi * u / 0.18)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.sin(np.pi * u / 0.18) ** 2
    add("amb", y, t0, p, 0.22)


chirp(1.15, -0.45)
chirp(9.72, 0.5)

# footsteps on the bank while the pair settles (shot 1)
for k in range(8):
    n = int(0.14 * SR)
    u = np.arange(n) / SR
    step = bp(R.normal(0, 1, n), 200, 1700, 2) * np.exp(-u / 0.032)
    add("foley", step, 0.10 + 0.34 * k, (-0.35 if k % 2 else 0.18), 0.42)

# the three tries: air, not sound yet - keep them soft and dry
for key in ("try0", "try1", "try2"):
    n = int(0.22 * SR)
    u = np.arange(n) / SR
    puff = bp(R.normal(0, 1, n), 700, 4200, 2) * np.minimum(1, u / 0.02) * np.exp(-u / 0.06)
    add("foley", puff, BEATS[key], 0.12, 0.6)

# ---------------- mix ----------------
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

hall = make_ir(1.35, 9, pre=0.02, hf=1.3)
mix = dry + 0.6 * convolve_st(wet.mean(0), hall)
mix = hp(mix, 30, 2)
mix = mix / max(1e-9, np.abs(mix).max()) * 10 ** (-6 / 20)  # headroom before the limiter

G = TARGET_LUFS - integrated(mix)
for it in range(4):
    y, g3 = limiter(mix * dbg(G))
    L = integrated(y)
    print(f"master iter {it}: {G:+.2f} dB -> {L:.2f} LUFS, TP {true_peak(y):.2f} dBTP, max GR {-20 * np.log10(g3.min()):.2f} dB")
    if abs(L - TARGET_LUFS) < 0.05:
        break
    G += TARGET_LUFS - L
y = fades(y, 0.02, 0.5)

assert y.shape == (2, N), y.shape
print(f"whistle score: {FRAMES} f = {DUR:.3f} s, {N} samples; master {integrated(y):.2f} LUFS, TP {true_peak(y):.2f} dBTP")

for d in (("..", "..", "out", "bridge", "whistle_score.wav"), ("..", "..", "public", "bridge", "whistle_score.wav")):
    p = os.path.normpath(os.path.join(HERE, *d))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    write_wav(p, y)
    print(f"wrote {p}")
