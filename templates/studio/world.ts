// The studio set: one three.js scene built from a LocationSpec, posed per frame from a data-driven timeline (story.ts).
// Sawah is the kampung pack's golden-hour valley (terraces, warung, stilt houses, palms, volcano); Pasar pagi is a new
// morning market (tarpaulin stalls, baskets, bulbs). Both share the engine's two-tone shading, ink pass, lens and grade,
// so a studio film is drawn by exactly the same renderer as the hand-authored packs.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { staticFile } from "remotion";
import { Batch, V, lam, prop, quad, boxGeo, Kit } from "./build";
import { cloudHD } from "./paint";import { NOINK } from "./ink";
import { TONE, CHAR, untone, twoTone } from "./shade";
import { LIGHTS, LOOK, LightPreset } from "./lights";
import { Pool, Actor, Fx, stage, CamInfo } from "./cast";
import { FPS, Timeline, makeTimeline, shotsAt } from "./story";
import type { FilmProps, LocationSpec } from "./spec";
import {
  makeMats, Mats, groundQuad, bund, path, rumah, warung, lumbung, masjid, fence, laundry,
  palm, banana, bamboo, papaya, farmer, stook, clumpTex, strawClumpTex, los, keranjang, karung,
  lampu, smokeTex, discTex, haloTex, flagMat, signMat,
  wallClock, windowPane, ranjang, nakas, dinding, potBunga, tiang, gerbang, tongSampah,
  papanTulis, mejaGuru, kursi, sofa, lemariTrofi,
} from "./kit";

// ---------------- assets ----------------
const KENNEY = ["tree_oak", "tree_default", "tree_detailed", "tree_fat", "tree-high-round", "tree", "tree_cone",
  "plant_bushLarge", "plant_bushDetailed", "plant_bush", "hedge", "flower_redA", "flower_yellowA", "flower_purpleA",
  "grass_large", "grass"];
let kitP: Promise<Kit> | null = null;
export const loadKit = () => {
  if (!kitP) {
    const loader = new GLTFLoader();
    kitP = Promise.all(KENNEY.map((n) => loader.loadAsync(staticFile(`bridge/kenney/${n}.glb`)).then((g) => [n, g.scene] as const).catch(() => [n, null] as const)))
      .then((list) => Object.fromEntries(list.filter((e) => e[1]).map(([n, s]) => [n, s!])) as Kit);
  }
  return kitP;
};

const NEW_VOLCANO: [number, number, number, number, number, number] = [-460, -10, -1600, 330, 300, 1.25];

/** axis box from a Batch (world.ts lays out whole sets with it: walls, beds, gates) */
const box = (b: Batch, m: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tile = 0) =>
  b.add(boxGeo(V(x0, y0, z0), V(x1, y1, z1), tile), m);

class SetWorld {
  root = new THREE.Group();
  private tl: Timeline;
  private loc: LocationSpec;
  /** a market or a gang: the fog closes at 900 m instead of the valley's 4200 */
  private tight = false;
  /** an interior (bedroom): the fog closes just past the walls so the sky does not bleed through */
  private closed = false;
  private pool = new Pool();
  private actors: Actor[] = [];
  private fxs: Fx[] = [];
  private hemi: THREE.HemisphereLight; private sun: THREE.DirectionalLight; private fill: THREE.DirectionalLight;
  private sky: THREE.Mesh; private skyMat: THREE.ShaderMaterial;
  private fog = new THREE.Fog("#ffc47c", 45, 4200);
  private sunDisc: THREE.Sprite; private sunHalo: THREE.Sprite;
  private sunCache = new Map<number, THREE.Vector3>();
  private cloudMaps: Record<string, THREE.Texture[]>;
  private clouds: THREE.Mesh[] = [];
  private flag: THREE.Mesh | null = null;
  private plume: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; k: number }[] = [];
  private frustum = new THREE.Frustum();
  private m4 = new THREE.Matrix4(); private v = new THREE.Vector3(); private sph = new THREE.Sphere();
  /** a script's chicken stall: the table, the basin, the pieces and the time they were knocked over */
  private lapak: {
    grp: THREE.Group;
    basin: THREE.Group;
    pieces: { g: THREE.Group; start: THREE.Vector3; vel: THREE.Vector3; spin: THREE.Vector3; land: number }[];
    knockAt: number;
  } | null = null;

  constructor(props: FilmProps, kit: Kit, location?: LocationSpec) {
    this.tl = makeTimeline(props);
    this.loc = location ?? props.location;
    const R = this.root, M: Mats = makeMats();
    const pas = this.loc.kind === "pasar";
    // indoor and narrow sets: a short fog range keeps the lane's depth readable instead of fading into the horizon
    this.tight = this.loc.kind === "pasar" || this.loc.kind === "gang";
    this.closed = this.loc.kind === "kamar" || this.loc.kind === "ruangguru";
    // ---- sky + light ----
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { c0: { value: new THREE.Color() }, c1: { value: new THREE.Color() }, c2: { value: new THREE.Color() },
        c3: { value: new THREE.Color() }, c4: { value: new THREE.Color() }, e: { value: new THREE.Vector4() } },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 c0, c1, c2, c3, c4; uniform vec4 e; varying vec3 vP;
        void main(){ float el = asin(clamp(normalize(vP).y, -1.0, 1.0));
          vec3 c = mix(c0, c1, smoothstep(0.0, e.x, el));
          c = mix(c, c2, smoothstep(e.x, e.y, el));
          c = mix(c, c3, smoothstep(e.y, e.z, el));
          c = mix(c, c4, smoothstep(e.z, e.w, el));
          gl_FragColor = vec4(c, 1.0); }`,
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2600, 48, 24), this.skyMat);
    this.sky.renderOrder = -1; this.sky.frustumCulled = false; this.sky.layers.set(NOINK);
    R.add(this.sky);
    this.sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({ map: discTex(), color: new THREE.Color(6.0, 4.2, 2.2), fog: false, depthWrite: false }));
    this.sunHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: new THREE.Color(1, 1, 1), fog: false, depthWrite: false, depthTest: true,
      transparent: true, blending: THREE.AdditiveBlending }));
    this.sunDisc.renderOrder = -0.5; this.sunHalo.renderOrder = 5;
    for (const m of [this.sunDisc, this.sunHalo]) { m.frustumCulled = false; m.layers.set(NOINK); R.add(m); }
    this.hemi = new THREE.HemisphereLight("#cfe6ff", "#6c5c8c", 1.1);
    this.sun = new THREE.DirectionalLight("#fff0d6", 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.fill = new THREE.DirectionalLight("#9fb8ff", 0.35);
    R.add(this.hemi, this.sun, this.sun.target, this.fill, this.fill.target);
    this.cloudMaps = {
      day: [0, 1, 2, 3].map((k) => cloudHD(k, LOOK.day.cloud)),
      golden: [0, 1, 2, 3].map((k) => cloudHD(k, LOOK.golden.cloud)),
      morning: [0, 1, 2, 3].map((k) => cloudHD(k, LOOK.morning.cloud)),
    };
    const nCloud = pas ? 10 : 17;
    for (let i = 0; i < nCloud; i++) {
      const a = (i / nCloud) * Math.PI * 2 + 0.2, d = 900 + (i % 3) * 80;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.cloudMaps.golden[i % 4], color: new THREE.Color(1.05, 1.0, 1.0), transparent: true, depthWrite: false, fog: false }));
      const w = 240 + (i % 4) * 60;
      m.position.set(Math.cos(a) * d, 150 + (i % 4) * 55, Math.sin(a) * d); m.scale.set(w, w / 2.4, 1);
      m.layers.set(NOINK); this.clouds.push(m); R.add(m);
    }
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.cloudMaps.golden[(i + 1) % 4], color: new THREE.Color(1.0, 0.94, 0.9), transparent: true, depthWrite: false, fog: false }));
      const w = 300 + (i % 3) * 110;
      m.position.set(-620 + i * 250 + (i % 2) * 80, 205 + (i % 3) * 40, -950 - (i % 3) * 120);
      m.scale.set(w, w / 2.8, 1);
      m.layers.set(NOINK); this.clouds.push(m); R.add(m);
    }
    if (pas) this.buildPasar(kit, M);
    else if (this.loc.kind === "kamar") this.buildKamar(M);
    else if (this.loc.kind === "ruangguru") this.buildRuangGuru(M);
    else if (this.loc.kind === "gang") this.buildGang(kit, M);
    else if (this.loc.kind === "sekolah") this.buildSekolah(kit, M);
    else this.buildSawah(kit, M);
    // the chicken stall belongs to the primary set only (it is placed relative to the single-set cast timeline)
    if (this.loc.id === props.location.id) this.buildLapak(M);
  }

  // ---------------- sets ----------------
  /** golden-hour valley: the bund the cast stands on, flooded terraces, a village, palms, a smoking volcano */
  private buildSawah(kit: Kit, M: Mats) {
    const R = this.root, f = this.loc.props;
    const b = new Batch();
    groundQuad(b, -55, 55, -12.2, 20, 0, 32, 10, M.stubble);
    const TERR: { y: number; z0: number; z1: number; x: number }[] = [
      { y: -0.85, z0: -12.8, z1: -26, x: 78 },
      { y: -1.7, z0: -26.6, z1: -42, x: 98 },
      { y: -2.55, z0: -42.6, z1: -60, x: 120 },
      { y: -3.4, z0: -60.6, z1: -86, x: 150 },
      { y: -4.25, z0: -86.6, z1: -126, x: 190 },
    ];
    const wet = f.padi ? M.paddy : M.grass;
    let prevY = 0, prevZ = -12.2;
    for (const T of TERR) {
      groundQuad(b, -T.x, T.x, T.z1, T.z0, T.y, T.x / 4.5, (T.z0 - T.z1) / 4.5, wet);
      bund(b, -T.x, T.x, prevZ, prevY, T.y, M);
      prevY = T.y; prevZ = T.z1;
    }
    groundQuad(b, -2400, 2400, -2200, -126, -4.35, 900, 380, wet);
    path(b, [[1.2, 19], [0.6, 12], [-0.4, 6], [-1.4, 0], [-2.2, -6], [-2.0, -12]], 1.5, 0.022, M.pathDirt);
    b.build(R);
    this.stubble(R);

    const vb = new Batch();
    if (f.warung) warung(vb, -2.35, 0, -8.0, 2.8, 2.4, M, "ES TEH  ·  GORENGAN");
    for (const [hx, hz, hr, hh] of [[-2.2, -5.0, 0.55, 0.95], [6.2, -2.6, 0.5, 0.9], [-9.0, -1.2, 0.55, 0.95]] as const)
      stook(vb, hx, 0, hz, hr, hh, M);
    const HOUSES: [number, number, number, number, number, number, number, "thatch" | "tile"][] = [
      [-19.5, -1.7, -33.5, 5.4, 4.4, 2.2, 0.10, "thatch"],
      [-2.6, -1.7, -39.0, 4.6, 4.0, 2.1, -0.08, "thatch"],
      [-33.0, -2.55, -51.0, 5.0, 4.2, 2.2, 0.16, "thatch"],
      [9.5, -2.55, -55.0, 4.4, 3.8, 2.0, -0.12, "tile"],
      [22.0, -3.4, -66.0, 5.2, 4.2, 2.1, -0.2, "thatch"],
    ];
    for (let i = 0; i < Math.min(f.rumah, HOUSES.length); i++) {
      const [x, y, z, w, d, h, yw, roof] = HOUSES[i];
      rumah(vb, x, y, z, w, d, h, yw, M, roof);
    }
    lumbung(vb, -13.5, -2.55, -47.0, M);
    masjid(vb, -25.0, -3.4, -64.0, M);
    fence(vb, 7.4, -3.0, -0.4, 0, M);
    laundry(vb, -17.5, -1.7, -31.0, M);
    const PALMS: [number, number, number, number, number][] = [
      [-22.5, -0.85, -17.5, 11.0, 0.14], [23.5, -0.85, -17.0, 10.5, -0.12],
      [-27.0, -1.7, -30.0, 12.0, 0.10], [-5.5, -1.7, -33.0, 9.5, -0.08],
      [-38.0, -2.55, -46.0, 13.5, 0.12], [2.0, -2.55, -50.0, 12.0, -0.06],
      [-17.0, -3.4, -66.0, 14.5, 0.08], [-45.0, -3.4, -74.0, 15.5, 0.10],
      [14.0, -3.4, -72.0, 12.5, -0.10], [-54.0, -4.25, -92.0, 16.5, 0.06],
      [30.0, -4.25, -98.0, 15.0, -0.08], [-9.0, -0.85, -22.0, 9.0, 0.09],
    ];
    for (let i = 0; i < Math.min(f.palem, PALMS.length); i++) {
      const [x, y, z, h, lean] = PALMS[i];
      palm(vb, x, y, z, h, lean, 3 + i * 2, M);
    }
    banana(vb, -7.6, 0, -9.6, 2.4, 3, M);
    banana(vb, -6.2, -1.7, -35.5, 2.6, 5, M);
    banana(vb, -22.5, -2.55, -45.0, 2.5, 7, M);
    bamboo(vb, -30.5, -2.55, -45.5, 6, M);
    bamboo(vb, -1.5, -2.55, -49.0, 5, M);
    bamboo(vb, 11.5, -3.4, -64.0, 6, M);
    farmer(vb, -18.0, -0.85, -18.5, 0.6, M);
    farmer(vb, 13.5, -1.7, -31.0, -0.9, M);
    farmer(vb, -30.5, -2.55, -48.0, 2.2, M);
    papaya(vb, -16.0, -1.7, -30.0, 3.2, M);
    papaya(vb, 6.5, -2.55, -52.0, 3.0, M);
    const picks = ["plant_bushLarge", "plant_bushDetailed", "plant_bush"];
    const rr = (() => { let s = this.loc.seed * 977 + 13; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
    for (let i = 0; i < 26; i++) prop(vb, kit, picks[i % 3], -30 + rr() * 60, -0.9, -13.4 - rr() * 3.0, 0.7 + rr() * 0.5, rr() * 6);
    for (let i = 0; i < 18; i++) prop(vb, kit, picks[(i + 1) % 3], -26 + rr() * 52, -1.75, -27.2 - rr() * 2.5, 0.6 + rr() * 0.5, rr() * 6);
    for (const [x, z, fl] of [[-5.6, 5.2, "flower_redA"], [-6.4, 6.3, "flower_yellowA"], [-4.6, 7.0, "flower_purpleA"], [-7.2, 4.4, "flower_redA"]] as const)
      prop(vb, kit, fl, x, 0, z, 0.45);
    const trees = ["tree_oak", "tree_default", "tree_detailed", "tree_fat", "tree-high-round", "tree"];
    for (let i = 0; i < 34; i++) prop(vb, kit, trees[i % 6], -90 + rr() * 180, -3.4 + rr() * 0.5, -78 - rr() * 90, 7 + rr() * 5, rr() * 6);
    if (f.bendera) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6.2, 8), M.wood);
      pole.position.set(3.2, 3.1, -12.5); pole.castShadow = true; R.add(pole);
      this.flag = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.95, 12, 1), flagMat());
      this.flag.position.set(3.2, 5.55, -12.45); this.flag.castShadow = true; this.flag.frustumCulled = false;
      R.add(this.flag);
    }
    vb.build(R);
    this.mountain(R, NEW_VOLCANO, M.volcano);
    this.mountain(R, [-760, -8, -2050, 260, 210, 1.1], M.ridge);
    this.mountain(R, [330, -8, -2200, 300, 190, 1.0], M.ridge);
    const pt = smokeTex();
    for (let k = 0; k < 7; k++) {
      const mat = new THREE.MeshBasicMaterial({ map: pt, color: new THREE.Color(1.0, 0.94, 0.92), transparent: true, depthWrite: false, fog: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      m.layers.set(NOINK); m.frustumCulled = false;
      this.plume.push({ m, mat, k: k / 7 }); R.add(m);
    }
  }

  /** pasar pagi: packed earth, rows of tarpaulin stalls, sacks and baskets, bulbs overhead, houses and trees behind */
  private buildPasar(kit: Kit, M: Mats) {
    const R = this.root, f = this.loc.props;
    const b = new Batch();
    groundQuad(b, -80, 80, -110, 40, 0, 26, 34, M.dirt);
    // the cart track runs through the market, worn pale where feet and wheels cross it
    path(b, [[7.5, 22], [5.2, 10], [2.4, 0], [0.6, -12], [-1.2, -26]], 2.6, 0.02, M.pathDirt);
    b.build(R);
    this.weeds(R);

    const vb = new Batch();
    const n = Math.max(0, Math.min(12, f.los));
    const hues = [0, 1, 2, 2, 0, 1, 1, 2, 0, 1, 2, 0];
    for (let i = 0; i < n; i++) {
      const col = i % 4, row = Math.floor(i / 4);
      const sx = -8.1 + col * 5.4, sz = -3.6 - row * 5.6;
      los(vb, sx, 0, sz, 4.0, 3.0, this.loc.seed + i, M, hues[i]);
      // a basket and a sack beside each stall, and fruit laid out on a cloth in front
      keranjang(vb, sx - 0.9, 0, sz + 1.75, 0.26, M, i);
      karung(vb, sx + 1.2, 0, sz + 1.8, 0.85, M);
      vb.add(quad(V(sx - 1.0, 0.013, sz + 2.45), V(sx + 1.0, 0.013, sz + 2.45), V(sx + 1.0, 0.013, sz + 1.35), V(sx - 1.0, 0.013, sz + 1.35), 1, 1), i % 2 ? M.clothWhite : M.clothRed);
      for (let k = 0; k < 3; k++)
        vb.add(new THREE.SphereGeometry(0.15, 10, 8), [M.produceA, M.produceB, M.produceC][(i + k) % 3],
          new THREE.Matrix4().makeTranslation(sx - 0.55 + k * 0.55, 0.16, sz + 1.95));
      // cloth bolts hanging from the front purlin
      if (row === 0) for (let k = 0; k < 2; k++)
        vb.add(quad(V(sx - 0.35 + k * 0.7, 2.0, sz + 1.52), V(sx + 0.25 + k * 0.7, 2.0, sz + 1.52), V(sx + 0.25 + k * 0.7, 1.2, sz + 1.52), V(sx - 0.35 + k * 0.7, 1.2, sz + 1.52), 1, 1), (i + k) % 2 ? M.clothRed : M.clothWhite);
    }
    // produce laid out on the ground by the near stalls
    for (let i = 0; i < 4; i++) {
      const x = -7.0 + i * 4.5, z = -1.2;
      keranjang(vb, x, 0, z, 0.22, M, 20 + i);
    }
    // vendor mats spread out on the dirt between the stalls and the lane, so no stretch of ground is bare
    const MATS: [number, number, number, number][] = [
      [-5.2, 7.6, 0, 1.05], [5.6, 7.2, 1, 0.95], [-7.4, 10.6, 1, 0.85],
      [7.6, 10.2, 0, 0.9], [-3.9, 12.6, 0, 0.8], [4.1, 13.0, 1, 0.85],
    ];
    for (const [mx, mz, hue, s] of MATS) {
      vb.add(quad(V(mx - s, 0.014, mz + s * 0.72), V(mx + s, 0.014, mz + s * 0.72), V(mx + s, 0.014, mz - s * 0.72), V(mx - s, 0.014, mz - s * 0.72), 1, 1), hue ? M.clothWhite : M.clothRed);
      for (let k = 0; k < 6; k++)
        vb.add(new THREE.SphereGeometry(0.13 + (k % 2) * 0.03, 9, 7), [M.produceA, M.produceB, M.produceC][(k + hue) % 3],
          new THREE.Matrix4().compose(V(mx - s * 0.72 + k * (s * 0.29), 0.14, mz + (k % 3) * 0.18 - 0.18), new THREE.Quaternion(), V(1, 0.85, 1)));
      keranjang(vb, mx + s * 0.9, 0, mz - s * 0.7, 0.2, M, 40 + mx);
    }
    // sacks and baskets waiting to be carried in, scattered over the near ground
    for (const [x, z, s] of [[-3.1, 8.4, 0.95], [3.4, 8.1, 0.8], [-8.6, 8.8, 1.0], [8.9, 9.6, 0.9], [-1.9, 11.6, 0.85], [2.6, 12.2, 0.9]] as const) {
      karung(vb, x, 0, z, s, M);
      keranjang(vb, x + 0.9, 0, z + 0.4, 0.24, M, 60 + Math.round(x));
    }
    // a vendor's mat spread right at the near edge of the set: it sits low and out of focus, so the wide shot has a
    // foreground without anything blocking the cast
    for (const [mx, mz, hue, s] of [[-0.7, 5.4, 0, 0.95], [0.95, 6.6, 1, 0.85]] as const) {
      vb.add(quad(V(mx - s, 0.014, mz + s * 0.7), V(mx + s, 0.014, mz + s * 0.7), V(mx + s, 0.014, mz - s * 0.7), V(mx - s, 0.014, mz - s * 0.7), 1, 1), hue ? M.clothWhite : M.clothRed);
      keranjang(vb, mx + s * 0.8, 0, mz + s * 0.5, 0.16, M, 130 + Math.round(mx * 10));
      for (let k = 0; k < 6; k++)
        vb.add(new THREE.SphereGeometry(0.075, 8, 6), [M.produceA, M.produceB, M.produceC][(k + hue) % 3],
          new THREE.Matrix4().makeTranslation(mx - s * 0.7 + k * (s * 0.25), 0.085, mz + (k % 2) * 0.26 - 0.14));
    }
    if (f.warung) warung(vb, -11.5, 0, -3.0, 3.0, 2.6, M, "KOPI  ·  KLEPON");
    // bulbs strung over the walking lane between two poles, high enough to clear the cast
    for (const px of [-10.6, 10.6])
      vb.add(new THREE.CylinderGeometry(0.07, 0.1, 3.1, 6).translate(0, 1.55, 0), M.wood, new THREE.Matrix4().makeTranslation(px, 0, 2.0));
    lampu(vb, -10.6, 10.6, 2.0, 2.95, 16);
    // stilt houses and a mosque closing the far side of the market
    if (f.rumah > 0) rumah(vb, -14.5, 0, -24.0, 5.4, 4.4, 2.2, 0.10, M, "thatch");
    if (f.rumah > 1) rumah(vb, 12.5, 0, -26.0, 5.0, 4.2, 2.1, -0.12, M, "tile");
    if (f.rumah > 2) rumah(vb, -1.0, 0, -32.0, 4.6, 4.0, 2.0, 0.04, M, "thatch");
    rumah(vb, 30.0, 0, -22.0, 4.6, 4.0, 2.0, -0.3, M, "thatch");
    masjid(vb, 24.0, 0, -34.0, M);
    fence(vb, -9.5, -2.0, 14.0, 0, M);
    laundry(vb, 15.5, 0, -19.0, M);
    const PALMS: [number, number, number, number, number][] = [
      [-19.0, 0, -12.0, 12.0, 0.10], [18.5, 0, -10.0, 11.0, -0.12], [-24.0, 0, -25.0, 13.5, 0.08],
      [26.0, 0, -22.0, 12.5, -0.06], [-13.0, 0, -46.0, 14.0, 0.12], [9.0, 0, -42.0, 13.0, -0.10],
    ];
    for (let i = 0; i < Math.min(f.palem, PALMS.length); i++) {
      const [x, y, z, h, lean] = PALMS[i];
      palm(vb, x, y, z, h, lean, 5 + i * 2, M);
    }
    banana(vb, 10.5, 0, -6.5, 2.5, 4, M);
    papaya(vb, -16.0, 0, -8.0, 3.2, M);
    bamboo(vb, 22.0, 0, -18.0, 5, M);
    const picks = ["plant_bushLarge", "plant_bushDetailed", "plant_bush", "hedge"];
    const rr = (() => { let s = this.loc.seed * 613 + 7; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
    for (let i = 0; i < 22; i++) prop(vb, kit, picks[i % 4], -26 + rr() * 52, 0, -16 - rr() * 22, 0.7 + rr() * 0.6, rr() * 6);
    // the treeline closes the horizon: a market at dawn sits inside a village, not on a bare plain
    const trees = ["tree_oak", "tree_default", "tree_detailed", "tree_fat", "tree-high-round", "tree"];
    for (let i = 0; i < 26; i++) prop(vb, kit, trees[i % 6], -70 + rr() * 140, 0, -44 - rr() * 14, 7 + rr() * 5, rr() * 6);
    for (let i = 0; i < 24; i++) prop(vb, kit, trees[(i + 2) % 6], -90 + rr() * 180, 0, -60 - rr() * 30, 9 + rr() * 6, rr() * 6);
    for (let i = 0; i < 8; i++) prop(vb, kit, "grass_large", -20 + rr() * 40, 0, -1 + rr() * 18, 0.5 + rr() * 0.3, rr() * 6);
    // a big tree over the near stalls, and the merah putih by the entrance
    prop(vb, kit, "tree_fat", 20.0, 0, 3.0, 8.5, 0.6);
    prop(vb, kit, "tree_oak", -20.0, 0, 5.0, 9.0, 2.2);
    if (f.bendera) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6.2, 8), M.wood);
      pole.position.set(-4.5, 3.1, 8.0); pole.castShadow = true; R.add(pole);
      this.flag = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.95, 12, 1), flagMat());
      this.flag.position.set(-4.5, 5.55, 8.05); this.flag.castShadow = true; this.flag.frustumCulled = false;
      R.add(this.flag);
    }
    vb.build(R);
    this.mountain(R, [180, -6, -900, 260, 130, 1.15], M.ridge);
  }

  /** Bima's bedroom: one wall behind (clock, window, door), the bed on the right, the alarm clock on a nightstand.
   *  The set opens toward the camera, so the wide shot can see out of the door the kid is about to sprint through. */
  private buildKamar(M: Mats) {
    const R = this.root, f = this.loc.props, b = new Batch();
    groundQuad(b, -8, 8, -6, 12, 0, 10, 10, M.plank);
    dinding(b, 0, -3.0, 9.0, 2.9, 1.1, -2.2, M, M.plank);
    // the other two walls, raked back so they read as a corner without crowding the camera
    box(b, M.plank, -4.5, -4.34, 0, 2.9, -3.0, -6.0, 2);
    box(b, M.plank, 4.34, 4.5, 0, 2.9, -3.0, -6.0, 2);
    if (f.jam !== false) wallClock(b, 1.15, 2.2, -2.86, 0.46);
    windowPane(b, -1.6, 1.0, -2.86, 1.5, 1.35, M);
    ranjang(b, 2.35, 0, -1.55, 1.9, 2.3, M);
    nakas(b, 0.72, 0, -2.45, M);
    // a study desk in the near-left corner: books still closed, the chair pushed in
    box(b, M.plank, -3.5, -1.9, 0.72, 0.78, -1.35, -0.45, 1);
    for (const [dx, dz] of [[-3.42, -1.28], [-1.98, -1.28], [-3.42, -0.52], [-1.98, -0.52]] as const)
      box(b, M.wood, dx - 0.04, dx + 0.04, 0, 0.72, dz - 0.04, dz + 0.04);
    for (let i = 0; i < 4; i++) box(b, i % 2 ? M.clothRed : M.produceB, -3.3 + i * 0.28, -3.0 + i * 0.28, 0.78, 0.84, -1.05, -0.8, 0);
    for (const [cx, cz] of [[-2.7, -0.4], [-2.9, 0.1]] as const) {
      box(b, M.wood, cx - 0.24, cx + 0.24, 0.42, 0.47, cz - 0.22, cz + 0.22);
      box(b, M.wood, cx - 0.22, cx - 0.16, 0, 0.42, cz - 0.2, cz + 0.2);
      box(b, M.wood, cx + 0.16, cx + 0.22, 0, 0.42, cz - 0.2, cz + 0.2);
      box(b, M.wood, cx - 0.22, cx + 0.22, 0.47, 1.0, cz + 0.14, cz + 0.2);
    }
    // the uniform that will be pulled on in a hurry, hung on a hook on the right wall
    const uni = lam("sUniGrey", () => ({ color: "#a9aab0" }));
    b.add(quad(V(4.28, 1.5, -0.9), V(4.28, 1.5, 0.1), V(4.28, 2.35, 0.15), V(4.28, 2.35, -0.85)), uni);
    b.add(quad(V(4.26, 1.5, 0.05), V(4.26, 1.5, 0.95), V(4.26, 2.3, 0.95), V(4.26, 2.25, 0.1)), M.clothWhite);
    b.build(R);
  }

  /** the teacher room: whiteboard and clock behind, the teacher's desk on the left, the parents' sofa on the right.
   *  The fourth wall is open toward the camera, so the wide shot can hold both the desk and the sofa. */
  private buildRuangGuru(M: Mats) {
    const R = this.root, f = this.loc.props, b = new Batch();
    const wall = lam("sGuruWall", () => ({ color: "#ddd6c6" }));
    const wain = lam("sGuruWain", () => ({ color: "#b9a98b" }));
    const ceil = lam("sGuruCeil", () => ({ color: "#e4ded2", emissive: "#8d8779", emissiveIntensity: 0.8 }));
    groundQuad(b, -8, 8, -6, 12, 0, 10, 10, M.plank);
    // a tall room, so the wide shot never sees sky over the back wall; cream plaster instead of bedroom planks
    dinding(b, 0, -3.0, 9.0, 6.0, 1.0, 3.55, M, wall);
    box(b, wain, -4.5, 4.5, 0.14, 0.95, -2.9, -2.88, 0);
    box(b, wall, -4.5, -4.34, 0, 6.0, -3.0, -6.0, 2);
    box(b, wall, 4.34, 4.5, 0, 6.0, -3.0, -6.0, 2);
    // the doorway in the back wall is a closed wooden door
    const door = lam("sGuruDoor", () => ({ color: "#8a6a4a" }));
    box(b, door, 3.08, 4.02, 0.02, 2.06, -3.08, -3.0, 1);
    box(b, M.wood, 3.02, 3.1, 0, 2.12, -3.06, -2.98);
    box(b, M.wood, 4.0, 4.08, 0, 2.12, -3.06, -2.98);
    box(b, M.wood, 3.02, 4.08, 2.06, 2.14, -3.06, -2.98);
    b.add(new THREE.SphereGeometry(0.045, 8, 6), M.dark, new THREE.Matrix4().makeTranslation(3.2, 1.02, -2.96));
    if (f.papanTulis !== false) papanTulis(b, -2.6, 1.05, -2.86, 3.2, 1.3, M);
    // a framed visi-misi board high on the wall above the whiteboard, so the tall wall is not blank
    const bframe = lam("sGuruBoardFrame", () => ({ color: "#7a5c40" }));
    const bpaper = lam("sGuruBoardPaper", () => ({ color: "#f1ecdc" }));
    const bred = lam("sGuruBoardRed", () => ({ color: "#b9463c" }));
    const bink = lam("sGuruBoardInk", () => ({ color: "#5a6f86" }));
    box(b, bframe, -4.15, -1.15, 2.62, 4.32, -2.882, -2.84, 0);
    box(b, bpaper, -4.08, -1.22, 2.69, 4.25, -2.84, -2.83, 0);
    box(b, bred, -3.72, -1.9, 3.96, 4.09, -2.83, -2.82, 0);
    for (const [i, w, red] of [[0, 2.3, false], [1, 1.75, false], [2, 2.1, false], [3, 1.35, false], [4, 2.0, true]] as const)
      box(b, red ? bred : bink, -3.72, -3.72 + w, 3.64 - i * 0.22, 3.71 - i * 0.22, -2.83, -2.82, 0);
    // the clock sits above the trophy cabinet, leaving the wall over the sofa for a high window
    if (f.jam !== false) wallClock(b, 2.62, 2.3, -2.86, 0.32);
    windowPane(b, 0.9, 2.62, -2.86, 1.7, 1.15, M);
    if (f.sofa !== false) sofa(b, 0.9, -2.55, 2.2, M);
    mejaGuru(b, -2.5, -0.95, 1.8, 0.8, M);
    kursi(b, -2.5, -0.3, M);
    lemariTrofi(b, 2.5, -2.62, 0.72, 2.05, M);
    potBunga(b, 3.9, 0, 0.6, 1.3, M);
    potBunga(b, -3.95, 0, 0.4, 1.1, M);
    // the ceiling slab reaches out over the open fourth wall so no upward ray can slip over the back wall;
    // it does not cast shadows, so the sun still lights the room
    const cb = new Batch();
    cb.add(boxGeo(V(-4.5, 5.7, -6.4), V(4.5, 5.82, 6.5), 0, true), ceil);
    for (const lx of [-1.7, 1.7]) {
      const cord = lam("sGuruCord", () => ({ color: "#3a3330" }));
      const shade = lam("sGuruShade", () => ({ color: "#3f6f6a" }));
      const bulb = lam("sGuruBulb", () => ({ color: "#fff3cf", emissive: "#ffe6a8", emissiveIntensity: 0.9 }));
      box(cb, cord, lx - 0.012, lx + 0.012, 5.25, 5.7, -1.6 - 0.012, -1.6 + 0.012, 0);
      b.add(new THREE.CylinderGeometry(0.24, 0.1, 0.22, 12, 1, true), shade, new THREE.Matrix4().makeTranslation(lx, 5.14, -1.6));
      b.add(new THREE.SphereGeometry(0.075,10,8), bulb, new THREE.Matrix4().makeTranslation(lx, 5.06, -1.6));
    }
    cb.build(R, false);
    b.build(R);
  }

  /** the komplek's gang: a narrow lane walled in by two rows of houses, gates, laundry lines, poles and wires,
   *  with the school roof just showing over the far end */
  private buildGang(kit: Kit, M: Mats) {
    const R = this.root, f = this.loc.props, b = new Batch();
    groundQuad(b, -40, 40, -120, 40, 0, 22, 60, M.dirt);
    path(b, [[0, 24], [0.4, 10], [-0.3, -6], [0.2, -30], [0, -70]], 3.0, 0.02, M.stone);
    b.build(R);
    this.weeds(R, true);

    const vb = new Batch();
    const paint = ["#c9b49a", "#b8c6c0", "#d6c3a8", "#c2b3c9", "#cbb9a3"];
    const n = Math.max(0, Math.min(9, f.rumah || 5));
    for (let i = 0; i < n; i++) {
      const z = 2.5 - i * 4.6, side = i % 2 ? 1 : -1;
      // a one-storey house front along the lane: wall, gate, window, small awning
      const x0 = side * 2.6, x1 = side * 6.4;
      const mat = lam(`sGangWall${i % 5}`, () => ({ color: paint[i % 5] }));
      box(vb, mat, Math.min(x0, x1), Math.max(x0, x1), 0, 2.7, z - 2.0, z + 2.0, 3);
      box(vb, M.tile, Math.min(x0, x1) - 0.25, Math.max(x0, x1) + 0.25, 2.7, 2.95, z - 2.2, z + 2.2, 2);
      // gate + window on the lane face
      box(vb, M.dark, side * 2.6 - 0.03, side * 2.6 + 0.03, 0, 2.0, z - 0.9, z + 0.1, 0);
      box(vb, M.wood, side * 2.6 - 0.03, side * 2.6 + 0.03, 2.0, 2.1, z - 1.0, z + 0.2, 0);
      box(vb, M.dark, side * 2.6 - 0.03, side * 2.6 + 0.03, 1.1, 1.9, z + 0.7, z + 1.7, 0);
      box(vb, M.plank, side * 2.6 - 0.16, side * 2.6, 1.0, 1.05, z + 0.62, z + 1.78, 0);
      // a pot of flowers by the gate
      potBunga(vb, side * 2.25, 0, z + 1.15, 1.0 + (i % 3) * 0.12, M);
    }
    for (let i = 0; i < 4; i++) tiang(vb, i % 2 ? 2.15 : -2.15, 1.0 - i * 6.2, 7.2 + (i % 2) * 0.4, M);
    laundry(vb, -2.4, 0, -3.2, M);
    laundry(vb, 2.4, 0, -13.0, M);
    // washing lines across the lane, high enough to clear a sprinting schoolboy
    for (const [z, y] of [[-6.4, 3.5], [-16.2, 3.6]] as const) {
      vb.add(new THREE.CylinderGeometry(0.015, 0.015, 5.0, 4).rotateZ(Math.PI / 2), M.wood, new THREE.Matrix4().makeTranslation(0, y, z));
      for (let k = 0; k < 3; k++)
        vb.add(quad(V(-1.4 + k * 1.3, y, z), V(-0.6 + k * 1.3, y, z), V(-0.6 + k * 1.3, y - 0.55, z + 0.05), V(-1.4 + k * 1.3, y - 0.55, z + 0.05)), k % 2 ? M.clothRed : M.clothWhite);
    }
    // a row of motorbikes parked against the right wall, the way a gang always is
    for (let i = 0; i < 3; i++) {
      const x = 1.62, z = -1.2 - i * 1.0;
      for (const wz of [-0.42, 0.42]) vb.add(new THREE.TorusGeometry(0.26, 0.09, 6, 12), M.dark, new THREE.Matrix4().makeTranslation(x, 0.26, z + wz));
      box(vb, M.clothRed, x - 0.14, x + 0.14, 0.42, 0.78, z - 0.36, z + 0.36, 0);
      box(vb, M.dark, x - 0.1, x + 0.1, 0.78, 0.88, z - 0.3, z + 0.3, 0);
    }
    if (f.bendera) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 5.6, 8), M.wood);
      pole.position.set(-2.3, 2.8, -9.5); pole.castShadow = true; R.add(pole);
      this.flag = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.85, 12, 1), flagMat());
      this.flag.position.set(-1.62, 4.95, -9.45); this.flag.castShadow = true; this.flag.frustumCulled = false;
      R.add(this.flag);
    }
    // other houses behind, slowly receding: the lane does not end in a void
    const rr = (() => { let s = this.loc.seed * 733 + 11; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
    for (let i = 0; i < 10; i++) {
      const z = -24 - i * 5.5, x = (i % 2 ? 1 : -1) * (5.6 + rr() * 1.5);
      const mat = lam(`sGangWall${(i + 2) % 5}`, () => ({ color: paint[(i + 2) % 5] }));
      box(vb, mat, x - 2.4, x + 2.4, 0, 2.8, z - 2.1, z + 2.1, 3);
      box(vb, M.tile, x - 2.6, x + 2.6, 2.8, 3.05, z - 2.3, z + 2.3, 2);
      box(vb, M.dark, x - (x > 0 ? 2.43 : -2.37) - 0.03, x - (x > 0 ? 2.43 : -2.37) + 0.03, 0, 1.9, z - 0.7, z + 0.2, 0);
    }
    const trees = ["tree_oak", "tree_fat", "tree-high-round", "tree"];
    for (let i = 0; i < 12; i++) prop(vb, kit, trees[i % 4], -14 + rr() * 28, 0, -52 - rr() * 12, 7 + rr() * 4, rr() * 6);
    for (let i = 0; i < 6; i++) prop(vb, kit, "hedge", -9 + rr() * 18, 0, -40 - rr() * 8, 1.0 + rr() * 0.4, rr() * 6);
    vb.build(R);
    this.mountain(R, [120, -6, -760, 220, 100, 1.2], M.ridge);
  }

  /** SMA 1 Nusantara: the gate (closed or open), a flagged yard, the school's front block behind it */
  private buildSekolah(kit: Kit, M: Mats) {
    const R = this.root, f = this.loc.props, b = new Batch();
    // the school yard, raked back from the camera's side to the gate, and the lane beyond it
    groundQuad(b, -60, 60, -90, 50, 0, 30, 40, M.grass);
    path(b, [[0, 30], [0, 6], [0, -8]], 4.2, 0.02, M.stone);
    b.build(R);

    const vb = new Batch();
    gerbang(vb, 0, -1.4, 7.0, M, "SMA 1 NUSANTARA", f.gerbangTutup === true);
    // perimeter wall running off both pillars
    box(vb, M.stone, -30, -3.5, 0, 2.2, -1.3, -0.9, 1);
    box(vb, M.stone, 3.5, 30, 0, 2.2, -1.3, -0.9, 1);
    // a school block behind it, and the real gate: a roof, a row of windows and the name over the arch
    const wall = lam("sSchoolWall", () => ({ color: "#e4dcc8" }));
    box(vb, wall, -11, 11, 0, 7.2, -14, -7, 3);
    box(vb, M.tile, -12.0, 12.0, 7.2, 8.6, -15.0, -6.0, 3);
    for (const y of [1.6, 4.6]) for (let i = 0; i < 6; i++) {
      const x = -9.2 + i * 3.7;
      box(vb, M.dark, x - 0.75, x + 0.75, y, y + 1.7, -7.05, -6.98, 0);
      box(vb, M.plank, x - 0.85, x + 0.85, y - 0.08, y, -7.1, -6.95, 0);
    }
    box(vb, M.dark, -1.2, 1.2, 0, 2.6, -7.05, -6.98, 0);
    box(vb, M.plank, -1.0, 1.0, 2.6, 3.2, -7.2, -6.95, 0);
    const sg = new THREE.PlaneGeometry(6.4, 1.0);
    vb.add(sg, signMat("SMA 1 NUSANTARA", "BERBUAT BAIK UNTUK NEGARA"), new THREE.Matrix4().makeTranslation(0, 6.0, -6.96));
    // flag pole in the yard, and the ceremonial line of potted plants along the walk
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 8.0, 8), M.plank);
    pole.position.set(-4.6, 4.0, -4.0); pole.castShadow = true; R.add(pole);
    if (f.bendera) {
      this.flag = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.35, 14, 1), flagMat());
      this.flag.position.set(-3.53, 7.1, -3.95); this.flag.castShadow = true; this.flag.frustumCulled = false;
      R.add(this.flag);
    }
    for (let i = 0; i < 5; i++) {
      potBunga(vb, -2.6, 0, 1.0 - i * 1.5, 1.2, M);
      potBunga(vb, 2.6, 0, 1.0 - i * 1.5, 1.2, M);
    }
    tongSampah(vb, 2.9, 0, -0.2, M);
    tongSampah(vb, 2.9, 0, -1.4, M);
    // a couple of parked cars beyond the gate, and palms along the fence
    for (const [cx, cz, col] of [[12.5, -4.4, "#8f4a42"], [-12.0, -4.6, "#3f5f7a"]] as const) {
      const body = lam(`sCar${col}`, () => ({ color: col }));
      box(vb, body, cx - 1.0, cx + 1.0, 0.42, 0.95, cz - 2.0, cz + 2.0, 0);
      box(vb, body, cx - 0.85, cx + 0.85, 0.95, 1.5, cz - 1.1, cz + 1.1, 0);
      for (const [wx, wz] of [[-1.0, -1.3], [1.0, -1.3], [-1.0, 1.3], [1.0, 1.3]] as const)
        vb.add(new THREE.TorusGeometry(0.3, 0.11, 6, 12), M.dark, new THREE.Matrix4().makeTranslation(cx + wx, 0.3, cz + wz));
    }
    palm(vb, -16.0, 0, 4.0, 10.0, 0.12, 3, M);
    palm(vb, 17.5, 0, 3.0, 9.5, -0.1, 9, M);
    const rr = (() => { let s = this.loc.seed * 409 + 5; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
    const trees = ["tree_oak", "tree_default", "tree_fat", "tree-high-round"];
    for (let i = 0; i < 14; i++) prop(vb, kit, trees[i % 4], -30 + rr() * 60, 0, -26 - rr() * 10, 8 + rr() * 4, rr() * 6);
    // the hedges flank the entry walk (clear of the gate, the kids and the camera's push-in)
    for (let i = 0; i < 8; i++) prop(vb, kit, "hedge", (i % 2 ? 1 : -1) * (5.2 + rr() * 8), 0, 0.4 + rr() * 1.6, 0.9 + rr() * 0.3, rr() * 6);
    vb.build(R);
    // the yard's grass tufts, clear of the walk between the gate and the front door
    this.weeds(R, true);
    this.mountain(R, [200, -6, -900, 280, 120, 1.15], M.ridge);
  }

  /** the script's chicken stall: table, cloth, chopping board, basin of raw chicken, painted sign above the vendor */
  private buildLapak(M: Mats) {
    const sp = this.tl.props.script.set?.find((s) => s.kind === "lapak-ayam");
    if (!sp) return;
    const lead = this.tl.lead;
    const grp = new THREE.Group();
    // stand the counter where the vendor actually is when the sale happens, so a vendor who walks in still ends up behind
    // it (their script `at` is only the start of the walk)
    const at = lead.at(sp.knockAt ?? this.tl.shotLen / FPS);    grp.position.set(at[0], 0, at[2] + 0.68);
    this.root.add(grp);

    const b = new Batch();
    for (const sx of [-0.82, 0.82]) for (const sz of [-0.24, 0.24])
      b.add(new THREE.CylinderGeometry(0.045, 0.055, 0.8, 8).translate(0, 0.4, 0), M.wood, new THREE.Matrix4().makeTranslation(sx, 0, sz));
    b.add(boxGeo(V(-0.95, 0.78, -0.32), V(0.95, 0.82, 0.32), 2), M.plank);
    // the cloth hangs over the customer side, stopping below the tabletop so the board and the goods stay visible
    b.add(boxGeo(V(-0.95, 0.3, 0.3), V(0.95, 0.79, 0.335), 0), M.clothRed);
    // chopping board on the vendor's side
    b.add(boxGeo(V(-0.8, 0.84, -0.2), V(-0.06, 0.865, 0.2), 0), M.wood);
    // two bamboo posts and the painted board above the vendor's head
    for (const sx of [-0.92, 0.92])
      b.add(new THREE.CylinderGeometry(0.03, 0.035, 1.75, 6).translate(0, 0.875, 0), M.bamboo, new THREE.Matrix4().makeTranslation(sx, 0.82, -0.3));
    b.add(new THREE.CylinderGeometry(0.028, 0.028, 1.9, 6).rotateZ(Math.PI / 2), M.bamboo, new THREE.Matrix4().makeTranslation(0, 2.56, -0.3));
    b.add(new THREE.PlaneGeometry(1.7, 0.62), signMat("AYAM POTONG", "SEGAR"), new THREE.Matrix4().makeTranslation(0, 2.2, -0.29));
    b.build(grp);

    const MEAT = lam("sMeat", () => ({ color: "#dd8b73" }));
    const SKIN = lam("sSkin", () => ({ color: "#f4d9a3" }));
    const BONE = lam("sBone", () => ({ color: "#f2e6cc" }));
    const BASIN = lam("sBasin", () => ({ color: "#cfe0e6", side: THREE.DoubleSide }));
    // the basin is open, so a tipped one reads as a tipped basin instead of a pale disc
    const basin = new THREE.Group();
    basin.position.set(0.44, 0.82, 0);
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.25, 0.2, 18, 1, true), BASIN);
    shell.position.y = 0.1; shell.castShadow = true; shell.receiveShadow = true; basin.add(shell);
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.25, 18).rotateX(-Math.PI / 2), BASIN);
    bottom.position.y = 0.004; bottom.castShadow = true; basin.add(bottom);
    grp.add(basin);

    // raw chicken: a flattened flesh blob with a short bone, five on the board and three in the basin
    const STARTS: [number, number, number, number][] = [
      [-0.64, 0.92, 0.0, 1.0], [-0.49, 0.925, 0.11, 0.94], [-0.34, 0.92, -0.09, 1.05], [-0.19, 0.925, 0.03, 0.92], [-0.57, 0.925, -0.13, 0.86],
      [0.35, 0.96, -0.05, 0.9], [0.46, 0.97, 0.06, 1.0], [0.53, 0.96, -0.06, 0.85],
    ];
    const pieces: { g: THREE.Group; start: THREE.Vector3; vel: THREE.Vector3; spin: THREE.Vector3; land: number }[] = [];
    STARTS.forEach(([px, py, pz, s], i) => {
      const g = new THREE.Group();
      g.position.set(px, py, pz); g.scale.setScalar(s * 1.12); g.rotation.y = (i % 3 - 1) * 0.4;
      const flesh = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), MEAT);
      flesh.scale.set(1.55, 0.8, 1.1); flesh.castShadow = true; flesh.receiveShadow = true; g.add(flesh);
      // a paler patch of skin on top, so a piece reads as chicken instead of a pebble
      const skin = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), SKIN);
      skin.position.set(-0.014, 0.03, 0.005); skin.scale.set(1.5, 0.45, 1.15); skin.castShadow = true; g.add(skin);
      const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.13, 6), BONE);
      bone.position.set(0.085, 0.024, 0); bone.rotation.z = -Math.PI / 2; bone.castShadow = true; g.add(bone);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.021, 7, 6), BONE);
      knob.position.set(0.148, 0.024, 0); knob.castShadow = true; g.add(knob);
      grp.add(g);
      const inBasin = i >= 5, dir = i % 2 ? 1 : -1;
      const vel = new THREE.Vector3(
        (inBasin ? 0.5 : 0.22) * dir + (i % 3) * 0.1,
        (inBasin ? 1.9 : 1.45) + (i % 4) * 0.16,
        (inBasin ? 1.2 : 0.75) + (i % 3) * 0.18,
      );
      const land = (vel.y + Math.sqrt(vel.y * vel.y + 19.6 * (py - 0.065))) / 9.8;
      const spin = new THREE.Vector3(3 + (i % 3), 2 + (i % 4), 1.5 + (i % 5));
      pieces.push({ g, start: g.position.clone(), vel, spin, land });
    });
    this.lapak = { grp, basin, pieces, knockAt: sp.knockAt ?? Infinity };
  }

  /** cone-ish mountain with an angular, cratered profile (unlit: it is a silhouette at 1.6 km) */
  private mountain(R: THREE.Object3D, spec: [number, number, number, number, number, number], mat: THREE.Material) {
    const [x, y, z, rad, h, xr] = spec;
    const pts: THREE.Vector2[] = [];
    const prof: [number, number][] = [[1.0, 0], [0.94, 0.07], [0.82, 0.2], [0.66, 0.38], [0.47, 0.57], [0.30, 0.72], [0.18, 0.83], [0.11, 0.9], [0.075, 0.95], [0.13, 0.975], [0.075, 0.99], [0.0, 1.0]];
    for (const [r, v] of prof) pts.push(new THREE.Vector2(r * rad, v * h));
    const g = new THREE.LatheGeometry(pts, 72);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
      const th = Math.atan2(pz, px), f = 1 + 0.07 * Math.sin(3 * th + 1.2) + 0.045 * Math.sin(7 * th + 0.4) + 0.03 * Math.sin(13 * th + 2.1);
      p.setXYZ(i, px * f * xr, py, pz * f);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z); m.layers.set(NOINK); m.frustumCulled = false;
    R.add(m);
  }

  /** rice clumps in the near field (alpha cards, no ink) */
  private clumps(R: THREE.Object3D, N = 700, y = 0, z0 = -10.8) {
    const tex = clumpTex();
    const mat = twoTone(new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.42, side: THREE.DoubleSide }));
    const planes = [0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => {
      const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
      g.rotateY(a); return g;
    });
    const geo = mergeGeometries(planes, false);
    const im = new THREE.InstancedMesh(geo, mat, N);
    im.castShadow = false; im.receiveShadow = true; im.layers.set(NOINK);
    let s = 2024; const rr = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    let i = 0, guard = 0;
    while (i < N && guard++ < N * 6) {
      const x = -30 + rr() * 60, z = z0 + rr() * 22;
      if (Math.abs(x) < 3.4 && z > -1.5) continue;
      const sc = 0.16 + rr() * 0.2;
      pos.set(x, y, z); q.setFromAxisAngle(V(0, 1, 0), rr() * 6.28); scl.set(sc * (1 + rr() * 0.5), sc, sc);
      im.setMatrixAt(i, m4.compose(pos, q, scl));
      i++;
    }
    im.count = i;
    im.instanceMatrix.needsUpdate = true;
    R.add(im);
  }

  /** short dry straw tufts all over the harvested bund: gives the near field texture in sun and shade */
  private stubble(R: THREE.Object3D) {
    const tex = strawClumpTex();
    const mat = twoTone(new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.42, side: THREE.DoubleSide }));
    const planes = [0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => {
      const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
      g.rotateY(a); return g;
    });
    const geo = mergeGeometries(planes, false);
    const N = 1300;
    const im = new THREE.InstancedMesh(geo, mat, N);
    im.castShadow = false; im.receiveShadow = true; im.layers.set(NOINK);
    let s = 4321; const rr = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    const cols = ["#d7bd78", "#c6a75c", "#e2cb8c"].map((c) => new THREE.Color(c));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    let i = 0, guard = 0;
    while (i < N && guard++ < N * 6) {
      const x = -26 + rr() * 52, z = -10.8 + rr() * 22.5;
      const px = 1.2 - 0.103 * (19 - z);
      if (Math.abs(x - px) < 1.5) continue;
      if (x > -4.4 && x < -0.3 && z > -9.4 && z < -6.6) continue;
      const sc = 0.13 + rr() * 0.17;
      pos.set(x, 0, z); q.setFromAxisAngle(V(0, 1, 0), rr() * 6.28); scl.set(sc * (1 + rr() * 0.5), sc, sc);
      im.setMatrixAt(i, m4.compose(pos, q, scl));
      im.setColorAt(i, cols[i % 3]);
      i++;
    }
    im.count = i;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    R.add(im);
  }

  /** short dry tufts over the packed earth: keeps the market floor from reading as a flat plane */
  private weeds(R: THREE.Object3D, keepClear = false) {
    const tex = strawClumpTex();
    const mat = twoTone(new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide }));
    const planes = [0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => {
      const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
      g.rotateY(a); return g;
    });
    const geo = mergeGeometries(planes, false);
    const N = 1500;
    const im = new THREE.InstancedMesh(geo, mat, N);
    im.castShadow = false; im.receiveShadow = true; im.layers.set(NOINK);
    let s = 8123; const rr = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    const cols = ["#c9ad72", "#b89a5e", "#d8bf85", "#a89468"].map((c) => new THREE.Color(c));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    let i = 0, guard = 0;
    while (i < N && guard++ < N * 6) {
      const x = keepClear ? -7 + rr() * 14 : -18 + rr() * 36;
      const z = keepClear ? -2 + rr() * 20 : -3.0 + rr() * 20;
      // keep the walking lane and the stall fronts clear
      const lx = 0.4 - 0.05 * z;
      if (Math.abs(x - lx) < (keepClear ? 1.6 : 1.1)) continue;
      const sc = 0.09 + rr() * 0.11;
      pos.set(x, 0, z); q.setFromAxisAngle(V(0, 1, 0), rr() * 6.28); scl.set(sc * (1 + rr() * 0.6), sc, sc);
      im.setMatrixAt(i, m4.compose(pos, q, scl));
      im.setColorAt(i, cols[i % 4]);
      i++;
    }
    im.count = i;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    R.add(im);
  }

  /** camera-relative sun, frozen per shot */
  private shotSun(id: number, L: LightPreset) {
    let v = this.sunCache.get(id);
    if (v) return v;
    const s = this.tl.shots[id - 1];
    let fx = 0, fz = 0;
    for (let f = s.a; f < s.b; f += 3) {
      const c = this.tl.camAt(id, f), x = c.look[0] - c.pos[0], z = c.look[2] - c.pos[2], n = Math.hypot(x, z) || 1;
      fx += x / n; fz += z / n;
    }
    const n = Math.hypot(fx, fz) || 1; fx /= n; fz /= n;
    const az = THREE.MathUtils.degToRad(L.az), el = THREE.MathUtils.degToRad(L.el);
    const hx = fx * Math.cos(az) - fz * Math.sin(az), hz = fz * Math.cos(az) + fx * Math.sin(az);
    v = new THREE.Vector3(hx * Math.cos(el), Math.sin(el), hz * Math.cos(el)).normalize();
    this.sunCache.set(id, v);
    return v;
  }

  private actor(i: number) { while (this.actors.length <= i) this.actors.push(new Actor(this.root)); return this.actors[i]; }
  private fx(i: number) { while (this.fxs.length <= i) this.fxs.push(new Fx(this.root)); return this.fxs[i]; }

  update(f: number, cam: THREE.PerspectiveCamera, scene: THREE.Scene) {
    const tl = this.tl;
    const id = shotsAt(tl, f), t = f / FPS;
    const s = tl.shots[id - 1], light = s.light, L = LIGHTS[light];
    // ---- camera ----
    const c = tl.camAt(id, f);
    cam.position.set(...c.pos); cam.up.set(...(c.up ?? [0, 1, 0])); cam.lookAt(...c.look); cam.rotateZ(c.roll);
    cam.fov = c.fov; cam.near = 0.2; cam.far = 8000; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const focus = V(...c.look), dist = cam.position.distanceTo(focus);
    cam.layers.enable(NOINK);
    // ---- light rig ----
    const K = LOOK[light], sunDir = this.shotSun(id, L);
    this.hemi.color.set(L.sky); this.hemi.groundColor.set(L.ground); this.hemi.intensity = L.hemiI;
    this.sun.color.set(L.sunCol); this.sun.intensity = L.sunI;
    let Rr = THREE.MathUtils.clamp(dist * 1.15 + 8, 14, 110);
    if (light !== "day") Rr = Math.max(Rr, 32);
    this.sun.position.copy(focus).addScaledVector(sunDir, 260); this.sun.target.position.copy(focus);
    const sc = this.sun.shadow.camera;
    sc.left = -Rr; sc.right = Rr; sc.top = Rr; sc.bottom = -Rr; sc.near = 20; sc.far = 560; sc.updateProjectionMatrix();
    this.sun.shadow.bias = L.bias; this.sun.shadow.normalBias = L.normalBias * (Rr / 12);
    this.fill.intensity = 0;
    TONE.uLitCol.value.set(...L.lit); TONE.uShadeCol.value.set(...L.shade); TONE.uShadeLift.value.set(...L.lift);
    TONE.uLambert.value = L.lambert; TONE.uSideK.value = L.sideK; TONE.uTerm.value = L.term; TONE.uBounce.value.set(...K.bounce); TONE.uSat.value = K.sat;
    CHAR.uCharTint.value.set(...L.charTint); CHAR.uCharShade.value = L.charShade; CHAR.uGrad.value = L.charGrad;
    CHAR.uBodyGrad.value = L.bodyGrad; CHAR.uSideTint.value.set(...L.sideTint);
    // ---- sky, fog, sun, clouds ----
    const su = this.skyMat.uniforms;
    K.sky.c.forEach((h, i) => untone(h, su["c" + i].value));
    const e = K.sky.e.map((deg) => THREE.MathUtils.degToRad(deg));
    su.e.value.set(e[1], e[2], e[3], e[4]);
    this.sky.position.copy(cam.position);
    untone(L.fog, this.fog.color);
    this.fog.near = this.closed ? 14 : 46;
    // a narrow lane closes at ~42 m; the far end is open sky, so past the fog range the ground and the far blocks must
    // fade into the same colour instead of blending toward the distant background (which is what put a grey haze behind
    // the close shots). Fogging to the sky's horizon colour does it with no extra work.
    this.fog.far = this.closed ? 70 : this.tight ? 900 : 4200;
    if (this.tight) this.fog.color.lerp(new THREE.Color("#e9dcc6"), 0.55);
    scene.fog = this.fog; scene.background = null;
    const showSun = light !== "day";
    this.sunDisc.visible = this.sunHalo.visible = showSun;
    if (showSun) {
      this.sunDisc.material.depthTest = true;
      this.sunHalo.material.depthTest = true;
      this.sunDisc.renderOrder = 4; this.sunHalo.renderOrder = 5;
      this.sunDisc.position.copy(cam.position).addScaledVector(sunDir, 1800);
      this.sunDisc.scale.setScalar(2 * 1800 * Math.tan(THREE.MathUtils.degToRad(1.7)));
      this.sunHalo.position.copy(this.sunDisc.position); this.sunHalo.scale.setScalar(2 * 1800 * Math.tan(THREE.MathUtils.degToRad(17)));
      (this.sunHalo.material as THREE.SpriteMaterial).color.set(L.sunDisc).multiplyScalar(1.05);
    }
    for (let i = 0; i < this.clouds.length; i++) {
      const m = this.clouds[i], mat = m.material as THREE.MeshBasicMaterial;
      m.lookAt(cam.position.x, m.position.y, cam.position.z);
      mat.map = this.cloudMaps[light][i % 4];
    }
    // ---- flag ----
    if (this.flag) {
      const fp = this.flag.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < fp.count; i++) {
        const u = (i % 13) / 12, y = i < 13 ? 0.5 : -0.5;
        fp.setXYZ(i, -u * 1.5, y + 0.04 * u * Math.sin(t * 4.2 - u * 3), 0.18 * u * Math.sin(t * 5.6 - u * 5));
      }
      fp.needsUpdate = true;
    }
    // ---- volcano plume ----
    const crater = V(-460, 286, -1600);
    for (const p of this.plume) {
      const u = (t * 0.06 + p.k) % 1, sz = 34 + u * 96;
      p.m.position.set(crater.x - u * 60, crater.y + u * 120, crater.z + u * 28);
      p.m.scale.set(sz, sz * 1.25, 1);
      p.m.quaternion.copy(cam.quaternion);
      p.mat.opacity = 0.42 * (1 - u) ** 1.15;
    }
    // ---- cast ----
    const right = V(0, 0, 0).setFromMatrixColumn(cam.matrixWorld, 0);
    const st = stage(tl, t, { pos: cam.position, right, sun: sunDir });
    this.frustum.setFromProjectionMatrix(this.m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const tint = light === "golden" ? "#ffcf9e" : light === "morning" ? "#ffe6c4" : "#ffffff";
    let ai = 0;
    const used: Actor[] = [];
    for (const p of st.places) {
      const sc2 = p.scale ?? 1;
      if (!this.frustum.intersectsSphere(this.sph.set(this.v.set(p.x, p.y + 1.1 * sc2, p.z), 4.5))) continue;
      const a = this.actor(ai++);
      const [w, h, kk] = p.size ?? [300, 500, 0.5];
      a.r = this.pool.req(p.key, w, h, kk, p.draw);
      a.mesh.visible = true;
      if (p.flat) {
        // lying card on the ground plane (overhead sleeper): design-up (+y) points to -z, head toward the headboard
        a.mesh.position.set(p.x, p.y, p.z);
        a.mesh.rotation.set(-Math.PI / 2, 0, 0);
        a.mesh.scale.set(sc2, sc2, sc2);
      } else {
        a.mesh.position.set(p.x, p.y, p.z);
        a.mesh.rotation.set(0, p.yaw ?? Math.atan2(cam.position.x - p.x, cam.position.z - p.z), p.roll ?? 0);
        a.mesh.scale.set(p.mirror ? -sc2 : sc2, sc2, sc2);
      }
      if (a.mat.emissiveMap) a.mat.emissive.set(tint);
      a.mesh.castShadow = L.actorShadow;
      used.push(a);
    }
    for (let i = ai; i < this.actors.length; i++) this.actors[i].mesh.visible = false;
    let fi = 0;
    const fused: Fx[] = [];
    for (const p of st.fx) {
      if (!this.frustum.intersectsSphere(this.sph.set(this.v.set(p.x, p.y, p.z), Math.max(p.w, p.h)))) continue;
      const e = this.fx(fi++);
      e.r = this.pool.req(p.key, p.cw, p.ch, 1, p.draw);
      e.use(!!p.soft);
      e.mesh.visible = true;
      e.mesh.position.set(p.x, p.y, p.z);
      if (p.flat) e.mesh.rotation.set(-Math.PI / 2, 0, p.rot ?? 0);
      else { e.mesh.quaternion.copy(cam.quaternion); e.mesh.rotateZ(p.rot ?? 0); }
      e.mesh.scale.set(p.w, p.h, 1);
      fused.push(e);
    }
    for (let i = fi; i < this.fxs.length; i++) this.fxs[i].mesh.visible = false;
    // ---- the script's chicken stall: the basin tips, the pieces arc to the ground ----
    if (this.lapak) {
      const dt = t - this.lapak.knockAt;
      if (dt > 0) {
        // the table takes the hit first: a short damped rock that dies away while the basin is still falling
        const G = this.lapak.grp, damp = Math.exp(-4.5 * dt);
        G.rotation.z = 0.042 * Math.sin(dt * 38) * damp;
        G.rotation.x = 0.018 * Math.sin(dt * 31 + 0.8) * damp;
        const B = this.lapak.basin;
        const tip = Math.min(1, dt / 0.32);
        B.rotation.x = 1.35 * tip;
        if (dt > 0.32) {
          const d = dt - 0.32;
          B.position.y = Math.max(0.1, 0.84 - 4.9 * d * d);
          B.position.z = Math.min(0.62, 1.15 * d);
        }
        for (const p of this.lapak.pieces) {
          const e = Math.min(dt, p.land);
          const y = p.start.y + p.vel.y * e - 4.9 * e * e;
          p.g.position.set(p.start.x + p.vel.x * e, Math.max(0.065, y), p.start.z + p.vel.z * e);
          if (dt >= p.land) p.g.rotation.set(0, p.spin.y * p.land, 0);
          else p.g.rotation.set(p.spin.x * dt, p.spin.y * dt, p.spin.z * dt);
        }
      }
    }
    this.pool.flush();
    for (const a of used) a.bind();
    for (const e of fused) e.bind();
    return focus;
  }
}

/** the studio world of a film: one complete lit set per distinct location (a multi-scene film cuts between them),
 *  with only the current shot's set visible so its lights, sky and fog are the ones that apply */
export class World {
  root = new THREE.Group();
  private tl: Timeline;
  private sets = new Map<string, SetWorld>();
  private active: SetWorld | null = null;
  constructor(props: FilmProps, kit: Kit) {
    this.tl = makeTimeline(props);
    const seen = new Set<string>();
    for (const loc of [props.location, ...(props.locations ?? [])]) {
      if (seen.has(loc.id)) continue;
      seen.add(loc.id);
      const w = new SetWorld(props, kit, loc);
      w.root.visible = false;
      this.sets.set(loc.id, w);
      this.root.add(w.root);
    }
  }
  update(f: number, cam: THREE.PerspectiveCamera, scene: THREE.Scene) {
    const shot = this.tl.shots[Math.max(0, shotsAt(this.tl, f) - 1)] ?? this.tl.shots[0];
    const w = this.sets.get(shot.locationId) ?? (this.sets.values().next().value as SetWorld | undefined);
    if (!w) return new THREE.Vector3();
    if (this.active !== w) {
      for (const s of this.sets.values()) s.root.visible = s === w;
      this.active = w;
    }
    return w.update(f, cam, scene);
  }
}
