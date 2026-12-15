// The studio timeline: a ScriptSpec + its LocationSpec + the cast, turned into three shots, a camera recipe per
// location kind, and the blocking. Pure data in, pure functions out, so the dashboard can rebuild it on every keystroke
// and the renderer can build the same thing from the JSON.
import type { Action, CastEntry, CharacterSpec, FilmProps, LocationSpec, V3 } from "./spec";
import type { LightKey } from "./grade";

export const FPS = 30;
export const D0 = 0; // the studio sets are flat: ground level is y = 0
export type Vec3 = V3;
export type Cam = { pos: Vec3; look: Vec3; fov: number; roll: number };

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (x: number) => { const u = clamp01(x); return u * u * (3 - 2 * u); };
export const glide = (u: number) => { const x = clamp01(u); return x * x * x * (x * (6 * x - 15) + 10); };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerp3 = (a: Vec3, b: Vec3, k: number): Vec3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const pushK = (f: number, f0: number, rate: number) => Math.exp(-rate * Math.max(0, f - f0));
const dolly = (pos: Vec3, look: Vec3, k: number, rest: Partial<Cam> = {}): Cam => ({
  pos: [look[0] + (pos[0] - look[0]) * k, look[1] + (pos[1] - look[1]) * k, look[2] + (pos[2] - look[2]) * k], look, fov: 40, roll: 0, ...rest,
});

export type Beat = { walk: number; act: number; laugh: number; reveal: number; end: number };
export type CastPlace = { ch: CharacterSpec; entry: CastEntry; from: Vec3; at: (t: number) => Vec3 };

export type Timeline = {
  props: FilmProps;
  total: number;
  shotLen: number;
  shots: { id: number; a: number; b: number; light: LightKey }[];
  beats: Beat;
  cast: CastPlace[];
  /** ground centre of the cast: every camera recipe is built around this */
  anchor: Vec3;
  /** lead character (first in the script) */
  lead: CastPlace;
  headAt: (t: number) => Vec3;
  camAt: (id: number, f: number) => Cam;
  dofAt: (f: number) => { cInf: number; focus?: (f: number) => Vec3 };
  totalSeconds: number;
};

const lightOf = (loc: LocationSpec): LightKey => (loc.waktu === "pagi" ? "morning" : "golden");

/** how far a moving character travels along its facing axis */
const WALK = 1.7;

/** the action a cast member is playing at film time t (three shots, three slots) */
export const actionsOf = (e: CastEntry): Action[] =>
  e.actions && e.actions.length === 3 ? e.actions : [e.action, e.action, e.action];

/** how far a cast entry walks/runs over its whole script, in metres — the same sum `entryAt` integrates, so the parser
 *  can place someone by where they END UP rather than where they start (a culprit has to stop beside the stall) */
export const walkSpan = (e: CastEntry): [number, number] => {
  let dx = 0, dz = 0;
  for (const a of e.actions ?? []) {
    if (a !== "berjalan" && a !== "berlari") continue;
    const travel = WALK * (a === "berlari" ? 1.25 : 1);
    dx += e.facing * travel * 0.85;
    dz += travel * 0.18;
  }
  return [dx, dz];
};

export const actionAt = (e: CastEntry, t: number, shotSec: number): Action => {
  const i = Math.min(2, Math.max(0, Math.floor(t / Math.max(0.001, shotSec))));
  return actionsOf(e)[i];
};

/** ground position of a cast member at time t (script `at` is where they start) */
export const entryAt = (e: CastEntry, t: number, beats: Beat, shotSec = 0): Vec3 => {
  const [x, z] = e.at;
  // a per-shot script walks or runs only during the shot that asks for it, so arrival and reaction can share a film
  if (e.actions && e.actions.length === 3 && shotSec > 0) {
    let dx = 0, dz = 0;
    for (let s = 0; s < 3; s++) {
      const a = e.actions[s];
      if (a !== "berjalan" && a !== "berlari") continue;
      const p = clamp01((t - s * shotSec) / Math.max(0.4, shotSec * 0.8));
      const travel = p * WALK * (a === "berlari" ? 1.25 : 1);
      dx += e.facing * travel * 0.85;
      dz += travel * 0.18;
    }
    return [x + dx, 0, z + dz];
  }
  if (e.action !== "berjalan" && e.action !== "berlari") return [x, 0, z];
  const run = e.action === "berlari";
  const travel = clamp01((t - 0.7) / Math.max(0.5, beats.act - 0.7)) * WALK * (run ? 1.25 : 1);
  return [x + e.facing * travel * 0.85, 0, z + travel * 0.18];
};

export const makeTimeline = (props: FilmProps): Timeline => {
  const { script, location } = props;
  const seconds = script.seconds;
  const shotLen = Math.round((seconds * FPS) / 3);
  const total = shotLen * 3;
  const light = lightOf(location);
  const shots = [0, 1, 2].map((i) => ({ id: i + 1, a: i * shotLen, b: (i + 1) * shotLen, light }));
  const T = seconds;
  const beats: Beat = { walk: 0.12 * T, act: 0.4 * T, laugh: 0.7 * T, reveal: 0.82 * T, end: T };

  const byId = new Map(props.characters.map((c) => [c.id, c]));
  const cast: CastPlace[] = script.cast
    .map((e) => ({ e, ch: byId.get(e.characterId) }))
    .filter((x): x is { e: CastEntry; ch: CharacterSpec } => !!x.ch)
    .map(({ e, ch }) => ({ ch, entry: e, from: [e.at[0], 0, e.at[1]] as Vec3, at: (t: number) => entryAt(e, t, beats, shotLen / FPS) }));

  const startAnchors = cast.length ? cast.map((c) => c.from) : ([[0, 0, 0]] as Vec3[]);
  const anchor: Vec3 = [startAnchors.reduce((s, p) => s + p[0], 0) / startAnchors.length, 0, startAnchors.reduce((s, p) => s + p[2], 0) / startAnchors.length];
  // the stall (and the close-up) belong to its vendor, wherever the vendor sits in the cast list
  const vendorId = script.set?.find((s) => s.kind === "lapak-ayam")?.characterId;
  const lead = cast.find((c) => c.ch.id === vendorId) ?? cast[0] ?? { ch: props.characters[0], entry: script.cast[0], from: anchor, at: () => anchor };
  const headAt = (t: number): Vec3 => { const p = lead.at(t); return [p[0], 1.15 * (lead.ch?.scale ?? 1), p[2]]; };

  // ---- camera recipes: framed on the cast, not on a fixed point ----
  // A script may put two characters 4 m apart, or one character alone; the cameras solve their distance from the
  // cast's actual bounds over each shot, so nobody slides out of the medium or close shot. Sawah looks out over the
  // terraces to the volcano (-z); the market is enclosed, so the crane rises over the tarpaulins instead of the horizon.
  const sawah = location.kind === "sawah";
  const bounds = (t0: number, t1: number) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const pts = cast.length
      ? cast.flatMap((c) => [0, 0.25, 0.5, 0.75, 1].map((k) => c.at(t0 + (t1 - t0) * k)))
      : [anchor];
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
    return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: Math.max(0.9, x1 - x0), d: Math.max(0.6, z1 - z0) };
  };
  const B1 = bounds(0, shotLen / FPS), B2 = bounds(shotLen / FPS, (2 * shotLen) / FPS), B3 = bounds((2 * shotLen) / FPS, seconds);
  /** camera distance that fits `halfW` across the portrait frame's horizontal fov */
  const fit = (halfW: number, fov: number) => halfW / Math.tan(Math.atan(Math.tan((fov * Math.PI) / 360) * (9 / 16)));

  const wide: Cam = sawah
    ? { pos: [B1.cx + 2.2 + 0.2 * B1.w, 2.85, B1.cz + 11.6 + 0.3 * B1.d], look: [B1.cx + 0.15, 1.2, B1.cz - 2.6], fov: 38, roll: 0 }
    // the market is a tighter place: the wide sits lower and closer to eye level, under the tarp line. It also keeps
    // its sideways offset small and solves its distance from the cast span, so a customer walking in at the left edge
    // is inside the frame from the first frame instead of being sliced by it.
    : { pos: [B1.cx + 0.55, 2.38, B1.cz + Math.max(9.4, fit(B1.w / 2 + 0.55, 38)) + 0.3 * B1.d], look: [B1.cx + 0.05, 1.6, B1.cz - 2.2], fov: 38, roll: 0 };
  const med: Cam = { pos: [B2.cx + 1.5, 1.34, B2.cz + Math.max(6.6, fit(B2.w / 2 + 1.05, 42))], look: [B2.cx, 1.32, B2.cz + 0.2], fov: 42, roll: 0 };
  const lead3 = lead.at((2 * shotLen) / FPS);
  const closeA: Cam = { pos: [lead3[0] + 0.5, 1.56, lead3[2] + 3.2], look: [lead3[0], 1.32, lead3[2]], fov: 34, roll: 0 };
  const craneB: Cam = sawah
    ? { pos: [B3.cx + 3.4, 4.7, B3.cz + 14.0], look: [B3.cx - 2.2, 6.4, B3.cz - 32.0], fov: 46, roll: 0 }
    : { pos: [B3.cx + 0.9, 4.1, B3.cz + 8.6], look: [B3.cx, 1.05, B3.cz - 0.5], fov: 47, roll: 0 };

  const S1 = (f: number) => dolly(wide.pos, wide.look, pushK(f, 0, 0.00035), { fov: wide.fov });
  const S2 = (f: number) => dolly(med.pos, med.look, pushK(f, shotLen, 0.0009), { fov: med.fov });
  const S3a = (f: number) => dolly(closeA.pos, closeA.look, pushK(f, shotLen * 2, 0.0014), { fov: closeA.fov });
  const craneStart = shotLen * 2 + Math.round(shotLen * 0.4); // the crane lifts 40 % into the last shot
  const S3b = (f: number): Cam => {
    const u = smooth((f - craneStart) / Math.max(1, total - craneStart));
    return { pos: lerp3(closeA.pos, craneB.pos, u), look: lerp3(closeA.look, craneB.look, u), fov: lerp(closeA.fov, craneB.fov, u), roll: 0 };
  };
  const camAt = (id: number, f: number): Cam => (id === 1 ? S1(f) : id === 2 ? S2(f) : f < craneStart ? S3a(f) : S3b(f));

  // ---- lens ----
  const faceAt = (f: number) => headAt(f / FPS);
  const dofAt = (f: number) => {
    if (f < shotLen) return { cInf: 3.2, focus: faceAt };
    if (f < shotLen * 2) return { cInf: 9, focus: faceAt };
    if (f < craneStart) return { cInf: 9, focus: faceAt };
    // pull focus off the lead and settle between the cast and the place, so the crane keeps both readable
    const k = smooth((f - craneStart) / 30);
    const far = sawah ? add3(anchor, [-2.0, 6.0, -18.0]) : add3(anchor, [0, 3.4, -6.0]);
    const p = faceAt(f);
    return { cInf: lerp(9, 2.6, k), focus: (g: number) => lerp3(p, far, 0.55 * k) };
  };

  return { props, total, shotLen, shots, beats, cast, anchor, lead, headAt, camAt, dofAt, totalSeconds: seconds };
};
