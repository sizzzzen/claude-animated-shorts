// The studio timeline: a ScriptSpec + its LocationSpec(s) + the cast, turned into a shot list (3 shots for short films,
// up to 8 for longer ones — or one shot per scene when the script carries a multi-location storyboard), a camera recipe
// per shot, and the blocking. Pure data in, pure functions out, so the dashboard can rebuild it on every keystroke and
// the renderer can build the same thing from the JSON.
import type {
  Action, CameraRecipe, CastEntry, CharacterSpec, FilmProps, LocationSpec, SceneCast, SceneSpec, ScriptSpec, V3,
} from "./spec";
import { SHORT_SHOTS, sceneFrames, shotFrames } from "./spec";
import type { LightKey } from "./grade";

/** the shot a frame belongs to (1-based): the long-film shot list has uneven lengths, so this walks the boundaries */
export const shotsAt = (tl: Timeline, f: number): number => {
  for (let i = tl.shots.length - 1; i >= 0; i--) if (f >= tl.shots[i].a) return tl.shots[i].id;
  return 1;
};

export const FPS = 30;
export const D0 = 0; // the studio sets are flat: ground level is y = 0
export type Vec3 = V3;
export type Cam = { pos: Vec3; look: Vec3; fov: number; roll: number; /** camera up vector (top-down shots want [0,0,-1]) */ up?: Vec3 };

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

/** one cast member inside a storyboard scene: `at` is their ground position at scene-local seconds `lt` (0..sec),
 *  `show` whether they are on screen then (enter/leave window) */
export type ScenePlace = { ch: CharacterSpec; e: SceneCast; at: (lt: number) => Vec3; show: (lt: number) => boolean };
/** a resolved scene: its spec, set, duration in seconds and solved positions */
export type SceneRun = { scene: SceneSpec; index: number; location: LocationSpec; sec: number; places: ScenePlace[]; lead: ScenePlace | null };

export type ShotInfo = { id: number; a: number; b: number; light: LightKey; locationId: string; scene?: SceneSpec };

export type Timeline = {
  props: FilmProps;
  total: number;
  /** the first shot's length in frames (3-shot films have equal shots); use `lengthAt` for shot i */
  shotLen: number;
  shots: ShotInfo[];
  beats: Beat;
  cast: CastPlace[];
  /** ground centre of the cast (single-set films): every camera recipe is built around this */
  anchor: Vec3;
  /** lead character (first in the script, or the stall's vendor) — single-set films */
  lead: CastPlace;
  headAt: (t: number) => Vec3;
  camAt: (id: number, f: number) => Cam;
  dofAt: (f: number) => { cInf: number; focus?: (f: number) => Vec3 };
  totalSeconds: number;
  /** seconds in shot `id` (1-based) */
  lengthAt: (id: number) => number;
  /** start time (s) of every shot */
  starts: number[];
  /** the shots one character plays, padded/trimmed to the shot count (old documents name one action) */
  actsOf: (e: CastEntry) => Action[];
  /** resolved storyboard scenes, indexed like `shots`; empty for single-location films */
  scenes: SceneRun[];
  sceneAt: (id: number) => SceneRun | null;
};

const lightOf = (loc: LocationSpec): LightKey => (loc.waktu === "pagi" ? "morning" : "golden");

/** how far a moving character travels along its facing axis */
const WALK = 1.7;
/** how far someone covers in one shot of running (a sprint down the gang clears more ground than a scene action) */
const RUN_PER_SHOT = 3.1;

/** the actions one cast entry plays, one per shot: a 3-shot film reads a 3-entry list; a longer film stretches it
 *  (the last action holds) or, for documents written before shot lists, repeats the single action */
export const actionsOf = (e: CastEntry, n = 3): Action[] => {
  const src = e.actions?.length ? e.actions : null;
  if (!src) return Array.from({ length: n }, () => e.action);
  if (n < src.length) return src.slice(0, n);
  return [...src, ...Array.from({ length: n - src.length }, (_, i) => (i === n - src.length - 1 ? resting(src) : src[src.length - 1]))];
};

/** the action a character settles into when its shot list is shorter than the film: after a burst of motion they have
 *  arrived and are standing (a runner crossing into the next shot must not keep sprinting in place) */
const resting = (src: Action[]): Action => {
  const last = src[src.length - 1];
  return last === "berjalan" || last === "berlari" || last === "panik" || last === "berpakaian" || last === "mandi" ? "berdiri" : last;
};

/** how far a cast entry walks/runs over its whole script, in metres — the same sum `entryAt` integrates, so the parser
 *  can place someone by where they END UP rather than where they start (a culprit has to stop beside the stall) */
export const walkSpan = (e: CastEntry, n = 3): [number, number] => {
  let dx = 0, dz = 0;
  for (const a of actionsOf(e, n)) {
    if (a !== "berjalan" && a !== "berlari") continue;
    const travel = a === "berlari" ? RUN_PER_SHOT : WALK;
    dx += e.facing * travel * 0.85;
    dz += travel * 0.18;
  }
  return [dx, dz];
};

/** the action a cast member is playing at film time t (one action per shot of that length) */
export const actionAt = (e: CastEntry, t: number, shotSec: number, n = 3): Action => {
  const i = Math.min(n - 1, Math.max(0, Math.floor(t / Math.max(0.001, shotSec))));
  return actionsOf(e, n)[i];
};

/** ground position of a cast member at time t (script `at` is where they start) */
export const entryAt = (e: CastEntry, t: number, beats: Beat, shots: number[] = [0], n = 3): Vec3 => {
  const [x, z] = e.at;
  // a per-shot script walks or runs only during the shots that ask for it, so arrival and reaction can share a film
  if (e.actions?.length && shots.length) {
    const acts = actionsOf(e, n);
    let dx = 0, dz = 0;
    for (let s = 0; s < acts.length && s < shots.length; s++) {
      const a = acts[s];
      if (a !== "berjalan" && a !== "berlari" && a !== "panik") continue;
      const p = clamp01((t - shots[s]) / Math.max(0.4, shots[s] * 0.8));
      const travel = p * (a === "berjalan" ? WALK : RUN_PER_SHOT);
      dx += e.facing * travel * 0.85;
      dz += travel * 0.18;
    }
    return [x + dx, 0, z + dz];
  }
  if (e.action !== "berjalan" && e.action !== "berlari") return [x, 0, z];
  const run = e.action === "berlari";
  const travel = clamp01((t - 0.7) / Math.max(0.5, beats.act - 0.7)) * (run ? RUN_PER_SHOT : WALK);
  return [x + e.facing * travel * 0.85, 0, z + travel * 0.18];
};

/** ground position of a storyboard cast member at scene-local seconds `lt`: `to` glides from `at` to `to` across the
 *  scene (a runner heading for the lens); otherwise a walk/run steps along the facing axis, and everyone else stands */
const scenePos = (e: SceneCast, lt: number, sec: number): Vec3 => {
  const [x, z] = e.at;
  const u = clamp01(lt / Math.max(0.2, sec));
  if (e.to) return [lerp(x, e.to[0], u), 0, lerp(z, e.to[1], u)];
  const run = e.action === "berlari" || e.action === "finish";
  const walk = e.action === "berjalan" || e.action === "mandi";
  if (!run && !walk) return [x, 0, z];
  const travel = (run ? RUN_PER_SHOT : WALK) * u;
  return [x + e.facing * travel * 0.85, 0, z + travel * 0.18];
};

/** the scene frame lengths of a film: the script's locked `shots` list when it matches the storyboard and the film
 *  length, otherwise each scene's rounded seconds with the last scene absorbing the remainder */
const sceneLens = (script: ScriptSpec, seconds: number): number[] => {
  const scenes = script.scenes ?? [];
  const derived = sceneFrames(scenes, seconds);
  const locked = script.shots;
  const total = Math.round(seconds * 30);
  if (locked && locked.length === scenes.length && locked.every((f) => Number.isFinite(f) && f > 0)
    && Math.abs(locked.reduce((a, b) => a + b, 0) - total) <= 2) return locked.map((f) => Math.round(f));
  return derived;
};

export const makeTimeline = (props: FilmProps): Timeline => {
  const { script, location } = props;
  const seconds = script.seconds;
  const board: SceneSpec[] = script.scenes?.length ? script.scenes : [];
  const lens = board.length ? sceneLens(script, seconds) : shotFrames(seconds);
  const n = lens.length;
  const total = lens.reduce((a, b) => a + b, 0);
  const shotLen = lens[0];
  const light = lightOf(location);
  const starts: number[] = [];
  for (let i = 0, a = 0; i < n; i++) { starts.push(a); a += lens[i]; }
  const locs = new Map<string, LocationSpec>([...(props.locations ?? []), location].map((l) => [l.id, l]));
  const shots: ShotInfo[] = lens.map((len, i) => {
    const sc = board[i];
    const loc = (sc && locs.get(sc.locationId)) || location;
    return { id: i + 1, a: starts[i], b: starts[i] + len, light: loc ? lightOf(loc) : light, locationId: loc?.id ?? location.id, ...(sc ? { scene: sc } : {}) };
  });
  const lengthAt = (id: number) => (lens[id - 1] ?? shotLen) / FPS;
  const T = seconds;
  const beats: Beat = { walk: 0.12 * T, act: 0.4 * T, laugh: 0.7 * T, reveal: 0.82 * T, end: T };

  const byId = new Map(props.characters.map((c) => [c.id, c]));
  const cast: CastPlace[] = script.cast
    .map((e) => ({ e, ch: byId.get(e.characterId) }))
    .filter((x): x is { e: CastEntry; ch: CharacterSpec } => !!x.ch)
    .map(({ e, ch }) => ({ ch, entry: e, from: [e.at[0], 0, e.at[1]] as Vec3, at: (t: number) => entryAt(e, t, beats, starts.map((a) => a / FPS), n) }));

  const startAnchors = cast.length ? cast.map((c) => c.from) : ([[0, 0, 0]] as Vec3[]);
  const anchor: Vec3 = [startAnchors.reduce((s, p) => s + p[0], 0) / startAnchors.length, 0, startAnchors.reduce((s, p) => s + p[2], 0) / startAnchors.length];
  // the stall (and the close-up) belong to its vendor, wherever the vendor sits in the cast list
  const vendorId = script.set?.find((s) => s.kind === "lapak-ayam")?.characterId;
  const lead = cast.find((c) => c.ch.id === vendorId) ?? cast[0] ?? { ch: props.characters[0], entry: script.cast[0], from: anchor, at: () => anchor };
  const headAt = (t: number): Vec3 => { const p = lead.at(t); return [p[0], 1.15 * (lead.ch?.scale ?? 1), p[2]]; };

  // ---- storyboard runs: one cast/set resolution per scene ----
  const runs: SceneRun[] = board.map((scene, i) => {
    const sec = lens[i] / FPS;
    const loc = locs.get(scene.locationId) ?? location;
    const places: ScenePlace[] = [];
    for (const e of scene.cast) {
      const ch = byId.get(e.characterId);
      if (!ch) continue;
      places.push({
        ch, e,
        at: (lt: number) => scenePos(e, lt, sec),
        show: (lt: number) => (e.enter === undefined || lt >= e.enter) && (e.leave === undefined || lt < e.leave),
      });
    }
    const focusId = scene.focusCharacterId;
    const sceneLead = (focusId ? places.find((p) => p.ch.id === focusId) : undefined) ?? places[0] ?? null;
    return { scene, index: i, location: loc, sec, places, lead: sceneLead };
  });
  const sceneAt = (id: number) => runs[id - 1] ?? null;

  // ---- camera recipes ----
  /** camera distance that fits `halfW` across the portrait frame's horizontal fov */
  const fit = (halfW: number, fov: number) => halfW / Math.tan(Math.atan(Math.tan((fov * Math.PI) / 360) * (9 / 16)));

  // landmark positions in their sets (kit.ts builds them at these coordinates)
  const CLOCK: Vec3 = [1.15, 2.2, -2.8];
  const GATE: Vec3 = [0, 1.85, -1.35];
  const SOFA: Vec3 = [0.9, 0.9, -2.35];
  const focusObjOf = (run: SceneRun): { kind: "jam" | "gerbang" | "sofa"; point: Vec3 } | null => {
    const k = run.scene.focusObject
      ?? (run.location.kind === "kamar" ? "jam" : run.location.kind === "sekolah" ? "gerbang" : run.location.kind === "ruangguru" ? "sofa" : undefined);
    if (!k) return null;
    return k === "jam" ? { kind: "jam", point: CLOCK } : k === "gerbang" ? { kind: "gerbang", point: GATE } : { kind: "sofa", point: SOFA };
  };

  const sceneCam = (id: number, f: number): Cam => {
    const run = runs[id - 1], s = shots[id - 1], scene = run.scene, kind = run.location.kind;
    const fa = s.a, fb = s.b;
    const localAt = (g: number) => Math.max(0, Math.min(run.sec, (g - fa) / FPS));
    const u = clamp01((f - fa) / Math.max(1, fb - fa - 1));
    const recipe: CameraRecipe = scene.camera ?? "auto";
    const Lof = (g: number): Vec3 => (run.lead ? run.lead.at(localAt(g)) : [0, 0, 0]);
    const L = Lof(f);
    // ground bounds of whoever is on the set during this scene
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, any = false;
    const samples = [0, 0.25, 0.5, 0.75, 1].map((k) => fa + (fb - fa) * k);
    for (const p of run.places) for (const g of samples) {
      const lt = localAt(g);
      if (!p.show(lt)) continue;
      const q = p.at(lt); any = true;
      x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]);
    }
    if (!any) { const q = Lof(fa); x0 = x1 = q[0]; z0 = z1 = q[2]; }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, bw = Math.max(1.2, x1 - x0), bd = Math.max(0.8, z1 - z0);
    const push = (pos: Vec3, look: Vec3, fov: number, rate = 0.0004): Cam => dolly(pos, look, pushK(f, fa, rate), { fov });
    // the bedroom: camera in the open fourth wall, bed on the right, wall clock + window behind
    const roomWide = (): Cam => push([cx + 0.4, 1.62, cz + 4.6], [cx + 0.05, 1.15, cz - 0.9], 42, 0.0003);
    // the teacher room: tall and wide enough for both the desk and the sofa, sofa on the right
    const guruWide = (): Cam => push([cx + 0.5, 1.7, cz + 6.6], [cx + 0.1, 1.05, cz - 0.6], 43, 0.0002);
    // the school gate seen from the yard: begins wide enough for both pillars (7 m) in portrait, pushes toward the cast
    const gateWide = (far0: number, far1: number, near = 0.00035): Cam => {
      const k = smooth(u);
      return {
        pos: [lerp(0.35, 0.18, k), lerp(1.9, 1.72, k), lerp(far0, far1, k)],
        look: [lerp(0.05, 0.1, k), lerp(1.95, 1.62, k), lerp(-1.3, 0.2, k)],
        fov: lerp(44, 40, k), roll: 0,
      };
    };

    if (recipe === "atas") {
      // top-down on the sleeper: camera straight above, screen-up = -z so the pillow/head sits at the top of the frame
      const h = lerp(5.7, 5.1, smooth(u));
      return { pos: [L[0], h, L[2] + 0.3], look: [L[0], 0.6, L[2] - 0.05], fov: 40, roll: 0, up: [0, 0, -1] };
    }
    if (recipe === "depan") {
      // front-facing follow camera: pulled back ahead of the runner (+z), looking into their face, catching the lane
      // rushing past behind them, with a little step bob and roll so the sprint is felt in the frame
      const tt = localAt(f);
      const bob = Math.abs(Math.sin(Math.PI * 2 * 2.1 * tt));
      const sway = Math.sin(Math.PI * 2 * 1.05 * tt);
      return {
        pos: [L[0] + 0.16 + 0.07 * sway, 1.2 + 0.055 * bob, L[2] + 3.15 + 0.1 * bob],
        look: [L[0] - 0.02 * sway, 1.12, L[2]],
        fov: 44, roll: 0.028 * sway,
      };
    }
    if (recipe === "zoom") {
      const obj = focusObjOf(run);
      if (obj?.kind === "jam") {
        // push straight into the wall clock (06:55) from the foot of the bed until the dial fills the frame
        const k = glide(u);
        return {
          pos: [lerp(1.65, 1.15, k), lerp(1.95, 2.2, k), lerp(2.6, -0.72, k)],
          look: [lerp(1.0, 1.15, k), lerp(2.05, 2.2, k), -2.8],
          fov: lerp(42, 34, k), roll: 0,
        };
      }
      if (obj?.kind === "gerbang") return gateWide(15.6, 9.8);
      if (obj?.kind === "sofa") {
        // snap-push across the teacher room in the first beat of the scene, landing on a tight close-up of the
        // empty sofa BEFORE the parents pop in (jumpscare); the rest of the scene only creeps in a little further
        const lt = localAt(f);
        const T = 1.2;
        const k = smooth(Math.min(1, lt / T)) + 0.045 * clamp01((lt - T) / Math.max(0.001, run.sec - T));
        return {
          pos: [lerp(-0.15, 0.92, k), lerp(1.65, 1.32, k), lerp(6.9, 2.05, k)],
          look: [lerp(-0.15, 0.92, k), lerp(1.05, 0.86, k), lerp(-0.8, -2.32, k)],
          fov: lerp(42, 39.5, k), roll: 0,
        };
      }
    }
    if (recipe === "dekat") {
      // close-up sits on the face, a little further back than a head shot so the curly hair stays in frame
      return dolly([L[0] + 0.55, 1.62, L[2] + 4.7], [L[0], 1.42, L[2]], pushK(f, fa, 0.0012), { fov: 34 });
    }
    if (recipe === "sedang") {
      if (kind === "ruangguru") {
        // group medium in the teacher room: teacher and pupil full-frame on the left, the sofa with the two
        // seated parents kept inside the right edge
        return dolly([cx - 0.24, 1.5, cz + 7.9], [cx - 0.34, 1.05, cz + 0.65], pushK(f, fa, 0.0002), { fov: 42 });
      }
      const dist = Math.max(6.4, fit(2.4, 42));
      return dolly([L[0] + 1.15, 1.36, L[2] + dist], [L[0], 1.32, L[2] + 0.15], pushK(f, fa, 0.0006), { fov: 42 });
    }
    if (recipe === "lebar") {
      if (kind === "kamar") return roomWide();
      if (kind === "ruangguru") return guruWide();
      if (kind === "sekolah") return gateWide(16.5, 14.2);
      const pos: Vec3 = [cx + 0.55, 2.38, cz + Math.max(9.4, fit(bw / 2 + 0.55, 38)) + 0.3 * bd];
      return push(pos, [cx + 0.05, 1.6, cz - 2.2], 38, 0.00035);
    }
    // auto: the set's house framing
    if (kind === "kamar") return roomWide();
    if (kind === "ruangguru") {
      const dist = Math.max(4.8, fit(Math.max(1.05, bw / 2 + 0.5), 42));
      return dolly([cx + 0.35, 1.46, cz + dist + 0.9], [cx - 0.05, 1.08, cz - 0.1], pushK(f, fa, 0.0004), { fov: 42 });
    }
    if (kind === "sekolah") return gateWide(13.4, 11.4);
    if (kind === "gang") {
      const dist = Math.max(6.4, fit(2.4, 42));
      return dolly([L[0] + 1.15, 1.36, L[2] + dist], [L[0], 1.32, L[2] + 0.15], pushK(f, fa, 0.0006), { fov: 42 });
    }
    const pos: Vec3 = [cx + 0.55, 2.38, cz + Math.max(9.4, fit(bw / 2 + 0.55, 38)) + 0.3 * bd];
    return push(pos, [cx + 0.05, 1.6, cz - 2.2], 38, 0.00035);
  };

  // ---- single-location recipes: framed on the cast, not on a fixed point ----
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

  const legacyCamAt: (id: number, f: number) => Cam = !board.length
    ? (() => {
      const B1 = bounds(0, lengthAt(1));
      const B2 = bounds(lengthAt(1), lengthAt(1) + lengthAt(2));
      const B3 = bounds(lengthAt(1) + lengthAt(2), seconds);
      const wide: Cam = sawah
        ? { pos: [B1.cx + 2.2 + 0.2 * B1.w, 2.85, B1.cz + 11.6 + 0.3 * B1.d], look: [B1.cx + 0.15, 1.2, B1.cz - 2.6], fov: 38, roll: 0 }
        // the market is a tighter place: the wide sits lower and closer to eye level, under the tarp line. It also keeps
        // its sideways offset small and solves its distance from the cast span, so a customer walking in at the left edge
        // is inside the frame from the first frame instead of being sliced by it.
        : { pos: [B1.cx + 0.55, 2.38, B1.cz + Math.max(9.4, fit(B1.w / 2 + 0.55, 38)) + 0.3 * B1.d], look: [B1.cx + 0.05, 1.6, B1.cz - 2.2], fov: 38, roll: 0 };

      // Short films keep the hand-tuned recipe (wide dolly -> medium -> close-up into a crane). Longer films get one
      // recipe per shot: every other shot is a wide, so a sprint is seen travelling, and the shots between are a medium
      // that tracks the lead and a close-up on the face.
      if (n === SHORT_SHOTS) {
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
        return (id: number, f: number): Cam => (id === 1 ? S1(f) : id === 2 ? S2(f) : f < craneStart ? S3a(f) : S3b(f));
      }
      return (id: number, f: number): Cam => {
        const s = shots[id - 1] ?? shots[0];
        const B = bounds(s.a / FPS, s.b / FPS);
        const end = (s.b - 1) / FPS;
        // where the lead is RIGHT NOW: a close-up or a medium that sat on the shot's end point lost a runner halfway
        // through the shot (the lead had not arrived there yet), so the tight shots follow the lead frame by frame
        const L = lead.at(f / FPS);
        if (id % 2 === 1) {
          const lift = id === n && n > 3 ? 0.35 : 0;   // the last shot rises a little off the finish line
          // a runner has covered ground: keep the wide shot on the average of the span, so the end point (and its
          // 1.15 m face line) stays inside the frame instead of leaving through the side
          const mid = B.d > 5 ? [lead.at((s.a / FPS + end) / 2)] : [L];
          const wx = (B.cx + mid[0][0]) / 2, wz = (B.cz + mid[0][2]) / 2;
          return dolly([wx + 0.55, 2.38 + lift, wz + Math.max(9.4, fit(Math.max(B.w, B.d * 0.5) / 2 + 0.55, 38)) + 0.3 * B.d], [wx + 0.05, 1.6, wz - 2.2],
            pushK(f, s.a, 0.00035), { fov: 38 });
        }
        if (id % 4 === 2) {
          // the medium tracks the lead, offset a little so the lane still reads behind them
          const dist = Math.max(6.6, fit(2.4, 42));
          return dolly([L[0] + 1.3, 1.34, L[2] + dist], [L[0], 1.32, L[2] + 0.2], pushK(f, s.a, 0.0008), { fov: 42 });
        }
        // the close-up sits on the face itself, a little further back than a head shot: the cast is drawn ~1.8 m tall,
        // so 3.2 m filled the frame with a head and clipped it
        const cpos: Vec3 = [L[0] + 0.55, 1.62, L[2] + 4.7];
        return dolly(cpos, [L[0], 1.42, L[2]], pushK(f, s.a, 0.0014), { fov: 34 });
      };
    })()
    : () => ({ pos: [0, 1.5, 6], look: [0, 1.2, 0], fov: 40, roll: 0 });

  const camAt = (id: number, f: number): Cam => (runs.length ? sceneCam(id, f) : legacyCamAt(id, f));

  // ---- lens ----
  const shotIdxAt = (g: number) => { for (let i = shots.length - 1; i >= 0; i--) if (g >= shots[i].a) return i; return 0; };
  const faceAt = (f: number) => headAt(f / FPS);
  const dofAt = (f: number) => {
    if (runs.length) {
      const si = shotIdxAt(f), s = shots[si], run = runs[si];
      const lf = (g: number): Vec3 => {
        const lt = Math.max(0, Math.min(run.sec, (g - s.a) / FPS));
        return run.lead ? run.lead.at(lt) : anchor;
      };
      const recipe = run.scene.camera ?? "auto";
      // zoom shots pull focus on the landmark itself; wide/medium/close look at the lead's face
      if (recipe === "zoom") {
        const obj = focusObjOf(run);
        if (obj) return { cInf: 9, focus: (): Vec3 => obj.point };
      }
      if (recipe === "atas") return { cInf: 4, focus: (): Vec3 => { const p = lf(s.a); return [p[0], 0.85, p[2]]; } };
      return { cInf: si === 0 ? 3.2 : 9, focus: (g: number): Vec3 => { const p = lf(g); return [p[0], 1.42, p[2]]; } };
    }
    const s = shots[shotIdxAt(f)] ?? shots[0];
    if (n === SHORT_SHOTS) {
      if (f < s.b && s.id === 1) return { cInf: 3.2, focus: faceAt };
      if (f < s.b) return { cInf: 9, focus: faceAt };
    }
    // every shot keeps the lead's face sharp; the last shot pulls focus off the lead so the set reads behind them
    if (s.id < n) return { cInf: s.id === 1 ? 3.2 : 9, focus: faceAt };
    const k = smooth((f - (s.a + (s.b - s.a) * 0.4)) / 30);
    const far = sawah ? add3(anchor, [-2.0, 6.0, -18.0]) : add3(anchor, [0, 3.4, -6.0]);
    const p = faceAt(f);
    if (n === SHORT_SHOTS) return { cInf: lerp(9, 2.6, k), focus: (g: number) => lerp3(p, far, 0.55 * k) };
    return { cInf: 9, focus: faceAt };
  };

  return { props, total, shotLen, shots, beats, cast, anchor, lead, headAt, camAt, dofAt, totalSeconds: seconds, lengthAt,
    starts: starts.map((a) => a / FPS), actsOf: (e) => actionsOf(e, n), scenes: runs, sceneAt };
};
