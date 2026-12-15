// "Layang-layang di Sawah": a 15 s Javanese golden-hour story authored on the shared engine.
//
// A boy stands on a rice-field bund at sunset with his father and a kite. The kite lifts, climbs over the terraces and
// hangs in the sky beside the volcano; the boy laughs and the camera falls back to reveal the whole valley. Three shots,
// one place; only this file (timeline + camera + lens + kite path) and cast.ts (blocking) are story-specific.
//
// EDL (30 fps, 450 f = 15.0 s):
//   1   0.0- 5.0 s  wide: the pair on the bund, warung, stilt houses, terraces, volcano and the setting sun
//   2   5.0-10.0 s  medium low angle: the boy backs up and lets out string, the kite lifts into the sky
//   3  10.0-15.0 s  close on the laugh, then crane back and up to the kite over the valley
//
// World axes: the valley runs toward -z (the volcano is far south), the camera stays on the +z side and looks -z, so
// screen right = +x. Ground level of the near terrace is y = 0.

export const FPS = 30;
export const TOTAL = 450;
export const D0 = 0; // the bund the pair stands on
export const HALF = 27; // kept from the engine contract (unused by this place)

export type V3 = [number, number, number];
export type Vec3 = V3;

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (x: number) => { const u = clamp01(x); return u * u * (3 - 2 * u); };

// ---- inert bridge physics (the engine contract; this story never touches the bridge) ----
export const FILES = [-1.65, -0.55, 0.55, 1.65];
export const ROW_GAP = 1.3;
export const COUNT = 0;
export const PARK: V3 = [70, D0, -75];
export const ANCHOR: V3 = [-2.7, D0 + 0.62, -37];
export const SNAP = 1e6;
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
export const bridgeState = (_id: number, _t: number): BridgeState => ({ bounce: 0, drop: 0, snap: 0, collapsed: false });

export type Light = "day" | "golden";
export type Crowd = "march" | "fall" | "water" | "bank" | "tourists" | "vignette" | "none";
export type ShotDef = { id: number; a: number; b: number; light: Light; crowd: Crowd; tau: (t: number) => number; towns?: boolean };

// ---- the edit ----
export const SHOTS: ShotDef[] = [
  { id: 1, a: 0, b: 150, light: "golden", crowd: "vignette", tau: (t) => t },
  { id: 2, a: 150, b: 300, light: "golden", crowd: "vignette", tau: (t) => t },
  { id: 3, a: 300, b: TOTAL, light: "golden", crowd: "vignette", tau: (t) => t },
];
/** one place, so no crossfades (a hard cut is the edit) */
export const XFADE: Record<number, number> = {};

/** story beats (seconds), mirrored exactly by kampung_score.py and cast.ts */
export const BEATS = { run: 6.0, launch: 7.6, soar: 9.4, laugh: 11.6, reveal: 12.4, end: 15.0 };

export const shotAt = (f: number) => SHOTS.find((s) => f >= s.a && f < s.b) ?? SHOTS[SHOTS.length - 1];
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
const pushK = (f: number, f0: number, rate: number) => Math.exp(-rate * Math.max(0, f - f0));
const dolly = (pos: Vec3, look: Vec3, k: number, rest: Partial<Cam> = {}): Shot =>
  ({ pos: [look[0] + (pos[0] - look[0]) * k, look[1] + (pos[1] - look[1]) * k, look[2] + (pos[2] - look[2]) * k], look, ...rest });

// ---------------- blocking shared by cast.ts and world.ts ----------------
export const KID_AT: V3 = [0.4, 0, 0.2];
export const PAR_AT: V3 = [2.0, 0, 1.3];
/** the boy backs up along the bund while letting string out (0 at BEATS.run) */
export const KIDT = (t: number): V3 => {
  const u = smooth((t - BEATS.run) / 3.1);
  return [KID_AT[0] + 0.55 * u, 0, KID_AT[2] + 2.0 * u];
};
export const KID_FACE = (t: number): V3 => { const p = KIDT(t); return [p[0], 1.12, p[2]]; };

/** the kite: held up by the father, then climbing north over the terraces */
export type KiteState = { p: V3; roll: number };
const KITE_KEYS: { t: number; p: V3 }[] = [
  { t: 0.0, p: [2.45, 2.35, 1.35] },
  { t: 6.0, p: [2.50, 2.42, 1.30] },
  { t: 7.6, p: [2.05, 4.25, 0.85] },
  { t: 9.4, p: [-1.55, 12.0, -7.0] },
  { t: 12.4, p: [-6.40, 25.0, -30.0] },
  { t: 15.0, p: [-8.00, 33.0, -55.0] },
];
export const kiteAt = (t: number): KiteState => {
  let i = 0;
  while (i < KITE_KEYS.length - 2 && t > KITE_KEYS[i + 1].t) i++;
  const a = KITE_KEYS[i], b = KITE_KEYS[i + 1];
  const u = smooth((t - a.t) / Math.max(1e-6, b.t - a.t));
  const p: V3 = [a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u, a.p[2] + (b.p[2] - a.p[2]) * u];
  const high = clamp01((p[1] - 3) / 22);
  p[0] += (0.22 + 0.7 * high) * Math.sin(2 * Math.PI * 0.47 * t + 0.6);
  p[2] += 0.25 * high * Math.sin(2 * Math.PI * 0.33 * t);
  if (t < BEATS.launch) p[1] += 0.03 * Math.sin(2 * Math.PI * 1.7 * t); // held in the hand
  const roll = 9 * Math.sin(2 * Math.PI * 0.41 * t) * (0.35 + 0.65 * high) + 4 * Math.sin(2 * Math.PI * 0.9 * t);
  return { p, roll };
};

// shot 1: wide establishing from above the bund edge; the pair left of centre, the warung and the volcano behind
const S1 = (f: number) => dolly([5.0, 3.0, 14.8], [0.4, 1.30, -7.0], pushK(f, 0, 0.0003), { fov: 38 });
// shot 2: low medium; the boy backs up toward the lens and the kite climbs out of the top of the frame
const S2 = (f: number) => dolly([2.5, 1.15, 10.4], [1.3, 1.95, 1.2], pushK(f, 150, 0.0011), { fov: 44 });
// shot 3a: close on the laugh
const S3a = (f: number) => dolly([1.85, 1.50, 8.0], [0.55, 1.35, 2.2], pushK(f, 300, 0.0016), { fov: 34 });
// shot 3b: a crane that starts behind the pair and rises, tilting up until the kite hangs over the valley
const S3B_A = { pos: [1.9, 1.55, 8.0] as V3, look: [0.6, 1.5, 2.2] as V3, fov: 34 };
const S3B_B = { pos: [2.6, 3.2, 19.0] as V3, look: [-4.5, 8.4, -42.0] as V3, fov: 45 };
const S3b = (f: number): Shot => {
  const u = smooth((f - 360) / (TOTAL - 360));
  const L = (a: V3, b: V3): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  return { pos: L(S3B_A.pos, S3B_B.pos), look: L(S3B_A.look, S3B_B.look), fov: S3B_A.fov + (S3B_B.fov - S3B_A.fov) * u };
};

const CAMS: Record<number, Key[]> = {
  1: [{ f: 0, s: S1 }],
  2: [{ f: 150, s: S2 }],
  3: [{ f: 300, s: S3a }, { f: 360, dur: 42, s: S3b }],
};

export const camAt = (id: number, f: number): Cam => run(CAMS[id], f);

// ---------------- lens ----------------
export type Dof = { f: number; dur?: number; cInf: number; focus?: (f: number) => Vec3 };
const kidFace = (f: number): Vec3 => { const t = f / FPS; const p = KIDT(t); return [p[0], 1.12, p[2]]; };
const kiteFocus = (f: number): Vec3 => { const k = kiteAt(f / FPS).p; return [k[0], k[1], k[2]]; };
/** reveal focus: between the pair and the kite, so the village reads and the kite keeps its edge */
const revealFocus = (f: number): Vec3 => { const p = kidFace(f), k = kiteFocus(f); return [p[0] + (k[0] - p[0]) * 0.55, p[1] + (k[1] - p[1]) * 0.55, p[2] + (k[2] - p[2]) * 0.55]; };
export const DOF: Dof[] = [
  { f: 0, cInf: 3.5, focus: kidFace },          // establishing: the pair and the village both read
  { f: 150, cInf: 9, focus: kidFace },           // medium: the boy against a soft field
  { f: 300, cInf: 9, focus: kidFace },            // close on the laugh
  { f: 360, dur: 42, cInf: 2.5, focus: revealFocus }, // pull back, focus follows the kite
];
export const dofAt = (f: number) => {
  let i = 0; while (i + 1 < DOF.length && f >= DOF[i + 1].f) i++;
  const d = DOF[i], p = DOF[Math.max(0, i - 1)];
  const k = d.dur ? smooth((f - d.f) / d.dur) : 1;
  const cInf = p.cInf + (d.cInf - p.cInf) * k;
  const focus = (g: number): Vec3 => {
    const b = (d.focus ?? kidFace)(g);
    if (!p.focus || k >= 1) return b;
    const a = p.focus(g);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  };
  return { cInf, focus };
};
export const focusAt = (id: number, f: number): Vec3 => dofAt(f).focus(f);

export type Fg = { a: number; b: number; kit: string; pos: V3; s?: number; yaw?: number };
export const FOREGROUND: Fg[] = [];
