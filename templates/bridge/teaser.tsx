// "The Bridge That Fell for a Song" — 15 s vertical teaser (composition `BridgeTeaser`).
//
// Same world, same authored shots, cut for social: the hook, the whistler, the chain, the bolt and the snap, the
// collapse, then the golden-hour rebuilt bridge. Source-frame mapping like `recut.tsx`, so every camera move, footfall
// and physics beat is exactly as authored. The score is the original's, re-timed through this same EDL by
// `templates/audio/recut_score.py` and embedded below (a render needs no separate mux step).
//
// EDL (30 fps, source frames from `story.ts`, 450 f = 15.00 s):
//   1  0.0 s  hook: wide 3/4, the camera starts its glide                                    src    0- 59
//   2  1.8 s  whistler close-up                                                              src  643-717
//   3  4.1 s  chain close-up, the nervous faces                                              src  871-945
//   4  6.4 s  the anchor insert and the bolt snapping                                        src  987-1082
//   5  9.4 s  collapse: aerial over the drop, down to the water                              src 1076-1150
//   6 11.6 s  golden hour, the rebuilt bridge swaying                                        src 1310-1410
import React from "react";
import { AbsoluteFill, Audio, staticFile, useCurrentFrame } from "remotion";
import { ShotView, useKit } from "./Bridge";
import { layersAt } from "./story";

type Seg = { src: number; len: number; fade: number };

const SEGMENTS: Seg[] = [
  { src: 0, len: 60, fade: 0 },
  { src: 643, len: 75, fade: 6 },
  { src: 871, len: 75, fade: 6 },
  { src: 987, len: 96, fade: 6 },
  { src: 1076, len: 75, fade: 6 },
  { src: 1310, len: 101, fade: 8 },
];

const STARTS = SEGMENTS.reduce<number[]>((acc, s, i) => {
  acc.push(i === 0 ? 0 : acc[i - 1] + SEGMENTS[i - 1].len - s.fade);
  return acc;
}, []);

export const TEASER_FRAMES = STARTS[STARTS.length - 1] + SEGMENTS[SEGMENTS.length - 1].len; // 450

export type PlanLayer = { id: number; src: number; alpha: number };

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

export const BridgeTeaser: React.FC = () => {
  const f = useCurrentFrame();
  const kit = useKit();
  if (!kit) return null;
  return (
    <AbsoluteFill style={{ background: "#cfe3f2" }}>
      <Audio src={staticFile("bridge/teaser_score.wav")} />
      {planAt(f).map((l, i) => (
        <ShotView key={`${i}-${l.id}`} id={l.id} f={l.src} kit={kit} alpha={l.alpha} />
      ))}
    </AbsoluteFill>
  );
};
