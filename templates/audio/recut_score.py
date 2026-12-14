# Soundtracks for the two edits of "The Bridge That Fell for a Song".
#
# Both edits are cuts of the original film's own frames, so both scores are cuts of the original's own score:
# `music.py` + `sfx.py` render the full 67.5 s bed once, then each EDL below re-cuts it. Because picture and sound
# share the 30 fps grid and the mix is 48 kHz, one frame is exactly 1600 samples: every slice is an integer copy, no
# resampling, no drift. Footfalls, chain groans, the bolt snapping, the splash and the hammer stabs stay on their
# picture. At each join the outgoing and incoming slices crossfade linearly over the segment's `fade` frames, the same
# span the picture dissolves over.
#
# Edits (mirror templates/bridge/recut.tsx and teaser.tsx!):
#   recut  - the 29.5 s re-edit, 886 f
#   teaser - the 15 s vertical teaser, 450 f
#
# The suite authored its effects against a voice stem these pictures do not have (both are music-led), so the SFX are
# lifted +9 dB to sit against the band instead of under a narrator. Each mix is mastered through the suite's own
# limiter to its house targets, -15 LUFS integrated and a -1.2 dBTP ceiling.
#
# Writes the WAV next to the video in out/bridge/ and a copy in public/bridge/ where the Remotion compositions read it
# through staticFile(). Run from anywhere:  python templates/audio/recut_score.py
import os
import sys
import tempfile
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from dsp import SR, dbg, integrated, true_peak, write_wav, fades  # noqa: E402
from mix import limiter, TARGET_LUFS  # noqa: E402
import music  # noqa: E402
import sfx  # noqa: E402

FPS = 30
SPF = SR // FPS  # 1600 samples per frame at 48 kHz, exact
CACHE = os.path.join(os.environ.get("REMOTION_TMP", tempfile.gettempdir()), "bridge_audio")
SFX_DB = 9.0  # lift the effects over the band (they were authored relative to the missing voice stem)

# (source frame, length, dissolve-in frames)
EDLS = {
    "recut": {
        "out": "bridge_recut_score.wav", "public": "recut_score.wav",
        "segments": [
            (0, 78, 0), (140, 110, 10), (540, 102, 8), (655, 100, 8), (860, 100, 8),
            (988, 72, 6), (1062, 122, 6), (1740, 46, 6), (1310, 88, 10), (1870, 140, 10),
        ],
    },
    "teaser": {
        "out": "bridge_teaser_score.wav", "public": "teaser_score.wav",
        "segments": [
            (0, 60, 0), (643, 75, 6), (871, 75, 6), (987, 96, 6), (1076, 75, 6), (1310, 101, 8),
        ],
    },
}


def timeline(segments):
    starts = []
    for i, (_, ln, fade) in enumerate(segments):
        starts.append(0 if i == 0 else starts[i - 1] + segments[i - 1][1] - fade)
    return starts, starts[-1] + segments[-1][1]


def ramp(fade: int) -> np.ndarray:
    """fade-in envelope in frames: frame 0 is the quietest, frame fade is unit gain."""
    return np.minimum(1.0, (np.arange(fade) + 1) / (fade + 1)) if fade > 0 else np.ones(1)


def recut(src: np.ndarray, segments, starts, total_frames: int) -> np.ndarray:
    """Cut a full-length stereo bed down to one EDL, one integer slice per segment."""
    n = total_frames * SPF
    out = np.zeros((2, n))
    for i, (s0, ln, fade) in enumerate(segments):
        a, b = starts[i] * SPF, (starts[i] + ln) * SPF
        x = src[:, s0 * SPF: s0 * SPF + (b - a)]
        gain = np.ones(ln)
        if fade:
            gain[:fade] *= ramp(fade)
        if i + 1 < len(segments):
            nf = segments[i + 1][2]
            if nf:  # this segment is still playing while the next one fades in
                gain[-nf:] *= 1.0 - ramp(nf)
        out[:, a:b] += x * np.repeat(gain, SPF)[None, :]
    return out


def source(name, gen):
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, name + ".npy")
    if os.path.exists(p):
        print(f"cache hit {name}")
        return np.load(p)
    print(f"rendering {name} ...")
    x = gen()
    np.save(p, np.asarray(x, np.float32))
    return np.asarray(x, np.float32)


def main():
    m_full = source("music_raw", lambda: music.render(music.build(), ref=-20.0)[0])
    s_full = source("sfx_raw", lambda: sfx.render(-20.0)[0])
    print(f"source music {m_full.shape[1] / SR:.3f} s, sfx {s_full.shape[1] / SR:.3f} s")

    for name, edl in EDLS.items():
        segments = edl["segments"]
        starts, total = timeline(segments)
        m = recut(m_full, segments, starts, total)
        s = recut(s_full, segments, starts, total)
        mix = m + dbg(SFX_DB) * s

        G = TARGET_LUFS - integrated(mix)
        for it in range(4):  # gain, then let the suite's limiter catch the snap/splash transients
            y, g3 = limiter(mix * dbg(G))
            L = integrated(y)
            print(f"[{name}] master iter {it}: {G:+.2f} dB -> {L:.2f} LUFS, "
                  f"TP {true_peak(y):.2f} dBTP, max GR {-20 * np.log10(g3.min()):.2f} dB")
            if abs(L - TARGET_LUFS) < 0.05:
                break
            G += TARGET_LUFS - L
        y = fades(y, 0.02, 0.45)

        print(f"[{name}] {total} f = {total / FPS:.3f} s, {y.shape[1]} samples; "
              f"music {integrated(m):.2f} LUFS, sfx {integrated(s):.2f} LUFS (+{SFX_DB:.1f} dB)")
        print(f"[{name}] master {G:+.2f} dB -> {integrated(y):.2f} LUFS, TP {true_peak(y):.2f} dBTP")
        for i, (s0, ln, fade) in enumerate(segments):
            print(f"  seg {i + 1:2d}  {starts[i] / FPS:6.2f}-{(starts[i] + ln) / FPS:6.2f} s  "
                  f"src {s0 / FPS:6.2f}-{(s0 + ln) / FPS:6.2f} s  dissolve {fade:2d} f")

        for d in ("..", "..", "out", "bridge", edl["out"]), ("..", "..", "public", "bridge", edl["public"]):
            p = os.path.normpath(os.path.join(HERE, *d))
            os.makedirs(os.path.dirname(p), exist_ok=True)
            write_wav(p, y)
            print(f"[{name}] wrote {p}")


if __name__ == "__main__":
    main()
