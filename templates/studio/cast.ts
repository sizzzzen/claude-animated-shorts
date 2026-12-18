// The studio cast: the pack's card machinery (canvas pool, lit billboards, contact blobs), driven entirely by the
// library documents instead of a hand-written vignette. A character is drawn by toon.ts from its stored Outfit + seed,
// so the same document always produces the same person, at any camera distance (the pool picks a resolution tier).
import * as THREE from "three";
import {
  Pen, bodyFront, bodySide, Expr, FrontOpts, SideOpts, Outfit, fxContact, fxShadow, fxSplash, fxRing, fxPuff, topSleep,
} from "./toon";
import { FPS, Timeline, clamp01, actionsOf, SceneRun } from "./story";
import { NOINK } from "./ink";
import { cardShade, blobMaterial, CARD_K } from "./cardshade";
import type { Action, DialogLine, DialogTone } from "./spec";

/** approximate spoken speed per tone (chars/s), matching the caption hold in StudioFilm when a line has no measured dur */
const CAP_CPS: Record<DialogTone, number> = { biasa: 11.5, jual: 16, kesal: 16, usil: 32, takut: 28, kaget: 14 };

/** tone of the line this character is speaking at film time t (same hold rule as the caption bubble; null when
 *  someone else is on screen) */
const spokenTone = (script: { dialog?: DialogLine[]; seconds: number }, cid: string, t: number): DialogTone | null => {
  const lines = [...(script.dialog ?? [])].filter((l) => l.text.trim()).sort((a, b) => a.at - b.at);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const tone: DialogTone = l.tone ?? "biasa";
    const held = typeof l.dur === "number" && l.dur > 0 ? l.dur + 0.12
      : Math.min(4.2, Math.max(0.9, 0.2 + l.text.length / (CAP_CPS[tone] ?? 12)));
    const end = Math.min(l.at + held, (lines[i + 1] ? lines[i + 1].at : script.seconds) - 0.01, script.seconds);
    if (t >= l.at && t < end) return l.characterId === cid ? tone : null;
  }
  return null;
};

// ---------------- canvas pool ----------------
type Entry = { cv: HTMLCanvasElement; tex: THREE.CanvasTexture; w: number; h: number };
export type Req = { key: string; w: number; h: number; k: number; draw: (p: Pen) => void; tex?: THREE.CanvasTexture };
const makeEntry = (w: number, h: number): Entry => {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { cv, tex, w, h };
};
export class Pool {
  private live = new Map<string, Entry>();
  private free: Entry[] = [];
  private reqs: Req[] = [];
  req(key: string, w: number, h: number, k: number, draw: (p: Pen) => void) {
    const r: Req = { key: `${w}x${h}|${key}`, w, h, k, draw };
    this.reqs.push(r);
    return r;
  }
  flush() {
    const want = new Map<string, Req[]>();
    for (const r of this.reqs) { const l = want.get(r.key); if (l) l.push(r); else want.set(r.key, [r]); }
    for (const [key, e] of this.live) if (!want.has(key)) { this.live.delete(key); this.free.push(e); }
    for (const [key, rs] of want) {
      let e = this.live.get(key);
      if (!e) {
        const r = rs[0], i = this.free.findIndex((x) => x.w === r.w && x.h === r.h);
        e = i >= 0 ? this.free.splice(i, 1)[0] : makeEntry(r.w, r.h);
        const g = e.cv.getContext("2d")!;
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, e.w, e.h); g.setTransform(r.k, 0, 0, r.k, 0, 0);
        r.draw(new Pen(g));
        e.tex.needsUpdate = true;
        this.live.set(key, e);
      }
      for (const r of rs) r.tex = e.tex;
    }
    this.reqs = [];
  }
}

// ---------------- sprite meshes ----------------
const blank = (() => { const c = document.createElement("canvas"); c.width = c.height = 2; return new THREE.CanvasTexture(c); })();
export const SU = 0.00216; // metres per design unit: 1000 units = 2.16 m
const BODY = (() => { const g = new THREE.PlaneGeometry(600 * SU, 1000 * SU); g.translate(0, (975 - 500) * SU, 0); return g; })();
const CARD = new THREE.PlaneGeometry(1, 1);
const ROOTS = new Set<THREE.Object3D>();

/** lit flat character: cardShade() material, receives shadows, casts its silhouette in the golden light */
export class Actor {
  mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; dmat: THREE.MeshDepthMaterial; r: Req | null = null;
  constructor(parent: THREE.Object3D, geo: THREE.BufferGeometry = BODY) {
    this.mat = cardShade(new THREE.MeshLambertMaterial({ map: blank, alphaTest: 0.5, side: THREE.DoubleSide }));
    this.mat.alphaToCoverage = false;
    this.dmat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: blank, alphaTest: 0.5, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.customDepthMaterial = this.dmat;
    this.mesh.onBeforeRender = (r) => { const rt = r.getRenderTarget(); CARD_K.uPx.value = (rt ? rt.height : r.domElement.height) / 1920; };
    this.mesh.castShadow = false; this.mesh.receiveShadow = true; this.mesh.visible = false;
    this.mesh.rotation.order = "YXZ"; this.mesh.renderOrder = 1; this.mesh.layers.set(NOINK);
    parent.add(this.mesh);
    ROOTS.add(parent);
  }
  bind() { const t = this.r?.tex; if (t) { this.mat.map = t; this.dmat.map = t; } }
}
/** unlit effect card: hard cut-out, soft see-through or a multiply ground blob */
export class Fx {
  mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; soft: THREE.MeshBasicMaterial; blob: THREE.MeshBasicMaterial; r: Req | null = null;
  constructor(parent: THREE.Object3D) {
    this.mat = new THREE.MeshBasicMaterial({ map: blank, alphaTest: 0.5, side: THREE.DoubleSide });
    this.mat.alphaToCoverage = false;
    this.soft = new THREE.MeshBasicMaterial({ map: blank, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.blob = blobMaterial(blank);
    this.mesh = new THREE.Mesh(CARD, this.mat);
    this.mesh.visible = false; this.mesh.layers.set(NOINK);
    parent.add(this.mesh);
  }
  use(soft: boolean) { this.mesh.material = soft ? this.soft : this.mat; }
  bind() {
    const t = this.r?.tex;
    if (!t) return;
    if (this.r!.key.includes("|blob|")) {
      if (t.generateMipmaps) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; }
      this.blob.map = t; this.mesh.material = this.blob; this.mesh.renderOrder = 0.5;
    }
    else { this.mat.map = t; this.soft.map = t; this.mesh.renderOrder = 0; }
  }
}

// ---------------- placements ----------------
export type Place = {
  key: string; draw: (p: Pen) => void; x: number; y: number; z: number;
  scale?: number; mirror?: boolean; yaw?: number; geo?: "body"; roll?: number; size?: [number, number, number];
  /** lies flat on the ground plane (top-down sleeping card) instead of standing as a lit billboard */
  flat?: boolean;
};
export type FxPlace = { key: string; cw: number; ch: number; draw: (p: Pen) => void; x: number; y: number; z: number; w: number; h: number; flat?: boolean; rot?: number; soft?: boolean };
export type CamInfo = { pos: THREE.Vector3; right: THREE.Vector3; sun?: THREE.Vector3 };

const hh = (i: number, s = 0) => { const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); };
const q = (v: number, n = 120) => Math.round(v * n) / n;

/** drawing resolution by distance (same tiers as the packs: a face is 3x oversampled up close) */
const tier = (d: number): [number, number, number] =>
  d < 7 ? [1800, 3000, 3.0] : d < 16 ? [1080, 1800, 1.8] : d < 30 ? [720, 1200, 1.2] : [360, 600, 0.6];

// ---------------- light ----------------
const SUN = new THREE.Vector3(0.2, 0.1, -0.97).normalize();
const tmp = new THREE.Vector3();
let LNAME: "day" | "golden" = "golden";
const sunOf = (root: THREE.Object3D) => {
  let s: THREE.DirectionalLight | null = null;
  root.traverse((o) => { if (!s && o instanceof THREE.DirectionalLight && o.castShadow) s = o; });
  return s as THREE.DirectionalLight | null;
};
const findSun = (cam: CamInfo, out: THREE.Vector3) => {
  if (cam.sun) return out.copy(cam.sun).normalize();
  let best: THREE.DirectionalLight | null = null, err = Infinity;
  for (const r of ROOTS) {
    if (!r.parent) continue;
    const s = sunOf(r);
    if (!s) continue;
    const d = tmp.copy(s.target.position).sub(cam.pos), e = Math.abs(d.dot(cam.right)) / (d.length() || 1);
    if (e < err) { err = e; best = s; }
  }
  return best ? out.copy(best.position).sub(best.target.position).normalize() : out;
};
/** canvas angle the sun comes FROM on an upright card facing the camera, in 45-degree steps */
const light2D = (cam: CamInfo, mirror: boolean) => {
  const sx = SUN.dot(cam.right) * (mirror ? -1 : 1), sy = -SUN.y;
  return Math.round(Math.atan2(sy, sx) / (Math.PI / 4)) * (Math.PI / 4);
};

// ---------------- life: blinks ----------------
const LEAD = 2 / FPS;
const LID = [0.5, 1, 1, 0.5];
const lidAt = (t: number, i: number, swaps: number[] = []) => {
  const f = Math.round(t * FPS);
  for (const ts of swaps) { const k = f - Math.round((ts - LEAD) * FPS) + 1; if (k >= 0 && k < 4) return LID[k]; }
  let s = Math.round(-60 * hh(i, 9));
  for (let n = 0; s <= f && n < 400; n++) {
    const k = f - s;
    if (k >= 0 && k < 4) return LID[k];
    s += Math.round(15 + 54 * hh(i * 31 + n, 13));
  }
  return 0;
};
const fkey = (o: object) => JSON.stringify(o, (_k, v) => (typeof v === "number" ? q(v) : v));

type Who = { o: Outfit; okey: string; seed: number };
/** one character drawing in the 600 x 1000 design space, sized by distance, lit from the scene's sun */
const person = (cam: CamInfo, who: Who, x: number, y: number, z: number, view: { side: boolean; mirror: boolean }, fo: FrontOpts, so: SideOpts, scale = 1): Place => {
  const d = cam.pos.distanceTo(tmp.set(x, y + 1.2, z)) / scale;
  const [w, h, k] = tier(d);
  const mirror = view.side && view.mirror, light = light2D(cam, mirror), seed = who.seed;
  const f2: FrontOpts = { ...fo, light, seed }, s2: SideOpts = { ...so, light, seed };
  const key = view.side ? `S|${who.okey}|${fkey(s2)}` : `F|${who.okey}|${fkey(f2)}`;
  return {
    key, x, y, z, scale, mirror,
    draw: (p) => (view.side ? bodySide(p, who.o, s2) : bodyFront(p, who.o, f2)),
    size: [w, h, k],
  };
};

/** soft multiply contact pool under the feet */
const CONTACT: [number, number, number] = [0.24, 0.2, 0.33];
const TAIL: [number, number, number] = [0.42, 0.44, 0.62];
const toSrgb = (v: number) => { const c = clamp01(v); return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; };
const hexOf = (c: [number, number, number], k: number) => "#" + c.map((v) => Math.round(255 * toSrgb(1 - (1 - v) * k)).toString(16).padStart(2, "0")).join("");
const blob = (out: Stage, x: number, y: number, z: number, sc = 1, k = 1) => {
  const hl = Math.hypot(SUN.x, SUN.z) || 1, ox = -SUN.x / hl, oz = -SUN.z / hl, rot = Math.atan2(-ox, -oz);
  if (LNAME === "day") {
    const el = Math.asin(Math.min(0.99, Math.max(0.1, SUN.y)));
    const len = Math.min(2.4, Math.max(0.5, 1.6 / Math.tan(el))) * sc, h = len + 0.55 * sc, c = 0.3 * h;
    const tc = hexOf(TAIL, k);
    out.fx.push({ key: `blob|shadow|${tc}`, cw: 128, ch: 256, draw: (p) => fxShadow(p, tc), x: x + ox * c, y: y + 0.018, z: z + oz * c,
      w: 0.72 * sc, h, flat: true, rot });
  }
  const cc = hexOf(CONTACT, k);
  out.fx.push({ key: `blob|contact|${cc}`, cw: 128, ch: 128, draw: (p) => fxContact(p, cc), x: x + ox * 0.03 * sc, y: y + 0.022, z: z + oz * 0.03 * sc,
    w: 0.52 * sc, h: 0.4 * sc, flat: true, rot });
};

export type Stage = { places: Place[]; fx: FxPlace[] };

// ---------------- actions: what a library action means on screen ----------------
/** base expression and body language per action; `u` is film time / film length */
const actOf = (a: Action, u: number, t: number) => {
  const settle = clamp01((u - 0.55) / 0.2);
  let expr: Expr = "smile_closed", headTilt = -2, tilt = 1.1 * Math.sin(2 * Math.PI * 0.24 * t + 0.6), look = 0.06;
  let wave: number | undefined;
  let pose: FrontOpts["pose"] = undefined;
  switch (a) {
    case "melambai":
      expr = settle > 0 ? "grin" : "smile";
      wave = -1.35 - 0.95 * Math.sin(2 * Math.PI * 1.75 * t);
      headTilt = -4;
      look = 0.12;
      break;
    case "tertawa":
      expr = u > 0.45 ? "laugh" : "grin";
      headTilt = -6;
      tilt = 1.8 * Math.sin(2 * Math.PI * 0.34 * t);
      look = 0.04;
      break;
    case "menunjuk":
      expr = "grin";
      wave = -2.6 + 0.06 * Math.sin(2 * Math.PI * 0.7 * t);
      headTilt = -3;
      look = 0.2;
      break;
    case "marah":
      // scolding: stern face, left hand on the hip, right arm jabbing at the culprit, body rocking forward
      expr = "stern";
      pose = "scold";
      wave = -2.2 + 0.35 * Math.sin(2 * Math.PI * 2.4 * t);
      headTilt = -2;
      tilt = 1.9 + 0.9 * Math.sin(2 * Math.PI * 1.1 * t);
      look = 0.22;
      break;
    case "kaget":
      expr = "shock";
      pose = "shock";
      headTilt = -5;
      tilt = -1.4;
      look = 0.02;
      break;
    case "takut":
      expr = "nervous";
      pose = "guard";
      headTilt = 3;
      tilt = -2.4;
      look = -0.18;
      break;
    case "usil":
      // the kid dragging a hand across the goods, leaning over them with a grin
      expr = "grin";
      pose = "sweep";
      wave = Math.sin(2 * Math.PI * 2.1 * t);
      headTilt = -3;
      tilt = -2.6;
      look = -0.26;
      break;
    case "malu":
      expr = "nervous";
      pose = "clasp";
      headTilt = 4;
      tilt = -1.2;
      look = -0.2;
      break;
    case "menawarkan":
      // sales mode: beaming, hoisting a piece of goods beside the head, other palm open toward the customer
      expr = "grin";
      pose = "offer";
      wave = Math.sin(2 * Math.PI * 1.5 * t);
      headTilt = -4;
      tilt = 1.3 + 0.8 * Math.sin(2 * Math.PI * 1.2 * t);
      look = -0.22;
      break;
    case "berlari":      expr = "grin";
      headTilt = -3;
      tilt = 2.6;
      break;
    case "bangun":
      // just woken: eyes still half shut, sitting up straighter and straighter
      expr = settle > 0.2 ? "nervous" : "dazed";
      headTilt = -3 + 3 * settle;
      tilt = 0.5 * Math.sin(2 * Math.PI * 0.3 * t);
      look = 0.02;
      break;
    case "panik":
      // the clock has registered: eyes wide, the whole body jittering
      expr = "shock";
      tilt = 2.2 * Math.sin(2 * Math.PI * 1.9 * t);
      headTilt = -2;
      look = 0.1;
      break;
    case "mandi":
      // the fastest shower in the school's history: eyes shut, scrubbing hard
      expr = "pained";
      tilt = 3.0 * Math.sin(2 * Math.PI * 2.6 * t);
      headTilt = 2;
      look = 0;
      break;
    case "berpakaian":
      // pulling the collar through: an arm up at the neck, the body twisting into the shirt
      expr = "nervous";
      tilt = 2.0 * Math.sin(2 * Math.PI * 1.2 * t);
      headTilt = -2;
      look = 0.16;
      pose = "reach";
      break;
    case "finish":
      // crossing the line with both arms up like a marathon winner who does not know the race was cancelled
      expr = settle > 0.4 ? "grin" : "shock";
      wave = -2.75 + 0.12 * Math.sin(2 * Math.PI * 2.2 * t);
      headTilt = -6;
      look = -0.08;
      break;
    case "tertunduk":
      // the truth lands: head lowered, eyes downcast, sheepish
      expr = "sheepish";
      headTilt = 5;
      tilt = 0.4;
      look = -0.22;
      break;
    case "sinyal":
      // the quest: phone hoisted high, waving it at the sky, eyes straining after every last bar
      expr = "nervous";
      pose = "signal";
      headTilt = -5;
      tilt = -1.8 + 1.5 * Math.sin(2 * Math.PI * 0.85 * t);
      look = 0.05;
      wave = Math.sin(2 * Math.PI * 1.3 * t);
      break;
    case "pesan":
      // the voice note: phone up by the chin, chin jutting, words tumbling out in a happy rush
      expr = "smile";
      pose = "record";
      headTilt = 4;
      tilt = 1.5 + 0.9 * Math.sin(2 * Math.PI * 0.7 * t);
      look = 0.1;
      wave = Math.sin(2 * Math.PI * 1.9 * t);
      break;
    case "duduk":
      // seated on the sofa, hands on the knees, waiting to be called on
      expr = "smile_closed";
      headTilt = -1;
      tilt = 0.4;
      look = 0.04;
      break;
    case "melayang":
      // floating a hand's width off the floor, arms reaching, the ghost stare
      expr = "teror";
      pose = "haunt";
      headTilt = 2;
      tilt = 1.6 * Math.sin(2 * Math.PI * 0.45 * t);
      look = 0.02;
      wave = Math.sin(2 * Math.PI * 0.8 * t);
      break;
    case "menghantui":
      // the polite haunt: a slow drift and a stare that never blinks
      expr = "teror";
      pose = "haunt";
      headTilt = -3;
      tilt = -1.8 + 1.4 * Math.sin(2 * Math.PI * 0.32 * t);
      look = 0.1;
      wave = Math.sin(2 * Math.PI * 0.6 * t);
      break;
    case "berjalan":
      expr = "smile_closed";
      headTilt = -2;
      tilt = 1.6;
      break;
    default:
      expr = settle > 0.6 && u > 0.72 ? "smile" : "smile_closed";
      headTilt = -2 + 1.4 * Math.sin(2 * Math.PI * 0.21 * t);
      break;
  }
  return { expr, headTilt, tilt, look, wave, pose };
};

/** everything with a face in shot `id` at time t, built from the script's cast */
export const stage = (tl: Timeline, t: number, cam: CamInfo): Stage => {
  const out: Stage = { places: [], fx: [] };
  const shot = tl.shots.find((s) => Math.round(t * FPS) >= s.a && Math.round(t * FPS) < s.b) ?? tl.shots[tl.shots.length - 1];
  const si = Math.max(0, tl.shots.indexOf(shot));
  LNAME = shot.light === "morning" ? "golden" : shot.light;
  findSun(cam, SUN);
  const u = clamp01(t / Math.max(0.001, tl.totalSeconds));

  // ---- storyboard scenes: each scene brings its own cast, blocking and effects; nobody from another scene is on set ----
  const run = tl.scenes[si];
  if (run && shot.scene) {
    const lt = Math.max(0, t - shot.a / FPS), castT = Math.min(lt, run.sec);
    const fxList = run.scene.fx ?? [];
    for (const ev of fxList) {
      const dt = lt - ev.at;
      const who = run.places.find((x) => x.ch.id === run.scene.focusCharacterId) ?? run.lead;
      const c = who ? who.at(castT) : ([0, 0, 0] as [number, number, number]);
      if (ev.kind === "ciprat") {
        if (dt < 0 || dt > 1.45) continue;
        const k = clamp01(dt / 1.4);
        out.fx.push({
          key: `fxSplash|${q(k, 24)}`, cw: 800, ch: 800, draw: (pen) => fxSplash(pen, k),
          x: c[0] + 0.1 * (ev.side ?? 1), y: 1.34, z: c[2] + 0.72, w: 2.7, h: 2.7, rot: 0,
        });
      } else if (ev.kind === "poof") {
        // the parents arrive in a puff of smoke: one soft grey bloom that swells and fades
        if (dt < 0 || dt > 1.05) continue;
        const k = clamp01(dt / 1.0);
        out.fx.push({
          key: `fxPuff|${q(k, 24)}`, cw: 300, ch: 300, draw: (pen) => fxPuff(pen, k),
          x: ev.x ?? c[0], y: 0.95, z: ev.z ?? c[2], w: 1.9, h: 1.9, rot: 0, soft: true,
        });
      }
    }
    for (const pl of run.places) {
      if (!pl.show(castT)) continue;
      const e = pl.e, ch = pl.ch, at = pl.at(castT), sc = ch.scale ?? 1;
      let act: Action = e.action;
      // the bucket has landed: the runner recoils, soaked, and drips through the rest of the scene - unless they are
      // in the middle of the signal quest, where the phone stays hoisted to the sky while they shiver, drenched
      const phoneAct = (a: Action) => a === "sinyal" || a === "pesan";
      const soaked = act !== "tidur" && fxList.some((ev) => ev.kind === "ciprat" && lt >= ev.at + 0.3);
      if (soaked && !phoneAct(act)) act = "takut";
      const tw = tl.props.script.twist;
      if (tw && e.characterId === tw.characterId && t >= tw.at) act = tw.action;
      const wet = soaked && phoneAct(act);
      if (act === "tidur") {
        // flat on the mattress, seen from straight above (camera `atas`): the card lies in the ground plane, head to -z
        const st = Math.round(castT * 30) / 30;
        const [w, h, kk] = tier(Math.max(1, cam.pos.distanceTo(tmp.set(at[0], 0.7, at[2])) / sc));
        out.places.push({
          key: `T|${ch.id}|${ch.seed}|${st.toFixed(3)}`, x: at[0], y: 0.84, z: at[2] + 475 * SU * sc, scale: sc, flat: true,
          size: [w, h, kk], draw: (pen) => topSleep(pen, ch.outfit, { t: st, seed: ch.seed }),
        });
        continue;
      }
      // a scene with a `to` target makes the signal hunt a sprint: phone hoisted high, legs marching down the lane
      const raisedRun = act === "sinyal" && !!e.to;
      const moving = act === "berjalan" || act === "berlari" || act === "finish" || act === "mandi" || raisedRun;
      const isRun = act === "berlari" || act === "finish" || raisedRun;
      const speed = isRun ? 2.6 : act === "mandi" ? 4.2 : 1.65;
      const phase = moving ? q((lt * speed) % 1, 120) : 0;
      const base = actOf(act, u, lt);
      const seated = act === "duduk";
      const floating = act === "melayang" || act === "menghantui";
      // a floating ghost hangs a hand's width above the floor and bobs there; the shroud keeps its arms bound
      const dy = floating ? 0.24 + 0.045 * Math.sin(2 * Math.PI * 0.75 * lt) : 0;
      const pose = ch.outfit.shroud ? "bound" : floating ? "haunt" : base.pose;
      // the phone poses keep their base expression, but when the speaker's own line turns to shock or fright (the
      // reveal), the smile drops on the spot while the phone stays raised / in hand
      const tone = phoneAct(act) && !wet ? spokenTone(tl.props.script, e.characterId, t) : null;
      const face: Expr = tone === "kaget" ? "shock" : tone === "takut" ? "nervous" : base.expr;
      const blink = lidAt(t, 31 + run.index * 13 + out.places.length * 7);
      const fo: FrontOpts = {
        mode: seated ? "duduk" : moving ? (isRun || act === "mandi" ? "march" : "stroll") : "stand",
        expr: wet ? "pained" : act === "berlari" ? "nervous" : face,   // a storyboard sprint is a panic run, not a victory lap
        headTilt: base.headTilt, tilt: wet ? base.tilt + 2.4 * Math.sin(2 * Math.PI * 2.4 * lt) : base.tilt, look: base.look,
        wave: base.wave, pose,
        blink, facing: e.facing, lift: isRun ? 70 : act === "mandi" ? 80 : 55, phase,
        prop: phoneAct(act) || e.prop === "phone" ? "phone" : act === "menawarkan" ? "ayam" : ch.prop === "spool" && !moving ? "spool" : null,
      };
      out.places.push(person(cam, { o: ch.outfit, okey: `${ch.id}|${ch.seed}`, seed: ch.seed }, at[0], at[1] + dy, at[2],
        { side: false, mirror: false }, fo, {}, sc));
      if (!floating) blob(out, at[0], at[1], at[2], sc);
    }
    return out;
  }

  // a scripted stall knock: the culprit freezes, the witnesses gasp, then everyone settles into the reaction the
  // next shot already asks for, so the cut into the last shot lands on a pose the story has earned
  const knockAt = tl.props.script.set?.find((s) => s.kind === "lapak-ayam")?.knockAt;
  const shotSec = tl.shotLen / FPS;
  const knockShot = knockAt !== undefined ? Math.min(2, Math.floor(knockAt / Math.max(0.001, shotSec))) : -1;
  // the mischief is a slow reach that only lands on the goods on the beat before the knock
  const lean = knockAt !== undefined ? clamp01((t - (knockAt - 1.9)) / 1.9) : 1;

  tl.cast.forEach((cp, i) => {
    const e = cp.entry, ch = cp.ch;
    const at = cp.at(t);
    const acts = tl.actsOf(e);
    let act = acts[si] ?? e.action;
    let back = 0;
    if (knockAt !== undefined && si === knockShot && t >= knockAt) {
      const next = acts[Math.min(acts.length - 1, si + 1)];
      const settleInto = (delay: number, fallback: Action) => {
        if (t < knockAt + delay) { act = "kaget"; return; }
        act = next === "takut" || next === "malu" || next === "marah" || next === "kaget" ? next : fallback;
      };
      if (act === "usil") {
        settleInto(0.45, "takut");
        // he backs off the stall while the basin is still rolling
        back = clamp01((t - knockAt - 0.45) / 0.4) * 0.18;
      } else if (act === "berdiri" || act === "berjalan" || act === "berlari") settleInto(0.7, "berdiri");
    }
    // the scripted plot twist: from `twist.at` on, that character drops the shot's action and plays the turn
    const tw = tl.props.script.twist;
    if (tw && e.characterId === tw.characterId && t >= tw.at) act = tw.action;
    const x = at[0], z = at[2] + back;
    const moving = act === "berjalan" || act === "berlari" || act === "panik" || act === "finish" || act === "mandi";
    const run = act === "berlari" || act === "panik" || act === "finish";
    const speed = run ? 2.6 : act === "mandi" ? 4.2 : 1.65;
    const phase = moving ? q((t * speed) % 1, 120) : 0;
    const { expr, headTilt, tilt, look, wave, pose } = actOf(act, u, t);
    const blink = lidAt(t, 31 + i * 7);
    const fo: FrontOpts = {
      mode: moving ? (run || act === "mandi" ? "march" : "stroll") : "stand", expr, headTilt, tilt, look, wave, pose,
      reach: act === "usil" ? lean : undefined,
      blink, facing: e.facing, lift: run ? 70 : act === "mandi" ? 80 : 55, phase,
      prop: act === "menawarkan" ? "ayam" : ch.prop === "spool" && !moving ? "spool" : null,
    };
    // the packs keep every speaker in the front drawing (profile is only for a hero turn): a library character is
    // always recognisable, whichever direction it walks
    out.places.push(person(cam, { o: ch.outfit, okey: `${ch.id}|${ch.seed}`, seed: ch.seed }, x, at[1], z,
      { side: false, mirror: false }, fo, {}, ch.scale));
    blob(out, x, at[1], z, ch.scale);
  });
  return out;
};
