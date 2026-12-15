// "Layang-layang di Sawah": the whole place as one three.js scene at golden hour.
// Terraced paddies stepping down toward a valley, a Javanese village of stilt houses on the middle terraces, coconut
// palms, bananas and bamboo, a smoking volcano on the horizon, and a boy's kite climbing over it all.
// update(id, f, camera) poses everything for shot `id` at frame f (a pure function of id + f): the camera and light
// rig, the golden sky, the kite, its string and tail, the flag and the volcano plume, then the cast cards.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { staticFile } from "remotion";
import { Batch, boxGeo, V, lam, prop, Kit, quad, tri } from "./build";
import { ctex, rep, grassHD, planksHD, stoneHD, cloudHD } from "./paint";
import { Pen } from "./toon";
import { LIGHTS, LOOK, LightPreset } from "./lights";
import { TONE, CHAR, untone, twoTone } from "./shade";
import { NOINK } from "./ink";
import { Pool, Actor, Fx, stage, CamInfo } from "./cast";
import { FPS, D0, SHOTS, BEATS, camAt, kiteAt, KIDT, FOREGROUND, V3, clamp01, smooth, bridgeState, ShotDef } from "./story";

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

// ---------------- painted textures ----------------
/** a flooded paddy read from a low camera: dark water, warm sky streaks, rows of seedlings */
const paddyTex = () => ctex("kPaddy", 512, 512, (g, r) => {
  // still water at sunset: the surface mirrors the peach sky, with darker teal patches and seedling rows breaking it up
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, "#e0a37e"); gr.addColorStop(0.45, "#c48f76"); gr.addColorStop(1, "#9a8472");
  g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18; i++) { // soft sky reflections
    const y = r() * 512, h = 26 + r() * 70;
    g.fillStyle = `rgba(255,224,176,${0.10 + r() * 0.14})`; g.fillRect(0, y, 512, h);
  }
  for (let i = 0; i < 14; i++) { // cloud / palm reflections
    g.fillStyle = `rgba(72,86,92,${0.08 + r() * 0.10})`;
    g.beginPath(); g.ellipse(r() * 512, r() * 512, 40 + r() * 90, 8 + r() * 20, 0, 0, 7); g.fill();
  }
  for (let i = 0; i < 26; i++) { // reflected sunset, broken by ripples
    const y = r() * 512, h = 3 + r() * 9, a = 0.16 + r() * 0.18;
    g.fillStyle = `rgba(255,236,200,${a})`; g.fillRect(0, y, 512, h);
    g.fillStyle = `rgba(255,214,160,${a * 0.6})`; g.fillRect(0, y + h, 512, 1.5);
  }
  for (let y = 10; y < 512; y += 26) { // seedling rows
    const off = ((y / 26) % 2) * 13;
    for (let x = -8 + off; x < 512; x += 26) {
      const gx = x + (r() - 0.5) * 5, gy = y + (r() - 0.5) * 4;
      g.strokeStyle = r() < 0.5 ? "#6f9c46" : "#5d8a3d"; g.lineWidth = 2.8; g.lineCap = "round";
      for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(gx, gy); g.lineTo(gx + k * 3.4, gy - 10 - r() * 5); g.stroke(); }
    }
  }
  g.fillStyle = "rgba(52,66,50,0.22)";
  for (let i = 0; i < 70; i++) { g.beginPath(); g.ellipse(r() * 512, r() * 512, 4 + r() * 14, 1 + r() * 3, 0, 0, 7); g.fill(); }
});

/** dry bund / harvested stubble for the terrace the pair stands on */
const stubbleTex = () => ctex("kStubble", 512, 512, (g, r) => {
  g.fillStyle = "#bda45f"; g.fillRect(0, 0, 512, 512);
  // mown rows: alternate bands of cut straw and bare earth
  for (let y = 0; y < 512; y += 34) {
    g.fillStyle = `rgba(${168 + r() * 26},${142 + r() * 24},${82 + r() * 20},0.55)`;
    g.fillRect(0, y, 512, 17);
    g.fillStyle = "rgba(96,76,42,0.18)"; g.fillRect(0, y + 17, 512, 4);
  }
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${150 + r() * 50},${125 + r() * 40},${70 + r() * 30},0.3)`; g.beginPath(); g.ellipse(r() * 512, r() * 512, 30 + r() * 70, 18 + r() * 40, 0, 0, 7); g.fill(); }
  g.lineCap = "round";
  for (let i = 0; i < 3600; i++) {
    const x = r() * 512, y = r() * 512;
    g.strokeStyle = r() < 0.5 ? "#8a7138" : "#d3ba74"; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 7, y - 5 - r() * 8); g.stroke();
  }
  for (let i = 0; i < 90; i++) { g.fillStyle = r() < 0.5 ? "rgba(70,52,30,0.5)" : "rgba(230,208,150,0.5)"; g.beginPath(); g.arc(r() * 512, r() * 512, 1 + r() * 3, 0, 7); g.fill(); }
});

/** dirt path */
const dirtTex = () => ctex("kDirt", 256, 256, (g, r) => {
  g.fillStyle = "#8a6a48"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 80; i++) { g.fillStyle = `rgba(${120 + r() * 50},${90 + r() * 40},${60 + r() * 30},0.35)`; g.beginPath(); g.ellipse(r() * 256, r() * 256, 4 + r() * 18, 2 + r() * 9, r() * 3, 0, 7); g.fill(); }
  for (let i = 0; i < 26; i++) { g.fillStyle = r() < 0.5 ? "#6b5640" : "#a99372"; g.beginPath(); g.arc(r() * 256, r() * 256, 1 + r() * 3, 0, 7); g.fill(); }
});

/** bamboo / woven-wall slats */
const bambooTex = () => ctex("kBamboo", 512, 512, (g, r) => {
  g.fillStyle = "#b5894f"; g.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 32) {
    g.fillStyle = r() < 0.5 ? "#c69a5c" : "#a97c44"; g.fillRect(x + 1, 0, 30, 512);
    g.fillStyle = "rgba(70,45,25,0.55)"; g.fillRect(x, 0, 1.6, 512);
    g.fillStyle = "rgba(255,225,170,0.16)"; g.fillRect(x + 4, 0, 3, 512);
  }
  for (let y = 70; y < 512; y += 128) { // culm joints
    g.fillStyle = "rgba(80,52,28,0.55)"; g.fillRect(0, y, 512, 3);
    g.fillStyle = "rgba(240,210,160,0.25)"; g.fillRect(0, y + 3, 512, 2);
  }
  for (let i = 0; i < 60; i++) { g.fillStyle = "rgba(60,40,25,0.10)"; g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 20 + r() * 70); }
});

/** thatch: straw combs laid in courses */
const thatchTex = () => ctex("kThatch", 512, 512, (g, r) => {
  g.fillStyle = "#8d6a42"; g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 26) {
    g.fillStyle = `rgba(${90 + r() * 30},${64 + r() * 26},${34 + r() * 18},0.5)`; g.fillRect(0, y, 512, 26);
    for (let x = 0; x < 512; x += 3) {
      g.strokeStyle = r() < 0.5 ? "#a87f4c" : "#79582f"; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(x, y + 1); g.lineTo(x - 6 - r() * 6, y + 25); g.stroke();
    }
    g.fillStyle = "rgba(50,34,18,0.45)"; g.fillRect(0, y + 24, 512, 2);
  }
});

/** terracotta roof tiles for the mosque and barn */
const tileTex = () => ctex("kTile", 512, 512, (g, r) => {
  g.fillStyle = "#a4523a"; g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 32) {
    for (let x = (y / 32) % 2 ? -16 : 0; x < 512; x += 32) {
      g.fillStyle = r() < 0.5 ? "#b76046" : "#96462f";
      g.beginPath(); g.arc(x + 16, y + 30, 15, Math.PI, 0); g.fill();
      g.strokeStyle = "rgba(70,30,22,0.55)"; g.lineWidth = 2; g.stroke();
    }
  }
});

/** the warung board: Indonesian text, readable at the near terrace */
const warungSignTex = () => ctex("kWarungSign", 640, 240, (g) => {
  g.fillStyle = "#3a261a"; g.fillRect(0, 0, 640, 240);
  g.strokeStyle = "#e8c98e"; g.lineWidth = 8; g.strokeRect(12, 12, 616, 216);
  g.fillStyle = "#f4e3c0"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "bold 74px sans-serif"; g.fillText("WARUNG KOPI", 320, 96);
  g.font = "bold 34px sans-serif"; g.fillStyle = "#e8c98e"; g.fillText("ES TEH  ·  GORENGAN", 320, 174);
});

/** merah putih on a pole */
const flagTex = () => ctex("kFlag", 256, 160, (g, r) => {
  g.fillStyle = "#f4efe2"; g.fillRect(0, 0, 256, 160);
  g.fillStyle = "#c8323a"; g.fillRect(0, 0, 256, 80);
  g.fillStyle = "rgba(60,30,30,0.08)"; for (let x = 0; x < 256; x += 16) g.fillRect(x, 0, 2, 160);
  g.fillStyle = "rgba(255,255,255,0.10)"; g.fillRect(0, 78, 256, 3);
  g.fillStyle = "rgba(90,70,60,0.10)"; g.fillRect(0, 150, 256, 10);
});

/** the kite paper: cream field, red border, green centre, bamboo spars */
const kiteTex = () => ctex("kKite", 512, 640, (g) => {
  const D = [[256, 18], [492, 300], [256, 622], [18, 300]] as const;
  g.clearRect(0, 0, 512, 640);
  const path = (pts: readonly (readonly [number, number])[]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  path(D); g.fillStyle = "#f2dfb4"; g.fill();
  path(D); g.strokeStyle = "#a8352e"; g.lineWidth = 22; g.stroke();
  // inner red panel band
  const inner = [[256, 64], [438, 300], [256, 570], [74, 300]] as const;
  path(inner); g.strokeStyle = "#b94136"; g.lineWidth = 7; g.stroke();
  // green diamond and red rosette
  const mid = [[256, 190], [350, 300], [256, 410], [162, 300]] as const;
  path(mid); g.fillStyle = "#3f7a4a"; g.fill();
  path(mid); g.strokeStyle = "#2a1e22"; g.lineWidth = 6; g.stroke();
  g.fillStyle = "#c94a38"; g.beginPath(); g.arc(256, 300, 34, 0, 7); g.fill();
  g.strokeStyle = "#2a1e22"; g.lineWidth = 5; g.stroke();
  g.fillStyle = "#f2dfb4"; g.beginPath(); g.arc(256, 300, 13, 0, 7); g.fill();
  // four small corner wedges
  for (const [x, y] of [[256, 90], [426, 300], [256, 548], [86, 300]] as const) {
    g.fillStyle = "#c94a38"; g.beginPath(); g.arc(x, y, 12, 0, 7); g.fill();
  }
  // bamboo spars (vertical spine + cross)
  g.strokeStyle = "#5a3a22"; g.lineWidth = 8; g.beginPath(); g.moveTo(256, 20); g.lineTo(256, 620); g.stroke();
  g.lineWidth = 6; g.beginPath(); g.moveTo(28, 300); g.lineTo(484, 300); g.stroke();
  g.strokeStyle = "rgba(255,235,190,0.35)"; g.lineWidth = 2; g.beginPath(); g.moveTo(252, 22); g.lineTo(252, 618); g.stroke();
  // ink outline
  path(D); g.strokeStyle = "#2a1e22"; g.lineWidth = 4; g.stroke();
});

/** soft clump card: a handful of rice blades, alpha-tested */
const clumpTex = () => ctex("kClump", 128, 128, (g, r) => {
  g.clearRect(0, 0, 128, 128);
  g.lineCap = "round";
  for (let i = 0; i < 16; i++) {
    const x = 64 + (r() - 0.5) * 40, h = 40 + r() * 62, bend = (r() - 0.5) * 26;
    g.strokeStyle = r() < 0.5 ? "#7fae4f" : "#6a9642"; g.lineWidth = 3 + r() * 2;
    g.beginPath(); g.moveTo(x, 126); g.quadraticCurveTo(x + bend * 0.4, 126 - h * 0.6, x + bend, 126 - h); g.stroke();
  }
  g.fillStyle = "rgba(60,80,30,0.35)"; g.beginPath(); g.ellipse(64, 122, 30, 6, 0, 0, 7); g.fill();
});

/** dry straw tuft for the harvested terrace: short golden stalks, alpha-tested */
const strawClumpTex = () => ctex("kStrawClump", 128, 128, (g, r) => {
  g.clearRect(0, 0, 128, 128);
  g.lineCap = "round";
  for (let i = 0; i < 20; i++) {
    const x = 64 + (r() - 0.5) * 50, h = 30 + r() * 54, bend = (r() - 0.5) * 34;
    g.strokeStyle = ["#dcc27a", "#c9aa5e", "#e8d29a", "#b7954f"][i % 4]; g.lineWidth = 2.4 + r() * 2;
    g.beginPath(); g.moveTo(x, 126); g.quadraticCurveTo(x + bend * 0.4, 126 - h * 0.55, x + bend, 126 - h); g.stroke();
  }
  g.fillStyle = "rgba(116,88,42,0.3)"; g.beginPath(); g.ellipse(64, 123, 30, 6, 0, 0, 7); g.fill();
});

/** volcano plume */
const smokeTex = () => ctex("kPlume", 256, 256, (g) => {
  const p = new Pen(g);
  for (const [x, y, r, c] of [[92, 150, 62, "#b7a9b4"], [152, 120, 72, "#c9bcc4"], [168, 168, 56, "#a99ca8"], [120, 98, 48, "#ded3d2"]] as const) p.ell(x, y, r, r * 0.85, c, 0);
});

/** a sight line set is kept for the engine contract; this place places its props by hand */
type Mats = Record<string, THREE.Material>;

export class World {
  root = new THREE.Group();
  private pool = new Pool();
  private actors: Actor[] = [];
  private fxs: Fx[] = [];
  private hemi: THREE.HemisphereLight; private sun: THREE.DirectionalLight; private fill: THREE.DirectionalLight;
  private sky: THREE.Mesh; private skyMat: THREE.ShaderMaterial;
  private fog = new THREE.Fog("#ffc47c", 45, 4200);
  private sunDisc: THREE.Sprite; private sunHalo: THREE.Sprite;
  private sunCache = new Map<number, THREE.Vector3>();
  private cloudMaps: Record<"day" | "golden", THREE.Texture[]>;
  private clouds: THREE.Mesh[] = [];
  private kite = new THREE.Group();
  private kiteBody: THREE.Mesh;
  private tail: THREE.Mesh[] = [];
  private line: THREE.Line;
  private lineGeo: THREE.BufferGeometry;
  private flag: THREE.Mesh;
  private plume: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; k: number }[] = [];
  private fgs: { o: THREE.Object3D; a: number; b: number }[] = [];
  private frustum = new THREE.Frustum();
  private m4 = new THREE.Matrix4(); private v = new THREE.Vector3(); private sph = new THREE.Sphere();

  constructor(kit: Kit) {
    const R = this.root, M: Mats = {};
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
    this.cloudMaps = { day: [0, 1, 2, 3].map((k) => cloudHD(k, LOOK.day.cloud)), golden: [0, 1, 2, 3].map((k) => cloudHD(k, LOOK.golden.cloud)) };
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + 0.2, d = 900 + (i % 3) * 80;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.cloudMaps.golden[i % 4], color: new THREE.Color(1.05, 1.0, 1.0), transparent: true, depthWrite: false, fog: false }));
      const w = 240 + (i % 4) * 60;
      m.position.set(Math.cos(a) * d, 150 + (i % 4) * 55, Math.sin(a) * d); m.scale.set(w, w / 2.4, 1);
      m.layers.set(NOINK); this.clouds.push(m); R.add(m);
    }
    // high clouds over the valley: the wide shot keeps some texture in the top third of the frame
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.cloudMaps.golden[(i + 1) % 4], color: new THREE.Color(1.0, 0.94, 0.9), transparent: true, depthWrite: false, fog: false }));
      const w = 300 + (i % 3) * 110;
      m.position.set(-620 + i * 250 + (i % 2) * 80, 205 + (i % 3) * 40, -950 - (i % 3) * 120);
      m.scale.set(w, w / 2.8, 1);
      m.layers.set(NOINK); this.clouds.push(m); R.add(m);
    }

    // ---- materials ----
    M.grass = lam("kGrass", () => ({ map: grassHD(), color: "#c8c184" }));
    M.stubble = lam("kStubble", () => ({ map: stubbleTex() }));
    M.dirt = lam("kDirt", () => ({ map: dirtTex(), side: THREE.DoubleSide }));
    M.mud = lam("kMud", () => ({ color: "#6f5138" }));
    M.paddy = new THREE.MeshBasicMaterial({ map: paddyTex() });
    M.bamboo = lam("kBamboo", () => ({ map: bambooTex() }));
    M.plank = lam("kPlank", () => ({ map: planksHD() }));
    M.thatch = lam("kThatch", () => ({ map: thatchTex(), side: THREE.DoubleSide }));
    M.tile = lam("kTile", () => ({ map: tileTex(), side: THREE.DoubleSide }));
    M.stone = lam("kStone", () => ({ map: stoneHD("kStone", ["#cfc0a8", "#c4b49b", "#d8cbb4", "#b9a992"], "#9b8b76") }));
    M.trunk = lam("kTrunk", () => ({ color: "#8b6646" }));
    M.palm = lam("kPalmTrunk", () => ({ color: "#9c7b56" }));
    M.leafA = lam("kLeafA", () => ({ color: "#4f8f3d", side: THREE.DoubleSide }));
    M.leafB = lam("kLeafB", () => ({ color: "#3f7c35", side: THREE.DoubleSide }));
    M.leafC = lam("kLeafC", () => ({ color: "#63a34a", side: THREE.DoubleSide }));
    M.banana = lam("kBanana", () => ({ color: "#5fa344", side: THREE.DoubleSide }));
    M.bambooLeaf = lam("kBambooLeaf", () => ({ color: "#548f3e", side: THREE.DoubleSide }));
    M.wood = lam("kWood", () => ({ color: "#7a5638" }));
    M.dark = lam("kDark", () => ({ color: "#2c2320" }));
    M.clothRed = lam("kClothRed", () => ({ color: "#b9463c", side: THREE.DoubleSide }));
    M.clothWhite = lam("kClothWhite", () => ({ color: "#efe6d2", side: THREE.DoubleSide }));
    M.volcano = new THREE.MeshBasicMaterial({ color: "#6a5b74" });
    M.ridge = new THREE.MeshBasicMaterial({ color: "#8a7389" });
    M.far = new THREE.MeshBasicMaterial({ color: "#b98f6d" });
    M.sign = new THREE.MeshBasicMaterial({ map: warungSignTex(), alphaTest: 0.4, side: THREE.DoubleSide });

    // ---- ground: a dry bund terrace, then flooded paddies stepping down ----
    const b = new Batch();
    // T0: the bund the pair stands on
    groundQuad(b, -55, 55, -12.2, 20, 0, 32, 10, M.stubble);
    // the rest of the step edges and the terraces below
    const TERR: { y: number; z0: number; z1: number; x: number }[] = [
      { y: -0.85, z0: -12.8, z1: -26, x: 78 },
      { y: -1.7, z0: -26.6, z1: -42, x: 98 },
      { y: -2.55, z0: -42.6, z1: -60, x: 120 },
      { y: -3.4, z0: -60.6, z1: -86, x: 150 },
      { y: -4.25, z0: -86.6, z1: -126, x: 190 },
    ];
    let prevY = 0, prevZ = -12.2;
    for (const T of TERR) {
      groundQuad(b, -T.x, T.x, T.z1, T.z0, T.y, T.x / 4.5, (T.z0 - T.z1) / 4.5, M.paddy);
      // bund wall + grass cap between this terrace and the one above it
      bund(b, -T.x, T.x, prevZ, prevY, T.y, M);
      prevY = T.y; prevZ = T.z1;
    }
    // valley floor and a final far step, slipping into the haze
    groundQuad(b, -2400, 2400, -2200, -126, -4.35, 900, 380, M.paddy);
    // dirt path from the foreground to the village edge
    path(b, [[1.2, 19], [0.6, 12], [-0.4, 6], [-1.4, 0], [-2.2, -6], [-2.0, -12]], 1.9, 0.022, M.dirt);
    b.build(R);

    // rice clumps in the near field (alpha cards, no ink)
    this.clumps(R);
    this.stubble(R);

    // ---- village on the middle terraces ----
    const vb = new Batch();
    // warung on the near terrace, left of the path
    warung(vb, -2.35, 0, -8.0, 2.8, 2.4, M);
    // straw stooks left from the harvest, out in the field
    for (const [hx, hz, hr, hh] of [[-2.2, -5.0, 0.55, 0.95], [6.2, -2.6, 0.5, 0.9], [-9.0, -1.2, 0.55, 0.95]] as const)
      stook(vb, hx, 0, hz, hr, hh, M);
    // stilt houses, facing the camera
    rumah(vb, -19.5, -1.7, -33.5, 5.4, 4.4, 2.2, 0.10, M, "thatch");
    rumah(vb, -2.6, -1.7, -39.0, 4.6, 4.0, 2.1, -0.08, M, "thatch");
    rumah(vb, -33.0, -2.55, -51.0, 5.0, 4.2, 2.2, 0.16, M, "thatch");
    rumah(vb, 9.5, -2.55, -55.0, 4.4, 3.8, 2.0, -0.12, M, "tile");
    lumbung(vb, -13.5, -2.55, -47.0, M);
    masjid(vb, -25.0, -3.4, -64.0, M);
    // a bamboo fence at the field edge, and a laundry line by the far house
    fence(vb, 7.4, -3.0, -0.4, 0, M);
    laundry(vb, -17.5, -1.7, -31.0, M);
    // flag pole (the cloth is a mesh animated in update)
    const poleM = M.wood;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6.2, 8), poleM);
    pole.position.set(3.2, 3.1, -12.5); pole.castShadow = true; R.add(pole);
    const flagG = new THREE.PlaneGeometry(1.5, 0.95, 12, 1);
    this.flag = new THREE.Mesh(flagG, lam("kFlagM", () => ({ map: flagTex(), side: THREE.DoubleSide })));
    this.flag.position.set(3.2, 5.55, -12.45); this.flag.castShadow = true; this.flag.frustumCulled = false;
    R.add(this.flag);

    // ---- planting ----
    palm(vb, -15.5, -0.85, -17.5, 11.0, 0.14, 3, M);
    palm(vb, 15.5, -0.85, -17.0, 10.5, -0.12, 5, M);
    palm(vb, -27.0, -1.7, -30.0, 12.0, 0.10, 7, M);
    palm(vb, -5.5, -1.7, -33.0, 9.5, -0.08, 11, M);
    palm(vb, -38.0, -2.55, -46.0, 13.5, 0.12, 13, M);
    palm(vb, 2.0, -2.55, -50.0, 12.0, -0.06, 17, M);
    palm(vb, -17.0, -3.4, -66.0, 14.5, 0.08, 19, M);
    palm(vb, -45.0, -3.4, -74.0, 15.5, 0.10, 23, M);
    palm(vb, 14.0, -3.4, -72.0, 12.5, -0.10, 29, M);
    palm(vb, -54.0, -4.25, -92.0, 16.5, 0.06, 31, M);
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
    // low shrubs and flowers along the bund
    const picks = ["plant_bushLarge", "plant_bushDetailed", "plant_bush"];
    const rr = (() => { let s = 99; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
    for (let i = 0; i < 26; i++) {
      const x = -30 + rr() * 60, z = -13.4 - rr() * 3.0;
      prop(vb, kit, picks[i % 3], x, -0.9, z, 0.7 + rr() * 0.5, rr() * 6);
    }
    for (let i = 0; i < 18; i++) {
      const x = -26 + rr() * 52, z = -27.2 - rr() * 2.5;
      prop(vb, kit, picks[(i + 1) % 3], x, -1.75, z, 0.6 + rr() * 0.5, rr() * 6);
    }
    for (const [x, z, f] of [[-5.6, 5.2, "flower_redA"], [-6.4, 6.3, "flower_yellowA"], [-4.6, 7.0, "flower_purpleA"], [-7.2, 4.4, "flower_redA"]] as const)
      prop(vb, kit, f, x, 0, z, 0.45);
    // trees behind the village and on the far terraces
    const trees = ["tree_oak", "tree_default", "tree_detailed", "tree_fat", "tree-high-round", "tree"];
    for (let i = 0; i < 34; i++) {
      const x = -90 + rr() * 180, z = -78 - rr() * 90;
      prop(vb, kit, trees[i % 6], x, -3.4 + rr() * 0.5, z, 7 + rr() * 5, rr() * 6);
    }
    vb.build(R);

    // ---- far mountains ----
    this.mountain(R, NEW_VOLCANO, M.volcano);
    this.mountain(R, [-760, -8, -2050, 260, 210, 1.1], M.ridge);
    this.mountain(R, [330, -8, -2200, 300, 190, 1.0], M.ridge);
    // plume at the crater
    const pt = smokeTex();
    for (let k = 0; k < 7; k++) {
      const mat = new THREE.MeshBasicMaterial({ map: pt, color: new THREE.Color(1.0, 0.94, 0.92), transparent: true, depthWrite: false, fog: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      m.layers.set(NOINK); m.frustumCulled = false;
      this.plume.push({ m, mat, k: k / 7 }); R.add(m);
    }

    // ---- kite, tail and line ----
    const kiteMat = new THREE.MeshBasicMaterial({ map: kiteTex(), alphaTest: 0.5, side: THREE.DoubleSide });
    this.kiteBody = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.12), kiteMat);
    this.kiteBody.layers.set(NOINK); this.kiteBody.frustumCulled = false;
    this.kite.add(this.kiteBody); this.kite.frustumCulled = false; this.kite.renderOrder = 2;
    R.add(this.kite);
    for (let i = 0; i < 6; i++) {
      const tm = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshBasicMaterial({ color: i % 2 ? "#c9463a" : "#f2e6cf", side: THREE.DoubleSide }));
      tm.layers.set(NOINK); tm.frustumCulled = false;
      tm.geometry.rotateZ(Math.PI / 4);
      this.tail.push(tm); this.kite.add(tm);
    }
    this.lineGeo = new THREE.BufferGeometry();
    this.lineGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(30 * 3), 3));
    this.line = new THREE.Line(this.lineGeo, new THREE.LineBasicMaterial({ color: "#5a3a30", transparent: true, opacity: 1, fog: false }));
    this.line.layers.set(NOINK); this.line.frustumCulled = false;
    R.add(this.line);

    // foreground framing props (none for this film)
    for (const fg of FOREGROUND) {
      const o = kitCloneSafe(kit, fg.kit, fg.s ?? 1);
      if (!o) continue;
      o.position.set(...fg.pos); o.rotation.y = fg.yaw ?? 0; o.visible = false;
      this.fgs.push({ o, a: fg.a, b: fg.b }); R.add(o);
    }
  }

  /** a cone-ish mountain with an angular, cratered profile (unlit: it is a silhouette at 1.6 km) */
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

  private clumps(R: THREE.Object3D) {
    const tex = clumpTex();
    const mat = twoTone(new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.42, side: THREE.DoubleSide }));
    const planes = [0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => {
      const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
      g.rotateY(a); return g;
    });
    const geo = mergeGeometries(planes, false);
    const N = 340;
    const im = new THREE.InstancedMesh(geo, mat, N);
    im.castShadow = false; im.receiveShadow = true; im.layers.set(NOINK);
    let s = 1234; const rr = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    const cols = ["#6f9c45", "#7fae4f", "#5d8b3d"].map((c) => new THREE.Color(c));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const band = i % 3;
      let x: number, z: number, y: number;
      if (band === 0) { x = (rr() < 0.5 ? -1 : 1) * (6.5 + rr() * 16); z = -3.5 + rr() * 5.0; y = 0; }
      else if (band === 1) { x = (rr() < 0.5 ? -1 : 1) * (5.5 + rr() * 18); z = -5.5 - rr() * 5.5; y = 0; }
      else { x = -30 + rr() * 60; z = -13.0 - rr() * 4.2; y = -0.85; }
      const sc = 0.42 + rr() * 0.5;
      pos.set(x, y, z); q.setFromAxisAngle(V(0, 1, 0), rr() * 6.28); scl.set(sc * (0.9 + rr() * 0.3), sc, sc);
      im.setMatrixAt(i, m4.compose(pos, q, scl));
      im.setColorAt(i, cols[i % 3]);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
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
      if (Math.abs(x - px) < 1.5) continue;                              // keep the path clear
      if (x > -4.4 && x < -0.3 && z > -9.4 && z < -6.6) continue;        // warung footprint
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

  /** camera-relative sun, frozen per shot */
  private shotSun(id: number, s: ShotDef, L: LightPreset) {
    let v = this.sunCache.get(id);
    if (v) return v;
    let fx = 0, fz = 0;
    for (let f = s.a; f < s.b; f += 3) {
      const c = camAt(id, f), x = c.look[0] - c.pos[0], z = c.look[2] - c.pos[2], n = Math.hypot(x, z) || 1;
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

  update(id: number, f: number, cam: THREE.PerspectiveCamera, scene: THREE.Scene) {
    const t = f / FPS, s = SHOTS[id - 1], b = bridgeState(id, t), L = LIGHTS[s.light];
    // ---- camera ----
    const c = camAt(id, f);
    cam.position.set(...c.pos); cam.up.set(0, 1, 0); cam.lookAt(...c.look); cam.rotateZ(c.roll);
    cam.fov = c.fov; cam.near = 0.2; cam.far = 8000; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const focus = V(...c.look), dist = cam.position.distanceTo(focus);
    cam.layers.enable(NOINK);
    // ---- light rig ----
    const K = LOOK[s.light], sunDir = this.shotSun(id, s, L);
    this.hemi.color.set(L.sky); this.hemi.groundColor.set(L.ground); this.hemi.intensity = L.hemiI;
    this.sun.color.set(L.sunCol); this.sun.intensity = L.sunI;
    let Rr = THREE.MathUtils.clamp(dist * 1.15 + 8, 14, 110);
    if (s.light === "golden") Rr = Math.max(Rr, 32);
    this.sun.position.copy(focus).addScaledVector(sunDir, 260); this.sun.target.position.copy(focus);
    const sc = this.sun.shadow.camera;
    sc.left = -Rr; sc.right = Rr; sc.top = Rr; sc.bottom = -Rr; sc.near = 20; sc.far = 560; sc.updateProjectionMatrix();
    this.sun.shadow.bias = L.bias; this.sun.shadow.normalBias = L.normalBias * (Rr / 12);
    this.fill.intensity = 0;
    TONE.uLitCol.value.set(...L.lit); TONE.uShadeCol.value.set(...L.shade); TONE.uShadeLift.value.set(...L.lift);
    TONE.uLambert.value = L.lambert; TONE.uSideK.value = L.sideK; TONE.uTerm.value = L.term; TONE.uBounce.value.set(...LOOK[s.light].bounce); TONE.uSat.value = LOOK[s.light].sat;
    CHAR.uCharTint.value.set(...L.charTint); CHAR.uCharShade.value = L.charShade; CHAR.uGrad.value = L.charGrad;
    CHAR.uBodyGrad.value = L.bodyGrad; CHAR.uSideTint.value.set(...L.sideTint);
    // ---- sky, fog, sun, clouds ----
    const su = this.skyMat.uniforms;
    K.sky.c.forEach((h, i) => untone(h, su["c" + i].value));
    const e = K.sky.e.map((deg) => THREE.MathUtils.degToRad(deg));
    su.e.value.set(e[1], e[2], e[3], e[4]);
    this.sky.position.copy(cam.position);
    untone(L.fog, this.fog.color); this.fog.near = 46; this.fog.far = 4200;
    scene.fog = this.fog; scene.background = null;
    const showSun = s.light === "golden";
    this.sunDisc.visible = this.sunHalo.visible = showSun;
    if (showSun) {
      this.sunDisc.position.copy(cam.position).addScaledVector(sunDir, 1800);
      this.sunDisc.scale.setScalar(2 * 1800 * Math.tan(THREE.MathUtils.degToRad(1.7)));
      this.sunHalo.position.copy(this.sunDisc.position); this.sunHalo.scale.setScalar(2 * 1800 * Math.tan(THREE.MathUtils.degToRad(17)));
      (this.sunHalo.material as THREE.SpriteMaterial).color.set(L.sunDisc).multiplyScalar(1.05);
    }
    for (let i = 0; i < this.clouds.length; i++) {
      const m = this.clouds[i], mat = m.material as THREE.MeshBasicMaterial;
      m.lookAt(cam.position.x, m.position.y, cam.position.z);
      mat.map = this.cloudMaps[s.light][i % 4];
    }
    // ---- foreground props ----
    for (const g of this.fgs) g.o.visible = f >= g.a && f < g.b && g.a < s.b && g.b > s.a;
    // ---- kite, string, tail ----
    const k = kiteAt(t), kid = KIDT(t);
    // a high kite is far from every size cue, so it grows with altitude to stay readable on screen
    const ks = 1 + 4.6 * smooth(clamp01((k.p[1] - 5) / 24));
    this.kite.scale.setScalar(ks);
    this.kite.position.set(k.p[0], k.p[1], k.p[2]);
    this.kite.lookAt(cam.position);
    this.kite.rotateZ(THREE.MathUtils.degToRad(k.roll));
    this.kite.rotateX(THREE.MathUtils.degToRad(6 * Math.sin(2 * Math.PI * 0.37 * t + 1)));
    const hand = V(kid[0] + 0.14, 0.47, kid[2] + 0.02);
    const bridle = this.kite.position.clone().add(V(0, -0.62 * ks, 0));
    const lp = this.lineGeo.attributes.position.array as Float32Array;
    const n = 30, d = hand.distanceTo(bridle), sag = Math.min(1.2, d * 0.012);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      lp[i * 3] = hand.x + (bridle.x - hand.x) * u + 0.18 * Math.sin(Math.PI * u) * Math.sin(2 * Math.PI * 0.5 * t + u * 4);
      lp[i * 3 + 1] = hand.y + (bridle.y - hand.y) * u - sag * Math.sin(Math.PI * u);
      lp[i * 3 + 2] = hand.z + (bridle.z - hand.z) * u;
    }
    this.lineGeo.attributes.position.needsUpdate = true;
    this.lineGeo.computeBoundingSphere();
    this.line.visible = t >= BEATS.launch - 0.15; // the father holds the kite; the line pays out once the boy runs
    const base = this.kite.position;
    this.tail.forEach((tm, i) => {
      const u = (i + 1) / 7;
      tm.position.set(0.05 * Math.sin(t * 2.6 - i * 0.9) * u, -0.60 - 0.15 * i, -0.02 * i - 0.08 * u * u);
      tm.rotation.set(0, 0, 0.3 * Math.sin(t * 3.1 - i * 1.2));
      tm.scale.setScalar(1 - 0.04 * i);
    });
    void base;
    // ---- flag ----
    const fp = this.flag.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fp.count; i++) {
      const u = (i % 13) / 12, y = i < 13 ? 0.5 : -0.5;
      fp.setXYZ(i, -u * 1.5, y + 0.04 * u * Math.sin(t * 4.2 - u * 3), 0.18 * u * Math.sin(t * 5.6 - u * 5));
    }
    fp.needsUpdate = true;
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
    const st = stage(id, t, b, { pos: cam.position, right });
    this.frustum.setFromProjectionMatrix(this.m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const tint = s.light === "golden" ? "#ffcf9e" : "#ffffff";
    let ai = 0;
    const used: Actor[] = [];
    for (const p of st.places) {
      const sc2 = p.scale ?? 1;
      if (!this.frustum.intersectsSphere(this.sph.set(this.v.set(p.x, p.y + 1.1 * sc2, p.z), 4.5))) continue;
      const a = this.actor(ai++);
      const [w, h, kk] = p.size ?? [300, 500, 0.5];
      a.r = this.pool.req(p.key, w, h, kk, p.draw);
      a.mesh.visible = true;
      a.mesh.position.set(p.x, p.y, p.z);
      a.mesh.rotation.set(0, p.yaw ?? Math.atan2(cam.position.x - p.x, cam.position.z - p.z), p.roll ?? 0);
      a.mesh.scale.set(p.mirror ? -sc2 : sc2, sc2, sc2);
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
    this.pool.flush();
    for (const a of used) a.bind();
    for (const e of fused) e.bind();
    void k;
    return focus;
  }
}

// ---------------- sky sprites ----------------
const discTex = () => ctex("kSunDisc", 128, 128, (g) => {
  const gr = g.createRadialGradient(64, 64, 58, 64, 64, 64); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
});
const haloTex = () => ctex("kSunHalo", 256, 256, (g) => {
  const im = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const u = Math.hypot(x - 127.5, y - 127.5) / 128;
    const a = (0.55 * Math.exp(-((u / 0.25) ** 2)) + 0.35 * Math.exp(-((u / 0.6) ** 2))) * (1 - Math.min(1, Math.max(0, (u - 0.8) / 0.2)));
    const i = (y * 256 + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = 255; im.data[i + 3] = Math.round(255 * Math.min(1, a));
  }
  g.putImageData(im, 0, 0);
});

const NEW_VOLCANO: [number, number, number, number, number, number] = [-460, -10, -1600, 330, 300, 1.25];

// ---------------- ground helpers ----------------
/** flat quad facing up with UV repeat u,v */
function groundQuad(b: Batch, x0: number, x1: number, z0: number, z1: number, y: number, u: number, v: number, mat: THREE.Material) {
  b.add(quad(V(x0, y, z1), V(x1, y, z1), V(x1, y, z0), V(x0, y, z0), u, v), mat);
}
/** grass-capped mud bund between two terrace levels, along x at z */
function bund(b: Batch, x0: number, x1: number, z: number, yUp: number, yLo: number, M: Mats) {
  b.add(boxGeo(V(x0, yLo - 0.3, z - 0.55), V(x1, yUp + 0.3, z + 0.55), 2), M.mud);
  groundQuad(b, x0, x1, z - 0.55, z + 0.55, yUp + 0.315, 26, 0.5, M.stubble);
}
/** a straw stook left standing after the harvest, tied at the waist */
function stook(b: Batch, x: number, y: number, z: number, r: number, h: number, M: Mats) {
  const g = new THREE.ConeGeometry(r, h, 10, 2);
  b.add(g, M.thatch, new THREE.Matrix4().makeTranslation(x, y + h / 2, z));
  b.add(new THREE.CylinderGeometry(r * 0.38, r * 0.41, 0.06, 10), M.dark, new THREE.Matrix4().makeTranslation(x, y + h * 0.62, z));
}
/** a farmer bent over the paddy, only the back and the conical caping read at this distance */
function farmer(b: Batch, x: number, y: number, z: number, yaw: number, M: Mats) {
  const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  b.add(new THREE.CylinderGeometry(0.12, 0.17, 0.52, 7).translate(0, 0.26, 0), M.dark, m.clone());
  b.add(new THREE.ConeGeometry(0.4, 0.26, 10), M.thatch, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.62, 0)));
}
/** dirt ribbon along a centerline */
function path(b: Batch, pts: [number, number][], w: number, y: number, mat: THREE.Material) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * w / 2, nz = (dx / l) * w / 2;
    b.add(quad(V(x0 + nx, y, z0 + nz), V(x1 + nx, y, z1 + nz), V(x1 - nx, y, z1 - nz), V(x0 - nx, y, z0 - nz), 1, 2.4), mat);
  }
}

// ---------------- village pieces ----------------
const box = (b: Batch, m: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tile = 0) =>
  b.add(boxGeo(V(x0, y0, z0), V(x1, y1, z1), tile), m);

/** a stilt house: posts, platform, woven walls, steep thatch/tile roof, veranda, ladder, windows */
function rumah(b: Batch, x: number, y: number, z: number, w: number, d: number, h: number, yaw: number, M: Mats, roof: "thatch" | "tile") {
  const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  const add = (g: THREE.BufferGeometry, mat: THREE.Material) => b.add(g, mat, m);
  const hw = w / 2, hd = d / 2, ph = 1.35;
  // posts
  const post = (px: number, pz: number) => b.add(new THREE.CylinderGeometry(0.11, 0.13, ph, 8).translate(0, ph / 2, 0), M.wood, m.clone().multiply(new THREE.Matrix4().makeTranslation(px, 0, pz)));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) post(sx * (hw - 0.35), sz * (hd - 0.35));
  post(0, hd - 0.35); post(0, -hd + 0.35);
  // platform + walls
  add(boxGeo(V(-hw - 0.5, ph, -hd - 0.5), V(hw + 0.5, ph + 0.18, hd + 1.1), 2), M.plank);
  add(boxGeo(V(-hw, ph + 0.18, -hd), V(hw, ph + 0.18 + h, hd), 2), M.bamboo);
  // windows + door on the front (+z)
  for (const wx of [-0.24, 0.24]) {
    add(boxGeo(V(wx * w - 0.42, ph + 0.85, hd - 0.02), V(wx * w + 0.42, ph + 1.65, hd + 0.06), 0), M.dark);
    add(boxGeo(V(wx * w - 0.5, ph + 0.78, hd - 0.01), V(wx * w + 0.5, ph + 0.84, hd + 0.07), 0), M.wood);
  }
  add(boxGeo(V(-0.42, ph + 0.18, hd - 0.02), V(0.42, ph + 1.75, hd + 0.06), 0), M.dark);
  // veranda railing
  add(boxGeo(V(-hw - 0.4, ph + 0.18, hd + 0.55), V(hw + 0.4, ph + 0.28, hd + 0.7), 0), M.wood);
  for (const px of [-hw + 0.2, -0.8, 0.8, hw - 0.2]) add(boxGeo(V(px - 0.05, ph + 0.18, hd + 0.58), V(px + 0.05, ph + 0.95, hd + 0.66), 0), M.wood);
  add(boxGeo(V(-hw - 0.4, ph + 0.95, hd + 0.58), V(hw + 0.4, ph + 1.03, hd + 0.68), 0), M.wood);
  // ladder
  for (const lx of [-0.45, 0.45]) add(boxGeo(V(lx - 0.04, 0.05, hd + 0.9), V(lx + 0.04, ph + 0.2, hd + 1.0), 0), M.wood);
  for (let i = 1; i < 5; i++) add(boxGeo(V(-0.45, i * ph / 5, hd + 0.92), V(0.45, i * ph / 5 + 0.06, hd + 0.99), 0), M.wood);
  // roof: two slopes + gables, ridge along x
  const eave = ph + 0.18 + h + 0.18, ridge = eave + Math.max(1.5, d * 0.62), o = 0.55;
  const rm = roof === "tile" ? M.tile : M.thatch;
  add(quad(V(-hw - o, eave, hd + o), V(hw + o, eave, hd + o), V(hw + o, ridge, 0), V(-hw - o, ridge, 0), 3.2, 2), rm);
  add(quad(V(hw + o, eave, -hd - o), V(-hw - o, eave, -hd - o), V(-hw - o, ridge, 0), V(hw + o, ridge, 0), 3.2, 2), rm);
  add(tri(V(-hw, eave, -hd), V(-hw, eave, hd), V(-hw, ridge, 0)), M.bamboo);
  add(tri(V(hw, eave, hd), V(hw, eave, -hd), V(hw, ridge, 0)), M.bamboo);
  add(boxGeo(V(-hw - o - 0.15, ridge - 0.08, -0.1), V(hw + o + 0.15, ridge + 0.1, 0.1)), M.wood);
  // upswept ridge finials
  for (const s of [-1, 1]) {
    const g = boxGeo(V(-0.08, -0.05, -0.45), V(0.08, 0.08, 0.45), 0);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeRotationX(s * 0.45).setPosition(s * (hw + o + 0.3), ridge + 0.22, 0)));
    b.add(g, M.wood);
  }
}

/** open-front warung with a painted board */
function warung(b: Batch, x: number, y: number, z: number, w: number, d: number, M: Mats) {
  const hw = w / 2, hd = d / 2, ph = 1.1, h = 2.15;
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    b.add(new THREE.CylinderGeometry(0.09, 0.11, ph, 8).translate(0, ph / 2, 0), M.wood, new THREE.Matrix4().makeTranslation(x + sx * (hw - 0.25), y, z + sz * (hd - 0.25)));
  box(b, M.plank, x - hw - 0.35, x + hw + 0.35, y + ph, y + ph + 0.16, z - hd - 0.35, z + hd + 0.35, 2);
  // back and side walls (open front)
  box(b, M.bamboo, x - hw, x + hw, y + ph + 0.16, y + ph + h, z - hd, z - hd + 0.12, 2);
  box(b, M.bamboo, x - hw, x - hw + 0.12, y + ph + 0.16, y + ph + h, z - hd, z + hd, 2);
  box(b, M.bamboo, x + hw - 0.12, x + hw, y + ph + 0.16, y + ph + h, z - hd, z + hd, 2);
  // counter and bench
  box(b, M.wood, x - hw + 0.15, x + hw - 0.15, y + ph + 0.16, y + ph + 0.95, z + hd - 0.55, z + hd - 0.1);
  box(b, M.wood, x + hw + 0.1, x + hw + 1.6, y + 0.42, y + 0.55, z + hd - 0.4, z + hd + 0.35);
  for (const bx of [x + hw + 0.25, x + hw + 1.45]) box(b, M.wood, bx - 0.05, bx + 0.05, y, y + 0.42, z + hd - 0.3, z + hd + 0.25);
  // roof
  const eave = y + ph + h + 0.1, ridge = eave + 1.35, o = 0.6;
  b.add(quad(V(x - hw - o, eave, z + hd + o), V(x + hw + o, eave, z + hd + o), V(x + hw + o, ridge, z), V(x - hw - o, ridge, z), 3, 1.8), M.thatch);
  b.add(quad(V(x + hw + o, eave, z - hd - o), V(x - hw - o, eave, z - hd - o), V(x - hw - o, ridge, z), V(x + hw + o, ridge, z), 3, 1.8), M.thatch);
  b.add(tri(V(x - hw, eave, z - hd), V(x - hw, eave, z + hd), V(x - hw, ridge, z)), M.bamboo);
  b.add(tri(V(x + hw, eave, z + hd), V(x + hw, eave, z - hd), V(x + hw, ridge, z)), M.bamboo);
  // the board, under the eave, facing the camera (+z)
  const sg = new THREE.PlaneGeometry(2.5, 0.94);
  b.add(sg, M.sign, new THREE.Matrix4().makeTranslation(x, y + ph + h + 0.05, z + hd + 0.62));
}

/** rice barn on stilts with a conical thatch cap */
function lumbung(b: Batch, x: number, y: number, z: number, M: Mats) {
  const ph = 1.0, w = 2.6;
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    b.add(new THREE.CylinderGeometry(0.09, 0.11, ph, 8).translate(0, ph / 2, 0), M.wood, new THREE.Matrix4().makeTranslation(x + sx * 0.9, y, z + sz * 0.9));
  box(b, M.plank, x - w / 2, x + w / 2, y + ph, y + ph + 0.14, z - w / 2, z + w / 2, 2);
  box(b, M.bamboo, x - 1.15, x + 1.15, y + ph + 0.14, y + ph + 1.9, z - 1.15, z + 1.15, 2);
  const cone = new THREE.ConeGeometry(2.1, 2.0, 12);
  b.add(cone, M.thatch, new THREE.Matrix4().makeTranslation(x, y + ph + 1.9 + 1.0, z));
}

/** small Javanese mosque: square walls, tiered pyramidal roof, slim minaret */
function masjid(b: Batch, x: number, y: number, z: number, M: Mats) {
  box(b, M.stone, x - 3, x + 3, y, y + 3.6, z - 3, z + 3, 2);
  // tiers
  let yy = y + 3.6, r = 3.4;
  for (let i = 0; i < 3; i++) {
    const g = new THREE.ConeGeometry(r, 0.9, 4, 1);
    g.rotateY(Math.PI / 4);
    b.add(g, M.tile, new THREE.Matrix4().makeTranslation(x, yy + 0.45, z));
    yy += 0.62; r *= 0.66;
  }
  // minaret
  box(b, M.stone, x + 4.6, x + 5.6, y, y + 8.5, z - 0.5, z + 0.5, 2);
  const cap = new THREE.SphereGeometry(0.62, 12, 10);
  b.add(cap, M.tile, new THREE.Matrix4().makeTranslation(x + 5.1, y + 8.85, z));
  b.add(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), M.wood, new THREE.Matrix4().makeTranslation(x + 5.1, y + 9.4, z));
}

/** bamboo fence along z */
function fence(b: Batch, x: number, z0: number, z1: number, y: number, M: Mats) {
  const n = Math.max(2, Math.round(Math.abs(z1 - z0) / 1.4));
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n;
    b.add(new THREE.CylinderGeometry(0.05, 0.06, 1.1, 6).translate(0, 0.55, 0), M.wood, new THREE.Matrix4().makeTranslation(x, y, z));
  }
  for (const h of [0.45, 0.92]) {
    b.add(new THREE.CylinderGeometry(0.035, 0.035, Math.abs(z1 - z0), 6).rotateX(Math.PI / 2), M.wood, new THREE.Matrix4().makeTranslation(x, y + h, (z0 + z1) / 2));
  }
}

/** three cloths on a line */
function laundry(b: Batch, x: number, y: number, z: number, M: Mats) {
  b.add(new THREE.CylinderGeometry(0.025, 0.025, 5.4, 5).rotateZ(Math.PI / 2), M.wood, new THREE.Matrix4().makeTranslation(x, y + 3.4, z));
  for (let i = 0; i < 3; i++) {
    const cx = x - 1.8 + i * 1.6, w = 0.75 + (i % 2) * 0.2, h = 0.85 - (i % 2) * 0.2;
    const mat = i === 1 ? M.clothRed : i === 0 ? M.clothWhite : M.clothRed;
    b.add(quad(V(cx - w / 2, y + 3.4, z), V(cx + w / 2, y + 3.4, z), V(cx + w / 2, y + 3.4 - h, z + 0.08), V(cx - w / 2, y + 3.4 - h, z + 0.08)), mat);
  }
}

// ---------------- planting ----------------
/** coconut palm: a leaning segmented trunk and a crown of drooping fronds */
function palm(b: Batch, x: number, y: number, z: number, h: number, lean: number, seed: number, M: Mats) {
  const rr = (i: number) => { const v = Math.sin(seed * 12.9 + i * 78.2) * 43758.5; return v - Math.floor(v); };
  const segs = 9, pts: V3[] = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    pts.push([x + lean * h * u * u * 0.9, y + h * u, z + 0.1 * h * u * u * (rr(1) - 0.5)]);
  }
  for (let i = 0; i < segs; i++) {
    const a = V(...pts[i]), c = V(...pts[i + 1]);
    const mid = a.clone().add(c).multiplyScalar(0.5), dir = c.clone().sub(a), len = dir.length();
    const r0 = 0.22 - 0.11 * (i / segs), r1 = 0.22 - 0.11 * ((i + 1) / segs);
    const g = new THREE.CylinderGeometry(r1, r0, len * 1.04, 8).translate(0, len / 2, 0);
    g.applyMatrix4(new THREE.Matrix4().compose(mid, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()), V(1, 1, 1)));
    b.add(g, M.palm);
  }
  const top = V(...pts[segs]);
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2 + rr(3) * 0.6, len = h * (0.46 + rr(4) * 0.22), droop = 0.38 + rr(5) * 0.58;
    const leaf = frondMesh(len, h * 0.048, droop, ang);
    leaf.applyMatrix4(new THREE.Matrix4().makeTranslation(top.x, top.y, top.z));
    b.add(leaf, i % 2 ? M.leafB : M.leafA);
  }
  for (let i = 0; i < 3; i++) {
    const g = new THREE.SphereGeometry(0.17, 10, 8);
    b.add(g, M.leafC, new THREE.Matrix4().makeTranslation(top.x + (rr(7) - 0.5) * 0.4, top.y - 0.18 - rr(8) * 0.2, top.z + (rr(9) - 0.5) * 0.4));
  }
}

/** one drooping frond as a tapered ribbon (local +x outward, drooping in -y) */
function frondMesh(len: number, wid: number, droop: number, ang: number) {
  const N = 9, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, x = u * len, yy = -droop * len * u * u;
    const w = wid * (1 - u * 0.8) * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, u * 1.6))) * (0.82 + 0.18 * Math.abs(Math.sin(u * 22)));
    pos.push(x, yy - w, 0.03 * w, x, yy + w, -0.03 * w);
    if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.rotateX(0.22);
  g.rotateY(ang);
  return g;
}

/** banana clump: tall paddle leaves on a short stem */
function banana(b: Batch, x: number, y: number, z: number, h: number, seed: number, M: Mats) {
  const rr = (i: number) => { const v = Math.sin(seed * 7.3 + i * 91.1) * 43758.5; return v - Math.floor(v); };
  b.add(new THREE.CylinderGeometry(0.09, 0.14, h * 0.55, 7).translate(0, h * 0.275, 0), M.trunk, new THREE.Matrix4().makeTranslation(x, y, z));
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2 + rr(i) * 0.6, len = h * (0.62 + rr(i + 1) * 0.25), wid = len * 0.34;
    const g = bananaLeaf(len, wid, 0.5 + rr(i + 3) * 0.4, ang);
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y + h * 0.5, z));
    b.add(g, i % 2 ? M.banana : M.leafC);
  }
}
/** a broad paddle leaf rising then arcing over */
function bananaLeaf(len: number, wid: number, droop: number, ang: number) {
  const N = 8, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, x = u * len, yy = Math.sin(Math.PI * u * 0.75) * len * 0.28 - droop * len * u * u * 0.5;
    const w = wid * Math.sin(Math.PI * Math.min(1, u * 1.02)) ** 0.7;
    pos.push(x, yy, -w / 2, x, yy + 0.03, w / 2);
    if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals(); g.rotateY(ang);
  return g;
}

/** bamboo clump: thin culms with leaf lobes */
function bamboo(b: Batch, x: number, y: number, z: number, n: number, M: Mats) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + i * 0.7, dx = Math.cos(a) * (0.25 + (i % 3) * 0.2), dz = Math.sin(a) * (0.25 + (i % 2) * 0.22);
    const h = 5.5 + (i % 4) * 1.3;
    b.add(new THREE.CylinderGeometry(0.045, 0.065, h, 6).translate(0, h / 2, 0), M.wood, new THREE.Matrix4().makeTranslation(x + dx, y, z + dz));
    for (let k = 0; k < 3; k++) {
      const g = new THREE.SphereGeometry(0.5 + (k % 2) * 0.22, 8, 6);
      b.add(g, M.bambooLeaf, new THREE.Matrix4().compose(V(x + dx + (k - 1) * 0.28, y + h - 0.2 - k * 0.45, z + dz + (k % 2 ? 0.2 : -0.18)), new THREE.Quaternion(), V(1.3, 0.4, 1.3)));
    }
  }
}

/** papaya: bare trunk and a rosette of broad leaves */
function papaya(b: Batch, x: number, y: number, z: number, h: number, M: Mats) {
  b.add(new THREE.CylinderGeometry(0.09, 0.13, h, 8).translate(0, h / 2, 0), M.trunk, new THREE.Matrix4().makeTranslation(x, y, z));
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + 0.4, g = bananaLeaf(h * 0.55, h * 0.2, 0.9, ang);
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y + h - 0.1, z));
    b.add(g, i % 2 ? M.leafC : M.banana);
  }
}

/** kitClone without importing it twice (build.ts exports it; this keeps the call site tidy) */
import { kitClone } from "./build";
const kitCloneSafe = kitClone;
