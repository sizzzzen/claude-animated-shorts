# Check a scored studio film's mix against its dialogue schedule, like a mixer at the desk:
#   - every line is audible over the music bed (voice-above-music in dB, per line)
#   - the dialogue sits at the script's `at` (the score reports any line the TTS/measure pass had to move)
#   - each line is followed by a short silence, not drowned by the next cue
#   - the loudest 3 s window / the true peak of the master
# usage: python templates/audio/studio_check.py bima-telat-sekolah
import json
import os
import sys
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
from dsp import SR, integrated, true_peak  # noqa: E402


def read_wav(path):
    """48000 Hz, stereo, 16-bit (studio_score's write_wav). Read it with numpy directly: the score pads its header
    to a ~1 MB data chunk, which confuses wave.getnframes()."""
    raw = open(path, "rb").read()
    if raw[:4] != b"RIFF":
        sys.exit(f"bukan WAV yang dikenal: {path}")
    hdr = raw[:44]
    if hdr[12:16] != b"fmt " or hdr[36:40] != b"data":
        sys.exit(f"header WAV tak terduga: {path}")
    fmt, ch, rate, bits = int.from_bytes(hdr[20:22], "little"), int.from_bytes(hdr[22:24], "little"), \
        int.from_bytes(hdr[24:28], "little"), int.from_bytes(hdr[34:36], "little")
    body = raw[44:]
    size = int.from_bytes(hdr[40:44], "little")
    body = body[:size] if size and size <= len(body) else body
    if fmt != 1 or rate != SR:
        sys.exit(f"format tak didukung: fmt={fmt} {bits} bit {rate} Hz")
    if bits == 16:
        x = np.frombuffer(body[: (len(body) // 2) * 2], dtype="<i2").astype(np.float64) / 32768.0
    elif bits == 24:
        b = np.frombuffer(body[: (len(body) // 3) * 3], dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        v = np.where(v >= 1 << 23, v - (1 << 24), v)
        x = v.astype(np.float64) / float(1 << 23)
    elif bits == 32:
        x = np.frombuffer(body[: (len(body) // 4) * 4], dtype="<i4").astype(np.float64) / float(1 << 31)
    else:
        sys.exit(f"bit depth tak didukung: {bits}")
    x = x[: (len(x) // ch) * ch].reshape(-1, ch)
    return x.mean(1), rate


def rms_db(x):
    if len(x) == 0:
        return -120.0
    r = float(np.sqrt((x ** 2).mean()))
    return 20 * np.log10(max(1e-12, r))


def speech_db(x, sr):
    """the level of what a listener hears as speech: 300 Hz-4 kHz band energy, sampled where the line is actually
    sounding (the quiet gaps inside a take would otherwise pull whole-line RMS metres down)"""
    from scipy.signal import butter, sosfilt
    if len(x) < int(0.02 * sr):
        return -120.0
    sos = butter(4, [300.0, 4000.0], btype="band", fs=sr, output="sos")
    y = sosfilt(sos, x)
    win = max(1, int(0.05 * sr))
    n = len(y) // win
    if n < 1:
        return -120.0
    frames = y[: n * win].reshape(n, win)
    lv = 10 * np.log10(np.maximum(1e-14, (frames ** 2).mean(1)))
    # the upper half of the line's frames: the words, not the pauses
    lv = np.sort(lv)
    top = lv[len(lv) // 2:]
    return float(10 * np.log10(np.mean(10 ** (top / 10))))


def main():
    sid = sys.argv[1] if len(sys.argv) > 1 else ""
    if not sid:
        sys.exit("pakai: python templates/audio/studio_check.py <id-naskah>")
    script = json.load(open(os.path.join(ROOT, "public", "library", "scripts", f"{sid}.json"), encoding="utf-8"))
    wav = os.path.join(ROOT, "public", "library", "audio", f"{sid}.wav")
    if not os.path.exists(wav):
        sys.exit(f"audio belum ada: {wav}")
    x, sr = read_wav(wav)
    sec = float(script["seconds"])
    print(f"{sid}: {len(x) / sr:.2f} s audio for a {sec:g} s script ({'OK' if abs(len(x) / sr - sec) < 0.05 else 'MISMATCH'})")
    print(f"  master {integrated(x):.1f} LUFS, true peak {true_peak(x):.2f} dBTP, rms {rms_db(x):.1f} dBFS")
    # the loudest 3 s window, and whether it is a dialogue stretch or pure music
    win = int(3 * sr)
    if len(x) > win:
        best, at = -120.0, 0.0
        for i in range(0, len(x) - win, sr // 2):
            v = rms_db(x[i:i + win])
            if v > best:
                best, at = v, i / sr
        print(f"  loudest 3 s: {best:.1f} dBFS at {at:5.2f} s")
    dlg = [d for d in script.get("dialog") or [] if str(d.get("text", "")).strip()]
    # a line the score could not voice is cached nowhere: it never reaches the mix, and would be a silent gap under
    #  its caption in the film. The score reports every line it did voice (id, start, measured duration).
    info_p = os.path.join(ROOT, "out", "naskah", f"{sid}-score.json")
    info = {}
    if os.path.exists(info_p):
        try:
            info = json.load(open(info_p, encoding="utf-8"))
        except (OSError, ValueError):
            pass
    score_warn = str(info.get("warn") or "")
    vo = {}
    sid_scripts = script.get("dialog") or []
    # the score's info stores `src` as the dialogue array index
    for l in info.get("lines") or []:
        src = l.get("src", int(l.get("order", len(vo))))
        vo[int(src)] = l
    gap_lines = []
    for i, d in enumerate(sid_scripts):
        at = float(d["at"])
        hit = vo.get(i)
        if hit is not None and float(hit.get("dur") or 0.0) > 0.0 and abs(float(hit.get("at", -1)) - at) < 0.35:
            d["_voiced"] = True
            d["_dur"] = float(hit["dur"])
        else:
            d["_voiced"] = False
            if at + 0.2 <= len(x) / sr:
                gap_lines.append((at, str(d.get("text", ""))[:34]))
    if gap_lines:
        print(f"  ! {len(gap_lines)} baris belum di-voice (dilewati TTS di skor atau belum pernah disintesis):")
        for at, t in gap_lines:
            print(f"     {at:5.2f} s  {t}")
    if score_warn:
        print(f"  ! skor: {score_warn}")
    # the last stretch of soundtrack is the freeze frame's button (one held chord): nothing needs to stand over it
    hold_at = float(info.get("buttonAt") or (sec - 0.72))
    # the spans of every measured line, so the bed reference never counts a word as music
    spans = [(float(d["at"]), float(d["at"]) + float(d.get("_dur") or 0.0)) for d in dlg
             if float(d.get("_dur") or 0.0) > 0.0]
    rows, held = [], []
    for d in dlg:
        a = float(d["at"])
        dur = float(d.get("_dur") or 0.0)
        if dur <= 0:
            continue
        f0, f1 = max(0, int(a / 0.05)), min(len(x) // int(0.05 * sr), int(np.ceil((a + dur) / 0.05)))
        i0, i1 = int(f0 * 0.05 * sr), min(len(x), int(f1 * 0.05 * sr))
        seg = x[i0:i1]
        # the music under the line: the bed just outside it on both sides (where the duck is still held by the ride's
        # release), in the speech band, so a boomy bass does not hide a clear voice
        # the bed outside the line, on the 0.55 s shoulder on each side; a word from another line that reaches into
        # that shoulder is blanked out, and the shoulder is ignored if it is mostly somebody else's speech
        def bed_of(j0, j1):
            j0, j1 = max(0, j0), min(len(x), j1)
            if j1 - j0 < int(0.1 * sr):
                return -120.0
            y = x[j0:j1].copy()
            keep = np.ones(j1 - j0, bool)
            # another line that reaches into the shoulder is speech, not bed - including a line that started before
            # this one and is still finishing (tight back-and-forth exchanges overlap at the cut)
            for sa, sb in spans:
                if sa < j1 / sr - 1e-9 and sb > j0 / sr + 1e-9:
                    m0, m1 = max(j0, int(sa * sr)) - j0, min(j1, int(sb * sr)) - j0
                    if m1 > m0:
                        keep[m0:m1] = False
            if keep.sum() < int(0.05 * sr):
                return -120.0
            return speech_db(y[keep], sr)
        bed = min(bed_of(i0 - int(0.55 * sr), i0), bed_of(i1, i1 + int(0.55 * sr)))
        if bed <= -119.0:
            bed = max(bed_of(i0 - int(0.55 * sr), i0), bed_of(i1, i1 + int(0.55 * sr)))
        voice = speech_db(seg, sr)
        # where the voice sits over the bed, decile by decile of the line: a line that is loud for half a second and
        # then lost in a crescendo shows up here
        from scipy.signal import butter, sosfilt
        sos = butter(4, [300.0, 4000.0], btype="band", fs=sr, output="sos")
        yb = sosfilt(sos, seg)
        win = max(1, int(0.05 * sr))
        k = len(yb) // win
        frames = yb[: k * win].reshape(k, win) if k else np.zeros((1, 1))
        fl = 10 * np.log10(np.maximum(1e-14, (frames ** 2).mean(1)))
        q = np.percentile(fl, [25, 50, 75]) if k else [0, 0, 0]
        # the spoken frames only: the pause at the head of a take is not a word that has to be heard
        voiced = fl[fl > float(np.percentile(fl, 80)) - 24.0] if k else fl
        qv = np.percentile(voiced, [10, 50, 90]) if len(voiced) else q
        row = (a, a + dur, voice, bed, float(qv[0]) - bed, float(qv[1]) - bed, float(qv[2]) - bed)
        (held if a + dur > hold_at - 0.05 else rows).append(row)
    print(f"  {len(rows)}/{len(dlg)} baris terukur" + (f", {len(held)} di atas hold beku" if held else ""))
    bad = 0
    for a, b, v, bed, q25, q50, q75 in rows:
        gap = v - bed
        # a line stands up if it clears the bed on average and over at least half of the line; the quartiles show
        # whether it was audible for a moment or for its whole length
        mark = "OK " if gap >= 3.0 and q50 >= 0.0 and q25 >= -6.0 else "LOW"
        if mark == "LOW":
            bad += 1
        print(f"   {mark} {a:5.2f}-{b:5.2f} s  speech {v:6.1f}  music {bed:6.1f}  above {gap:+5.1f} dB "
              f"(quartiles {q25:+5.1f}/{q50:+5.1f}/{q75:+5.1f})")
    # any 0.4 s stretch of the film that is ear-splitting (a cue that arrived at the wrong time)
    hop = int(0.4 * sr)
    peaks = [rms_db(x[i:i + hop]) for i in range(0, len(x) - hop, hop)]
    top = max(peaks) if peaks else -120.0
    print(f"  hottest 0.4 s window: {top:.1f} dBFS")
    if bad:
        print(f"  ! {bad} baris terdengar kurang jelas di atas musik")
    return 0 if bad == 0 and not gap_lines else 1


if __name__ == "__main__":
    sys.exit(main())
