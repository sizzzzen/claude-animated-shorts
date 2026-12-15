// "The First Whistle": an 11 s story authored as a template for future shorts.
//
// A kid stands on the river bank at golden hour with a parent, tries three times to whistle and only puffs air,
// then finally gets a note out and the note drifts up over the bridge. Four shots, same renderer and cast library
// as "The Bridge That Fell for a Song"; only this file (timeline + camera + lens) and cast.ts (blocking) are
// story-specific.
//
// EDL (30 fps, 330 f = 11.0 s):
//   1   0.0- 2.8 s  wide, the pair on the bank, bridge and town behind them
//   2   2.8- 6.2 s  medium: the kid tries to whistle, three puffs of air
//   3   6.2- 9.2 s  close: the first note comes out, floats up; the kid beams
//   4   9.2-11.0 s  crane up and back over the bank, bridge and town revealed

export const FPS = 30;
export const TOTAL = 330;
export const D0 = 6.0; // bank top + deck height (m)
export const HALF = 27; // towers at z = +-27, span 54 m

export type V3 = [number, number, number];
export type Vec3 = V3;

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (x: number) => { const u = clamp01(x); return u * u * (3 - 2 * u); };

// ---- places the renderer builds (kept from the engine contract) ----
export const FILES = [-1.65, -0.55, 0.55, 1.65];
export const ROW_GAP = 1.3;
export const COUNT = 74;
export const PARK: V3 = [70, D0, -75]; // the town park (swing set) still exists in the set
export const ANCHOR: V3 = [-2.7, D0 + 0.62, -37]; // bridge anchorage (built by world.ts)
export const SNAP = 1e6; // this story never collapses the bridge: physics stay quiet
export const DROP0 = 1e6, DROP1 = 1e6, DROP_H = 6.6;
export const marchPhase = (tau: number) => ((tau % 1) + 1) % 1;
export const amp = (_tau: number) => 0;
export const stomp = (_tau: number) => 1;
export const front = (_tau: number) => 26;
export const dropU = (_z: number) => 0;
export const shapeZ = (z: number) => (Math.abs(z) < HALF ? Math.cos((Math.PI * z) / (2 * HALF)) : 0);
export const dropW = (z: number) => smooth((20 - z) / 26);

export type BridgeState = { bounce: number; drop: number; snap: number; collapsed: boolean };
export const deckY = (z: number, b: BridgeState) => D0 + b.bounce * shapeZ(z) - b.drop * DROP_H * dropW(z);
export const snapEnd = (_snap = 0): V3 => ANCHOR;
/** the deck breathes very slightly in the evening wind; no drop, no snap */
export const bridgeState = (_id: number, t: number): BridgeState =>
  ({ bounce: 0.012 * Math.sin(2 * Math.PI * 0.35 * t), drop: 0, snap: 0, collapsed: false });

export type Light = "day" | "golden";
export type Crowd = "march" | "fall" | "water" | "bank" | "tourists" | "vignette" | "none";
export type ShotDef = { id: number; a: number; b: number; light: Light; crowd: Crowd; tau: (t: number) => number; towns?: boolean };

// ---- the edit ----
export const SHOTS: ShotDef[] = [
  { id: 1, a: 0, b: 84, light: "golden", crowd: "vignette", tau: (t) => t },
  { id: 2, a: 84, b: 186, light: "golden", crowd: "vignette", tau: (t) => t },
  { id: 3, a: 186, b: 276, light: "golden", crowd: "vignette", tau: (t) => t },
  { id: 4, a: 276, b: TOTAL, light: "golden", crowd: "vignette", tau: (t) => t },
];
/** crossfades (frames) on the place changes */
export const XFADE: Record<number, number> = {};

/** story beats (seconds) shared with cast.ts and whistle_score.py so sound, blocking and picture agree */
export const BEATS = { try0: 3.05, try1: 3.85, try2: 4.65, whistle: 6.65, laugh: 8.35 };

export const shotAt = (f: number) => SHOTS.find((s) => f >= s.a && f < s.b) ?? SHOTS[SHOTS.length - 1];
/** layers to draw at frame f: base shot, plus the next shot fading in during a crossfade */
export const layersAt = (f: number): { id: number; alpha: number }[] => {
  for (const s of SHOTS) {
    const x = XFADE[s.id];
    if (x && f >= s.a - x / 2 && f < s.a + x / 2) return [{ id: s.id - 1, alpha: 1 }, { id: s.id, alpha: (f - (s.a - x / 2) + 1) / (x + 1) }];
  }
  return [{ id: shotAt(f).id, alpha: 1 }];
};

// ---------------- camera ----------------
export type Cam = { pos: Vec3; look: Vec3; fov: number; roll: number };
type Shot = Partial<Cam> & { pos: Vec3; look: Vec3 };
type Key = { f: number; dur?: number; cut?: boolean; s: (f: number) => Shot };
/** reference ease: symmetric smootherstep */
export const glide = (u: number) => { const x = clamp01(u); return x * x * x * (x * (6 * x - 15) + 10); };
const mix = (a: Cam, b: Cam, k: number): Cam => ({
  pos: a.pos.map((v, i) => v + (b.pos[i] - v) * k) as Vec3, look: a.look.map((v, i) => v + (b.look[i] - v) * k) as Vec3,
  fov: a.fov + (b.fov - a.fov) * k, roll: a.roll + (b.roll - a.roll) * k,
});
const full = (c: Shot): Cam => ({ fov: 40, roll: 0, ...c });
const run = (keys: Key[], f: number) => {
  let cur = full(keys[0].s(f));
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    if (f < k.f) break;
    cur = k.cut ? full(k.s(f)) : mix(cur, full(k.s(f)), glide((f - k.f) / (k.dur ?? 24)));
  }
  return cur;
};
/** push-in factor since f0: the subject grows ~rate per frame on a soft ramp */
const pushK = (f: number, f0: number, rate: number) => Math.exp(-rate * Math.max(0, f - f0));
const dolly = (pos: Vec3, look: Vec3, k: number, rest: Partial<Cam> = {}): Shot =>
  ({ pos: [look[0] + (pos[0] - look[0]) * k, look[1] + (pos[1] - look[1]) * k, look[2] + (pos[2] - look[2]) * k], look, ...rest });

// the pair stands on the open bank east of the south approach; the camera looks north, so the bridge is behind them
const KID: V3 = [8.35, D0, -33.6];
const PAR: V3 = [9.45, D0, -34.35];
const FACE: V3 = [KID[0], D0 + 1.15, KID[2]];

const S1 = (f: number) => dolly([6.9, D0 + 1.9, -42.0], [8.45, D0 + 1.05, -33.9], pushK(f, 0, 0.0008), { fov: 40 });
const S2 = (f: number) => dolly([8.0, D0 + 1.55, -37.4], FACE, pushK(f, 84, 0.0012), { fov: 38 });
const S3 = (f: number) => dolly([8.18, D0 + 1.42, -35.6], FACE, pushK(f, 186, 0.0018), { fov: 32 });
// shot 4: cut to the bridge portal, looking down the deck as the phrase resolves (a slow push, no travel through
// the near tower's backstays)
const S4 = (f: number) => dolly([0.8, D0 + 6.0, -45.0], [0.2, D0 + 1.6, 2.0], pushK(f, 276, 0.0005), { fov: 42 });

const CAMS: Record<number, Key[]> = {
  1: [{ f: 0, s: S1 }],
  2: [{ f: 84, s: S2 }],
  3: [{ f: 186, s: S3 }],
  4: [{ f: 276, s: S4 }],
};

export const camAt = (id: number, f: number): Cam => run(CAMS[id], f);

// ---------------- lens ----------------
export type Dof = { f: number; dur?: number; cInf: number; focus?: (f: number) => Vec3 };
const face = (): Vec3 => [KID[0], D0 + 1.15, KID[2] - 0.05];
const bridge = (): Vec3 => [0.2, D0 + 1.6, 2.0];
export const DOF: Dof[] = [
  { f: 0, cInf: 0 }, // establishing wide, all sharp
  { f: 84, cInf: 10, focus: face }, // medium: the kid's face, bank soft
  { f: 186, cInf: 14, focus: face }, // close-up
  { f: 276, cInf: 4, focus: bridge }, // the portal: bridge sharp, near chains soft
];
export const dofAt = (f: number) => {
  let i = 0; while (i + 1 < DOF.length && f >= DOF[i + 1].f) i++;
  const d = DOF[i], p = DOF[Math.max(0, i - 1)];
  const k = d.dur ? smooth((f - d.f) / d.dur) : 1;
  const cInf = p.cInf + (d.cInf - p.cInf) * k;
  const focus = (g: number): Vec3 => {
    const b = (d.focus ?? face)(g);
    if (!p.focus || k >= 1) return b;
    const a = p.focus(g);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  };
  return { cInf, focus };
};
export const focusAt = (id: number, f: number): Vec3 => dofAt(f).focus(f);

export type Fg = { a: number; b: number; kit: string; pos: V3; s?: number; yaw?: number };
export const FOREGROUND: Fg[] = [];
