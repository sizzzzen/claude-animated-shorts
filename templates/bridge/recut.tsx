// "The Bridge That Fell for a Song" — the 29.5 s recut (composition `BridgeRecut`).
//
// Same world, same authored shots, different film: the 67.5 s original is re-edited from its own source frames.
// A segment is a slice of the original timeline, `src` frames long, dissolved into the next one by `fade` frames.
// Rendering frame N of the recut maps to `src + (N - start)` of the original, so camera moves, marching phase,
// deck physics, crowd state and depth of field stay exactly as authored — nothing is regenerated, only re-timed.
//
// EDL (30 fps, source frames from templates/bridge/story.ts):
//   1  0:00  hook: wide 3/4 -> eye-level front row, the camera glide                  src    0- 77
//   2  0:02  town aerial, punch-in on the last push                                   src  140-249
//   3  0:05  MS of the laughing front row                                             src  540-641
//   4  0:08  whistler CU -> high wide over the column                                 src  655-754
//   5  0:11  chain close-up -> nervous faces                                          src  860-959
//   6  0:14  the anchor insert and the bolt snapping (the climax of the edit)         src  988-1059
//   7  0:16  collapse: aerial over the drop, then down to the water                   src 1062-1183
//   8  0:21  aftermath: dazed soldiers on the bank                                    src 1740-1785
//   9  0:22  golden hour, the rebuilt bridge swaying (big tonal dissolve)             src 1310-1397
//  10  0:24  tourists on the rebuilt bridge, crane out to the end                     src 1870-2009
//
// The recut keeps the world's own internal crossfades (story.ts `layersAt`) and adds a dissolve only at the joins,
// so the source's hard shots stay hard and the re-ordered ones blend. No audio is mixed here, same as the original.
import React from "react";
import { AbsoluteFill, Audio, staticFile, useCurrentFrame } from "remotion";
import { ShotView, useKit } from "./Bridge";
import { layersAt } from "./story";

/** a slice of the original film: [src, src + len) shown over `len` recut frames, dissolved in over `fade` */
type Seg = { src: number; len: number; fade: number };

const SEGMENTS: Seg[] = [
  { src: 0, len: 78, fade: 0 },
  { src: 140, len: 110, fade: 10 },
  { src: 540, len: 102, fade: 8 },
  { src: 655, len: 100, fade: 8 },
  { src: 860, len: 100, fade: 8 },
  { src: 988, len: 72, fade: 6 },
  { src: 1062, len: 122, fade: 6 },
  { src: 1740, len: 46, fade: 6 },
  { src: 1310, len: 88, fade: 10 },
  { src: 1870, len: 140, fade: 10 },
];

/** recut frame where each segment starts: the next one begins `fade` frames before the previous one ends */
const STARTS = SEGMENTS.reduce<number[]>((acc, s, i) => {
  acc.push(i === 0 ? 0 : acc[i - 1] + SEGMENTS[i - 1].len - s.fade);
  return acc;
}, []);

export const RECUT_FRAMES = STARTS[STARTS.length - 1] + SEGMENTS[SEGMENTS.length - 1].len;

export type PlanLayer = { id: number; src: number; alpha: number };

/**
 * Layers to draw at recut frame f. During a dissolve the outgoing segment stays opaque and the incoming one ramps
 * over it (CSS opacity), which is a true crossfade; the source's own crossfade layers are multiplied in.
 */
export const planAt = (f: number): PlanLayer[] => {
  const out: PlanLayer[] = [];
  for (let i = 0; i < SEGMENTS.length; i++) {
    const seg = SEGMENTS[i];
    const local = f - STARTS[i];
    if (local < 0 || local >= seg.len) continue;
    const src = seg.src + local;
    const w = seg.fade > 0 ? Math.min(1, (local + 1) / (seg.fade + 1)) : 1;
    for (const l of layersAt(src)) out.push({ id: l.id, src, alpha: l.alpha * w });
  }
  return out;
};

export const BridgeRecut: React.FC = () => {
  const f = useCurrentFrame();
  const kit = useKit();
  if (!kit) return null;
  return (
    <AbsoluteFill style={{ background: "#cfe3f2" }}>
      <Audio src={staticFile("bridge/recut_score.wav")} />
      {planAt(f).map((l, i) => (
        <ShotView key={`${i}-${l.id}`} id={l.id} f={l.src} kit={kit} alpha={l.alpha} />
      ))}
    </AbsoluteFill>
  );
};
