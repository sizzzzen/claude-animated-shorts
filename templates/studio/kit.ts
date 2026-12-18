// The studio's set kit: the procedural pieces a location is assembled from. Geometry only (no story, no camera), all
// built in one Batch so a whole set is a handful of draw calls. Sawah pieces are the kampung pack's, re-tuned for a
// flat studio stage; the market (los, meja, keranjang, lampu) is new here.
import * as THREE from "three";
import { Batch, boxGeo, lam, quad, tri, V } from "./build";
import { ctex, grassHD, planksHD, stoneHD } from "./paint";
import { Pen } from "./toon";

export type Mats = Record<string, THREE.Material>;
export type V3 = [number, number, number];

const box = (b: Batch, m: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tile = 0) =>
  b.add(boxGeo(V(x0, y0, z0), V(x1, y1, z1), tile), m);

// ---------------- textures ----------------
/** flooded paddy: the surface mirrors the sky, seedling rows break it up */
export const paddyTex = () => ctex("sPaddy", 512, 512, (g, r) => {
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, "#e0a37e"); gr.addColorStop(0.45, "#c48f76"); gr.addColorStop(1, "#9a8472");
  g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18; i++) {
    const y = r() * 512, h = 26 + r() * 70;
    g.fillStyle = `rgba(255,224,176,${0.1 + r() * 0.14})`; g.fillRect(0, y, 512, h);
  }
  for (let i = 0; i < 14; i++) {
    g.fillStyle = `rgba(72,86,92,${0.08 + r() * 0.1})`;
    g.beginPath(); g.ellipse(r() * 512, r() * 512, 40 + r() * 90, 8 + r() * 20, 0, 0, 7); g.fill();
  }
  for (let i = 0; i < 26; i++) {
    const y = r() * 512, h = 3 + r() * 9, a = 0.16 + r() * 0.18;
    g.fillStyle = `rgba(255,236,200,${a})`; g.fillRect(0, y, 512, h);
    g.fillStyle = `rgba(255,214,160,${a * 0.6})`; g.fillRect(0, y + h, 512, 1.5);
  }
  for (let y = 10; y < 512; y += 26) {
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

/** harvested stubble: mown rows of cut straw over bare earth */
export const stubbleTex = () => ctex("sStubble", 512, 512, (g, r) => {
  g.fillStyle = "#bda45f"; g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 34) {
    g.fillStyle = `rgba(${168 + r() * 26},${142 + r() * 24},${82 + r() * 20},0.55)`; g.fillRect(0, y, 512, 17);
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

/** packed earth: the market floor */
export const dirtTex = () => ctex("sDirt", 256, 256, (g, r) => {
  g.fillStyle = "#9a7650"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 80; i++) { g.fillStyle = `rgba(${120 + r() * 50},${90 + r() * 40},${60 + r() * 30},0.35)`; g.beginPath(); g.ellipse(r() * 256, r() * 256, 4 + r() * 18, 2 + r() * 9, r() * 3, 0, 7); g.fill(); }
  for (let i = 0; i < 26; i++) { g.fillStyle = r() < 0.5 ? "#6b5640" : "#a99372"; g.beginPath(); g.arc(r() * 256, r() * 256, 1 + r() * 3, 0, 7); g.fill(); }
});

/** bamboo / woven-wall slats */
export const bambooTex = () => ctex("sBamboo", 512, 512, (g, r) => {
  g.fillStyle = "#b5894f"; g.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 32) {
    g.fillStyle = r() < 0.5 ? "#c69a5c" : "#a97c44"; g.fillRect(x + 1, 0, 30, 512);
    g.fillStyle = "rgba(70,45,25,0.55)"; g.fillRect(x, 0, 1.6, 512);
    g.fillStyle = "rgba(255,225,170,0.16)"; g.fillRect(x + 4, 0, 3, 512);
  }
  for (let y = 70; y < 512; y += 128) {
    g.fillStyle = "rgba(80,52,28,0.55)"; g.fillRect(0, y, 512, 3);
    g.fillStyle = "rgba(240,210,160,0.25)"; g.fillRect(0, y + 3, 512, 2);
  }
  for (let i = 0; i < 60; i++) { g.fillStyle = "rgba(60,40,25,0.10)"; g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 20 + r() * 70); }
});

/** thatch: straw combs laid in courses */
export const thatchTex = () => ctex("sThatch", 512, 512, (g, r) => {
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

/** terracotta roof tiles */
export const tileTex = () => ctex("sTile", 512, 512, (g, r) => {
  g.fillStyle = "#a4523a"; g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 32) {
    for (let x = (y / 32) % 2 ? -16 : 0; x < 512; x += 32) {
      g.fillStyle = r() < 0.5 ? "#b76046" : "#96462f";
      g.beginPath(); g.arc(x + 16, y + 30, 15, Math.PI, 0); g.fill();
      g.strokeStyle = "rgba(70,30,22,0.55)"; g.lineWidth = 2; g.stroke();
    }
  }
});

/** merah putih on a pole */
export const flagTex = () => ctex("sFlag", 256, 160, (g) => {
  g.fillStyle = "#f4efe2"; g.fillRect(0, 0, 256, 160);
  g.fillStyle = "#c8323a"; g.fillRect(0, 0, 256, 80);
  g.fillStyle = "rgba(60,30,30,0.08)"; for (let x = 0; x < 256; x += 16) g.fillRect(x, 0, 2, 160);
  g.fillStyle = "rgba(255,255,255,0.10)"; g.fillRect(0, 78, 256, 3);
  g.fillStyle = "rgba(90,70,60,0.10)"; g.fillRect(0, 150, 256, 10);
});

/** a painted board: "PASAR PAGI" etc. one texture per title */
export const signTex = (title: string, sub: string) => ctex(`sSign|${title}|${sub}`, 640, 240, (g) => {
  g.fillStyle = "#3a261a"; g.fillRect(0, 0, 640, 240);
  g.strokeStyle = "#e8c98e"; g.lineWidth = 8; g.strokeRect(12, 12, 616, 216);
  g.fillStyle = "#f4e3c0"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "bold 68px sans-serif"; g.fillText(title, 320, 96);
  g.font = "bold 32px sans-serif"; g.fillStyle = "#e8c98e"; g.fillText(sub, 320, 174);
});

/** striped tarpaulin for the market roofs */
export const tarpTex = (c0: string, c1: string) => ctex(`sTarp|${c0}|${c1}`, 256, 256, (g) => {
  g.fillStyle = c0; g.fillRect(0, 0, 256, 256);
  g.fillStyle = c1;
  for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 32, 256);
  g.fillStyle = "rgba(255,255,255,0.10)"; g.fillRect(0, 0, 256, 6);
  g.fillStyle = "rgba(60,40,30,0.12)"; g.fillRect(0, 250, 256, 6);
});

/** soft clump card / dry straw tuft, alpha-tested */
export const clumpTex = () => ctex("sClump", 128, 128, (g, r) => {
  g.clearRect(0, 0, 128, 128); g.lineCap = "round";
  for (let i = 0; i < 16; i++) {
    const x = 64 + (r() - 0.5) * 40, h = 40 + r() * 62, bend = (r() - 0.5) * 26;
    g.strokeStyle = r() < 0.5 ? "#7fae4f" : "#6a9642"; g.lineWidth = 3 + r() * 2;
    g.beginPath(); g.moveTo(x, 126); g.quadraticCurveTo(x + bend * 0.4, 126 - h * 0.6, x + bend, 126 - h); g.stroke();
  }
  g.fillStyle = "rgba(60,80,30,0.35)"; g.beginPath(); g.ellipse(64, 122, 30, 6, 0, 0, 7); g.fill();
});
export const strawClumpTex = () => ctex("sStrawClump", 128, 128, (g, r) => {
  g.clearRect(0, 0, 128, 128); g.lineCap = "round";
  for (let i = 0; i < 20; i++) {
    const x = 64 + (r() - 0.5) * 50, h = 30 + r() * 54, bend = (r() - 0.5) * 34;
    g.strokeStyle = ["#dcc27a", "#c9aa5e", "#e8d29a", "#b7954f"][i % 4]; g.lineWidth = 2.4 + r() * 2;
    g.beginPath(); g.moveTo(x, 126); g.quadraticCurveTo(x + bend * 0.4, 126 - h * 0.55, x + bend, 126 - h); g.stroke();
  }
  g.fillStyle = "rgba(116,88,42,0.3)"; g.beginPath(); g.ellipse(64, 123, 30, 6, 0, 0, 7); g.fill();
});
/** volcano plume puff */
export const smokeTex = () => ctex("sPlume", 256, 256, (g) => {
  const p = new Pen(g);
  for (const [x, y, r, c] of [[92, 150, 62, "#b7a9b4"], [152, 120, 72, "#c9bcc4"], [168, 168, 56, "#a99ca8"], [120, 98, 48, "#ded3d2"]] as const)
    p.ell(x, y, r, r * 0.85, c, 0);
});
export const discTex = () => ctex("sSunDisc", 128, 128, (g) => {
  const gr = g.createRadialGradient(64, 64, 58, 64, 64, 64); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
});
export const haloTex = () => ctex("sSunHalo", 256, 256, (g) => {
  const im = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const u = Math.hypot(x - 127.5, y - 127.5) / 128;
    const a = (0.55 * Math.exp(-((u / 0.25) ** 2)) + 0.35 * Math.exp(-((u / 0.6) ** 2))) * (1 - Math.min(1, Math.max(0, (u - 0.8) / 0.2)));
    const i = (y * 256 + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = 255; im.data[i + 3] = Math.round(255 * Math.min(1, a));
  }
  g.putImageData(im, 0, 0);
});

// ---------------- materials ----------------
export const makeMats = (): Mats => ({
  grass: lam("sGrass", () => ({ map: grassHD(), color: "#c8c184" })),
  stubble: lam("sStubbleM", () => ({ map: stubbleTex() })),
  dirt: lam("sDirtM", () => ({ map: dirtTex(), side: THREE.DoubleSide })),
  pathDirt: lam("sPathM", () => ({ map: dirtTex(), color: "#f4e2c6", side: THREE.DoubleSide })),
  mud: lam("sMud", () => ({ color: "#6f5138" })),
  paddy: new THREE.MeshBasicMaterial({ map: paddyTex() }),
  bamboo: lam("sBambooM", () => ({ map: bambooTex() })),
  plank: lam("sPlank", () => ({ map: planksHD() })),
  thatch: lam("sThatchM", () => ({ map: thatchTex(), side: THREE.DoubleSide })),
  tile: lam("sTileM", () => ({ map: tileTex(), side: THREE.DoubleSide })),
  stone: lam("sStone", () => ({ map: stoneHD("sStone", ["#cfc0a8", "#c4b49b", "#d8cbb4", "#b9a992"], "#9b8b76") })),
  trunk: lam("sTrunk", () => ({ color: "#8b6646" })),
  palm: lam("sPalmTrunk", () => ({ color: "#9c7b56" })),
  leafA: lam("sLeafA", () => ({ color: "#4f8f3d", side: THREE.DoubleSide })),
  leafB: lam("sLeafB", () => ({ color: "#3f7c35", side: THREE.DoubleSide })),
  leafC: lam("sLeafC", () => ({ color: "#63a34a", side: THREE.DoubleSide })),
  banana: lam("sBanana", () => ({ color: "#5fa344", side: THREE.DoubleSide })),
  bambooLeaf: lam("sBambooLeaf", () => ({ color: "#548f3e", side: THREE.DoubleSide })),
  wood: lam("sWood", () => ({ color: "#7a5638" })),
  dark: lam("sDark", () => ({ color: "#2c2320" })),
  clothRed: lam("sClothRed", () => ({ color: "#b9463c", side: THREE.DoubleSide })),
  clothWhite: lam("sClothWhite", () => ({ color: "#efe6d2", side: THREE.DoubleSide })),
  tarpA: lam("sTarpA", () => ({ map: tarpTex("#3f6f8f", "#e8dcc0"), side: THREE.DoubleSide })),
  tarpB: lam("sTarpB", () => ({ map: tarpTex("#a8503f", "#e8dcc0"), side: THREE.DoubleSide })),
  tarpC: lam("sTarpC", () => ({ map: tarpTex("#4a7a4a", "#efe2c4"), side: THREE.DoubleSide })),
  basket: lam("sBasket", () => ({ color: "#b4823f" })),
  sack: lam("sSack", () => ({ color: "#d9c8a2" })),
  produceA: lam("sProdA", () => ({ color: "#c94a38" })),
  produceB: lam("sProdB", () => ({ color: "#5f8f3a" })),
  produceC: lam("sProdC", () => ({ color: "#e0a63a" })),
  volcano: new THREE.MeshBasicMaterial({ color: "#6a5b74" }),
  ridge: new THREE.MeshBasicMaterial({ color: "#8a7389" }),
});
export const signMat = (title: string, sub: string) =>
  lam(`sSignM|${title}|${sub}`, () => ({ map: signTex(title, sub), alphaTest: 0.4, side: THREE.DoubleSide }));
export const flagMat = () => lam("sFlagM", () => ({ map: flagTex(), side: THREE.DoubleSide }));
export const lampMat = () => lam("sLamp", () => ({ color: "#fff0c8", emissive: new THREE.Color(1, 0.82, 0.5), emissiveIntensity: 1 }));

// ---------------- ground ----------------
/** flat quad facing up, UV tiled */
export const groundQuad = (b: Batch, x0: number, x1: number, z0: number, z1: number, y: number, u: number, v: number, mat: THREE.Material) =>
  b.add(quad(V(x0, y, z1), V(x1, y, z1), V(x1, y, z0), V(x0, y, z0), u, v), mat);

/** grass-capped bund between two levels, along x at z */
export const bund = (b: Batch, x0: number, x1: number, z: number, yUp: number, yLo: number, M: Mats) => {
  b.add(boxGeo(V(x0, yLo - 0.3, z - 0.55), V(x1, yUp + 0.3, z + 0.55), 2), M.mud);
  groundQuad(b, x0, x1, z - 0.55, z + 0.55, yUp + 0.315, 26, 0.5, M.stubble);
};

/** dirt ribbon along a centreline */
export const path = (b: Batch, pts: [number, number][], w: number, y: number, mat: THREE.Material) => {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * w / 2, nz = (dx / l) * w / 2;
    b.add(quad(V(x0 + nx, y, z0 + nz), V(x1 + nx, y, z1 + nz), V(x1 - nx, y, z1 - nz), V(x0 - nx, y, z0 - nz), 1, 2.4), mat);
  }
};

/** standing straw stook, tied at the waist */
export const stook = (b: Batch, x: number, y: number, z: number, r: number, h: number, M: Mats) => {
  b.add(new THREE.ConeGeometry(r, h, 10, 2), M.thatch, new THREE.Matrix4().makeTranslation(x, y + h / 2, z));
  b.add(new THREE.CylinderGeometry(r * 0.38, r * 0.41, 0.06, 10), M.dark, new THREE.Matrix4().makeTranslation(x, y + h * 0.62, z));
};

/** a farmer bent over the paddy: back + conical caping */
export const farmer = (b: Batch, x: number, y: number, z: number, yaw: number, M: Mats) => {
  const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  b.add(new THREE.CylinderGeometry(0.12, 0.17, 0.52, 7).translate(0, 0.26, 0), M.dark, m.clone());
  b.add(new THREE.ConeGeometry(0.4, 0.26, 10), M.thatch, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.62, 0)));
};

// ---------------- buildings ----------------
/** stilt house: posts, platform, woven walls, steep roof, veranda, ladder */
export const rumah = (b: Batch, x: number, y: number, z: number, w: number, d: number, h: number, yaw: number, M: Mats, roof: "thatch" | "tile") => {
  const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  const add = (g: THREE.BufferGeometry, mat: THREE.Material) => b.add(g, mat, m);
  const hw = w / 2, hd = d / 2, ph = 1.35;
  const post = (px: number, pz: number) => b.add(new THREE.CylinderGeometry(0.11, 0.13, ph, 8).translate(0, ph / 2, 0), M.wood, m.clone().multiply(new THREE.Matrix4().makeTranslation(px, 0, pz)));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) post(sx * (hw - 0.35), sz * (hd - 0.35));
  post(0, hd - 0.35); post(0, -hd + 0.35);
  add(boxGeo(V(-hw - 0.5, ph, -hd - 0.5), V(hw + 0.5, ph + 0.18, hd + 1.1), 2), M.plank);
  add(boxGeo(V(-hw, ph + 0.18, -hd), V(hw, ph + 0.18 + h, hd), 2), M.bamboo);
  for (const wx of [-0.24, 0.24]) {
    add(boxGeo(V(wx * w - 0.42, ph + 0.85, hd - 0.02), V(wx * w + 0.42, ph + 1.65, hd + 0.06), 0), M.dark);
    add(boxGeo(V(wx * w - 0.5, ph + 0.78, hd - 0.01), V(wx * w + 0.5, ph + 0.84, hd + 0.07), 0), M.wood);
  }
  add(boxGeo(V(-0.42, ph + 0.18, hd - 0.02), V(0.42, ph + 1.75, hd + 0.06), 0), M.dark);
  add(boxGeo(V(-hw - 0.4, ph + 0.18, hd + 0.55), V(hw + 0.4, ph + 0.28, hd + 0.7), 0), M.wood);
  for (const px of [-hw + 0.2, -0.8, 0.8, hw - 0.2]) add(boxGeo(V(px - 0.05, ph + 0.18, hd + 0.58), V(px + 0.05, ph + 0.95, hd + 0.66), 0), M.wood);
  add(boxGeo(V(-hw - 0.4, ph + 0.95, hd + 0.58), V(hw + 0.4, ph + 1.03, hd + 0.68), 0), M.wood);
  for (const lx of [-0.45, 0.45]) add(boxGeo(V(lx - 0.04, 0.05, hd + 0.9), V(lx + 0.04, ph + 0.2, hd + 1.0), 0), M.wood);
  for (let i = 1; i < 5; i++) add(boxGeo(V(-0.45, (i * ph) / 5, hd + 0.92), V(0.45, (i * ph) / 5 + 0.06, hd + 0.99), 0), M.wood);
  const eave = ph + 0.18 + h + 0.18, ridge = eave + Math.max(1.5, d * 0.62), o = 0.55;
  const rm = roof === "tile" ? M.tile : M.thatch;
  add(quad(V(-hw - o, eave, hd + o), V(hw + o, eave, hd + o), V(hw + o, ridge, 0), V(-hw - o, ridge, 0), 3.2, 2), rm);
  add(quad(V(hw + o, eave, -hd - o), V(-hw - o, eave, -hd - o), V(-hw - o, ridge, 0), V(hw + o, ridge, 0), 3.2, 2), rm);
  add(tri(V(-hw, eave, -hd), V(-hw, eave, hd), V(-hw, ridge, 0)), M.bamboo);
  add(tri(V(hw, eave, hd), V(hw, eave, -hd), V(hw, ridge, 0)), M.bamboo);
  add(boxGeo(V(-hw - o - 0.15, ridge - 0.08, -0.1), V(hw + o + 0.15, ridge + 0.1, 0.1)), M.wood);
  for (const s of [-1, 1]) {
    const g = boxGeo(V(-0.08, -0.05, -0.45), V(0.08, 0.08, 0.45), 0);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(m, new THREE.Matrix4().makeRotationX(s * 0.45).setPosition(s * (hw + o + 0.3), ridge + 0.22, 0)));
    b.add(g, M.wood);
  }
};

/** open-front warung with a painted board */
export const warung = (b: Batch, x: number, y: number, z: number, w: number, d: number, M: Mats, sign: string) => {
  const hw = w / 2, hd = d / 2, ph = 1.1, h = 2.15;
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    b.add(new THREE.CylinderGeometry(0.09, 0.11, ph, 8).translate(0, ph / 2, 0), M.wood, new THREE.Matrix4().makeTranslation(x + sx * (hw - 0.25), y, z + sz * (hd - 0.25)));
  box(b, M.plank, x - hw - 0.35, x + hw + 0.35, y + ph, y + ph + 0.16, z - hd - 0.35, z + hd + 0.35, 2);
  box(b, M.bamboo, x - hw, x + hw, y + ph + 0.16, y + ph + h, z - hd, z - hd + 0.12, 2);
  box(b, M.bamboo, x - hw, x - hw + 0.12, y + ph + 0.16, y + ph + h, z - hd, z + hd, 2);
  box(b, M.bamboo, x + hw - 0.12, x + hw, y + ph + 0.16, y + ph + h, z - hd, z + hd, 2);
  box(b, M.wood, x - hw + 0.15, x + hw - 0.15, y + ph + 0.16, y + ph + 0.95, z + hd - 0.55, z + hd - 0.1);
  box(b, M.wood, x + hw + 0.1, x + hw + 1.6, y + 0.42, y + 0.55, z + hd - 0.4, z + hd + 0.35);
  for (const bx of [x + hw + 0.25, x + hw + 1.45]) box(b, M.wood, bx - 0.05, bx + 0.05, y, y + 0.42, z + hd - 0.3, z + hd + 0.25);
  const eave = y + ph + h + 0.1, ridge = eave + 1.35, o = 0.6;
  b.add(quad(V(x - hw - o, eave, z + hd + o), V(x + hw + o, eave, z + hd + o), V(x + hw + o, ridge, z), V(x - hw - o, ridge, z), 3, 1.8), M.thatch);
  b.add(quad(V(x + hw + o, eave, z - hd - o), V(x - hw - o, eave, z - hd - o), V(x - hw - o, ridge, z), V(x + hw + o, ridge, z), 3, 1.8), M.thatch);
  b.add(tri(V(x - hw, eave, z - hd), V(x - hw, eave, z + hd), V(x - hw, ridge, z)), M.bamboo);
  b.add(tri(V(x + hw, eave, z + hd), V(x + hw, eave, z - hd), V(x + hw, ridge, z)), M.bamboo);
  const sg = new THREE.PlaneGeometry(2.5, 0.94);
  b.add(sg, signMat("WARUNG", sign), new THREE.Matrix4().makeTranslation(x, y + ph + h + 0.05, z + hd + 0.62));
};

/** rice barn on stilts with a conical thatch cap */
export const lumbung = (b: Batch, x: number, y: number, z: number, M: Mats) => {
  const ph = 1.0, w = 2.6;
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    b.add(new THREE.CylinderGeometry(0.09, 0.11, ph, 8).translate(0, ph / 2, 0), M.wood, new THREE.Matrix4().makeTranslation(x + sx * 0.9, y, z + sz * 0.9));
  box(b, M.plank, x - w / 2, x + w / 2, y + ph, y + ph + 0.14, z - w / 2, z + w / 2, 2);
  box(b, M.bamboo, x - 1.15, x + 1.15, y + ph + 0.14, y + ph + 1.9, z - 1.15, z + 1.15, 2);
  b.add(new THREE.ConeGeometry(2.1, 2.0, 12), M.thatch, new THREE.Matrix4().makeTranslation(x, y + ph + 1.9 + 1.0, z));
};

/** small Javanese mosque: square walls, tiered pyramidal roof, slim minaret */
export const masjid = (b: Batch, x: number, y: number, z: number, M: Mats) => {
  box(b, M.stone, x - 3, x + 3, y, y + 3.6, z - 3, z + 3, 2);
  let yy = y + 3.6, r = 3.4;
  for (let i = 0; i < 3; i++) {
    const g = new THREE.ConeGeometry(r, 0.9, 4, 1);
    g.rotateY(Math.PI / 4);
    b.add(g, M.tile, new THREE.Matrix4().makeTranslation(x, yy + 0.45, z));
    yy += 0.62; r *= 0.66;
  }
  box(b, M.stone, x + 4.6, x + 5.6, y, y + 8.5, z - 0.5, z + 0.5, 2);
  b.add(new THREE.SphereGeometry(0.62, 12, 10), M.tile, new THREE.Matrix4().makeTranslation(x + 5.1, y + 8.85, z));
  b.add(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), M.wood, new THREE.Matrix4().makeTranslation(x + 5.1, y + 9.4, z));
};

/** bamboo fence along z */
export const fence = (b: Batch, x: number, z0: number, z1: number, y: number, M: Mats) => {
  const n = Math.max(2, Math.round(Math.abs(z1 - z0) / 1.4));
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n;
    b.add(new THREE.CylinderGeometry(0.05, 0.06, 1.1, 6).translate(0, 0.55, 0), M.wood, new THREE.Matrix4().makeTranslation(x, y, z));
  }
  for (const h of [0.45, 0.92])
    b.add(new THREE.CylinderGeometry(0.035, 0.035, Math.abs(z1 - z0), 6).rotateX(Math.PI / 2), M.wood, new THREE.Matrix4().makeTranslation(x, y + h, (z0 + z1) / 2));
};

/** three cloths on a line */
export const laundry = (b: Batch, x: number, y: number, z: number, M: Mats) => {
  b.add(new THREE.CylinderGeometry(0.025, 0.025, 5.4, 5).rotateZ(Math.PI / 2), M.wood, new THREE.Matrix4().makeTranslation(x, y + 3.4, z));
  for (let i = 0; i < 3; i++) {
    const cx = x - 1.8 + i * 1.6, w = 0.75 + (i % 2) * 0.2, h = 0.85 - (i % 2) * 0.2;
    const mat = i === 1 ? M.clothRed : i === 0 ? M.clothWhite : M.clothRed;
    b.add(quad(V(cx - w / 2, y + 3.4, z), V(cx + w / 2, y + 3.4, z), V(cx + w / 2, y + 3.4 - h, z + 0.08), V(cx - w / 2, y + 3.4 - h, z + 0.08)), mat);
  }
};

// ---------------- planting ----------------
/** coconut palm: leaning segmented trunk, crown of drooping fronds */
export const palm = (b: Batch, x: number, y: number, z: number, h: number, lean: number, seed: number, M: Mats) => {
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
  for (let i = 0; i < 3; i++)
    b.add(new THREE.SphereGeometry(0.17, 10, 8), M.leafC, new THREE.Matrix4().makeTranslation(top.x + (rr(7) - 0.5) * 0.4, top.y - 0.18 - rr(8) * 0.2, top.z + (rr(9) - 0.5) * 0.4));
};

/** one drooping frond as a tapered ribbon (local +x outward, drooping in -y) */
const frondMesh = (len: number, wid: number, droop: number, ang: number) => {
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
};

/** banana clump: tall paddle leaves on a short stem */
export const banana = (b: Batch, x: number, y: number, z: number, h: number, seed: number, M: Mats) => {
  const rr = (i: number) => { const v = Math.sin(seed * 7.3 + i * 91.1) * 43758.5; return v - Math.floor(v); };
  b.add(new THREE.CylinderGeometry(0.09, 0.14, h * 0.55, 7).translate(0, h * 0.275, 0), M.trunk, new THREE.Matrix4().makeTranslation(x, y, z));
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2 + rr(i) * 0.6, len = h * (0.62 + rr(i + 1) * 0.25), wid = len * 0.34;
    const g = bananaLeaf(len, wid, 0.5 + rr(i + 3) * 0.4, ang);
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y + h * 0.5, z));
    b.add(g, i % 2 ? M.banana : M.leafC);
  }
};
const bananaLeaf = (len: number, wid: number, droop: number, ang: number) => {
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
};

/** bamboo clump: thin culms with leaf lobes */
export const bamboo = (b: Batch, x: number, y: number, z: number, n: number, M: Mats) => {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + i * 0.7, dx = Math.cos(a) * (0.25 + (i % 3) * 0.2), dz = Math.sin(a) * (0.25 + (i % 2) * 0.22);
    const h = 5.5 + (i % 4) * 1.3;
    b.add(new THREE.CylinderGeometry(0.045, 0.065, h, 6).translate(0, h / 2, 0), M.wood, new THREE.Matrix4().makeTranslation(x + dx, y, z + dz));
    for (let k = 0; k < 3; k++)
      b.add(new THREE.SphereGeometry(0.5 + (k % 2) * 0.22, 8, 6), M.bambooLeaf,
        new THREE.Matrix4().compose(V(x + dx + (k - 1) * 0.28, y + h - 0.2 - k * 0.45, z + dz + (k % 2 ? 0.2 : -0.18)), new THREE.Quaternion(), V(1.3, 0.4, 1.3)));
  }
};

/** papaya: bare trunk and a rosette of broad leaves */
export const papaya = (b: Batch, x: number, y: number, z: number, h: number, M: Mats) => {
  b.add(new THREE.CylinderGeometry(0.09, 0.13, h, 8).translate(0, h / 2, 0), M.trunk, new THREE.Matrix4().makeTranslation(x, y, z));
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + 0.4, g = bananaLeaf(h * 0.55, h * 0.2, 0.9, ang);
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y + h - 0.1, z));
    b.add(g, i % 2 ? M.leafC : M.banana);
  }
};

// ---------------- market ----------------
/** a market stall: four posts, a sagging tarp roof, a counter full of produce, a back shelf */
export const los = (b: Batch, x: number, y: number, z: number, w: number, d: number, seed: number, M: Mats, hue = 0) => {
  const hw = w / 2, hd = d / 2, ph = 2.15;
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    b.add(new THREE.CylinderGeometry(0.055, 0.07, ph, 6).translate(0, ph / 2, 0), M.wood, new THREE.Matrix4().makeTranslation(x + sx * (hw - 0.12), y, z + sz * (hd - 0.12)));
  // counter
  box(b, M.plank, x - hw + 0.18, x + hw - 0.18, y + 0.7, y + 0.8, z + hd - 0.75, z + hd - 0.1);
  for (const lx of [-hw + 0.3, hw - 0.3]) box(b, M.wood, x + lx - 0.05, x + lx + 0.05, y, y + 0.7, z + hd - 0.6, z + hd - 0.25);
  // back shelf + crates
  box(b, M.plank, x - hw + 0.2, x + hw - 0.2, y + 0.95, y + 1.05, z - hd + 0.15, z - hd + 0.55);
  for (let i = 0; i < 3; i++) {
    const cx = x - hw + 0.55 + i * (w - 1.1) / 2.2, hh = 0.26 + (i % 2) * 0.08;
    box(b, i % 2 ? M.produceB : M.produceC, cx - 0.28, cx + 0.28, y + 1.05, y + 1.05 + hh, z - hd + 0.18, z - hd + 0.52);
  }
  // produce on the counter: baskets of fruit
  for (let i = 0; i < 3; i++) {
    const cx = x - hw + 0.6 + i * (w - 1.2) / 2, cz = z + hd - 0.42;
    keranjang(b, cx, y + 0.8, cz, 0.24, M, seed + i);
    b.add(new THREE.SphereGeometry(0.17, 10, 8), i % 2 ? M.produceA : M.produceC, new THREE.Matrix4().makeTranslation(cx, y + 0.93, cz));
  }
  // tarp roof: ridge along x, sagging eaves
  const eave = y + ph, ridge = eave + 0.5, o = 0.5;
  const tarp = hue === 0 ? M.tarpA : hue === 1 ? M.tarpB : M.tarpC;
  b.add(quad(V(x - hw - o, eave, z + hd + o), V(x + hw + o, eave, z + hd + o), V(x + hw + o, ridge, z), V(x - hw - o, ridge, z), 2.4, 1.4), tarp);
  b.add(quad(V(x + hw + o, eave, z - hd - o), V(x - hw - o, eave, z - hd - o), V(x - hw - o, ridge, z), V(x + hw + o, ridge, z), 2.4, 1.4), tarp);
  b.add(tri(V(x - hw, eave, z - hd), V(x - hw, eave, z + hd), V(x - hw, ridge, z)), tarp);
  b.add(tri(V(x + hw, eave, z + hd), V(x + hw, eave, z - hd), V(x + hw, ridge, z)), tarp);
  b.add(boxGeo(V(x - hw - o - 0.1, ridge - 0.05, z - 0.05), V(x + hw + o + 0.1, ridge + 0.06, z + 0.05)), M.wood);
  // a bench in front
  box(b, M.wood, x - 0.6, x + 0.6, y + 0.4, y + 0.47, z + hd + 0.5, z + hd + 0.8);
  for (const bx of [-0.5, 0.5]) box(b, M.wood, x + bx - 0.04, x + bx + 0.04, y, y + 0.4, z + hd + 0.55, z + hd + 0.75);
};

/** rattan basket */
export const keranjang = (b: Batch, x: number, y: number, z: number, r: number, M: Mats, seed = 0) => {
  const rr = (i: number) => { const v = Math.sin(seed * 3.7 + i * 12.9) * 43758.5; return v - Math.floor(v); };
  b.add(new THREE.CylinderGeometry(r, r * 0.78, r * 1.15, 12).translate(0, r * 0.58, 0), M.basket, new THREE.Matrix4().makeTranslation(x, y, z));
  b.add(new THREE.TorusGeometry(r, r * 0.07, 6, 14).rotateX(Math.PI / 2), M.basket, new THREE.Matrix4().makeTranslation(x, y + r * 1.15, z));
  void rr;
};

/** a rice sack, slumped */
export const karung = (b: Batch, x: number, y: number, z: number, s: number, M: Mats) => {
  const g = new THREE.CylinderGeometry(s * 0.42, s * 0.5, s * 0.9, 9);
  b.add(g, M.sack, new THREE.Matrix4().makeTranslation(x, y + s * 0.42, z));
  b.add(new THREE.SphereGeometry(s * 0.42, 10, 8), M.sack, new THREE.Matrix4().compose(V(x, y + s * 0.9, z), new THREE.Quaternion(), V(1, 0.55, 1)));
  b.add(new THREE.CylinderGeometry(s * 0.13, s * 0.16, s * 0.18, 6), M.sack, new THREE.Matrix4().makeTranslation(x, y + s * 1.02, z));
};

/** bulbs strung between two poles, with the sag of a real cable */
export const lampu = (b: Batch, x0: number, x1: number, z: number, y: number, n: number) => {
  const mat = lampMat();
  for (let i = 0; i <= n; i++) {
    const u = i / n, sag = Math.sin(Math.PI * u) * 0.5;
    const px = x0 + (x1 - x0) * u;
    if (i % 2 === 0) {
      b.add(new THREE.SphereGeometry(0.075, 8, 6), mat, new THREE.Matrix4().makeTranslation(px, y - sag, z));
      b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 4), mat, new THREE.Matrix4().makeTranslation(px, y - sag + 0.09, z));
    }
  }
};

// ---------------- the comedy short's sets: a bedroom, a gang, a school gate ----------------
/** a wall clock facing +z (the film's "06:55"): rim, face, ticks, two hands, short pendulum */
export const wallClock = (b: Batch, x: number, y: number, z: number, r: number) => {
  const face = lam("sClockFace", () => ({ color: "#f4ecda" }));
  const rim = lam("sClockRim", () => ({ color: "#3a2b22" }));
  const hand = lam("sClockHand", () => ({ color: "#b9463c" }));
  const at = new THREE.Matrix4().makeTranslation(x, y, z);
  b.add(new THREE.CylinderGeometry(r, r, r * 0.14, 18).rotateX(Math.PI / 2), rim, at);
  b.add(new THREE.CylinderGeometry(r * 0.86, r * 0.86, r * 0.06, 18).rotateX(Math.PI / 2), face, at.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, r * 0.06)));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, long = i % 3 === 0;
    const rr = r * (long ? 0.72 : 0.76), len = r * (long ? 0.16 : 0.09), w = r * 0.035;
    b.add(new THREE.BoxGeometry(w, len, r * 0.03), rim, at.clone().multiply(new THREE.Matrix4().makeTranslation(Math.sin(a) * rr, Math.cos(a) * rr, r * 0.08)).multiply(new THREE.Matrix4().makeRotationZ(-a)));
  }
  // hands: 06:55 - the long minute hand on 11, the shorter hour hand a hair before 7 (55/60 of the way from 6 to 7)
  const h1 = (11 / 12) * Math.PI * 2, h2 = ((6 + 55 / 60) / 12) * Math.PI * 2;
  for (const [a, len, w] of [[h1, r * 0.68, 0.055], [h2, r * 0.44, 0.085]] as const) {
    const g = new THREE.BoxGeometry(r * w, len, r * 0.04).translate(0, len / 2, 0);
    g.applyMatrix4(new THREE.Matrix4().makeRotationZ(-a).setPosition(x, y, z + r * 0.1));
    b.add(g, hand);
  }
  b.add(new THREE.SphereGeometry(r * 0.07, 8, 6), rim, at.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, r * 0.12)));
};

/** a porthole window (facing +z) with a curtain rod on top */
export const windowPane = (b: Batch, x: number, y: number, z: number, w: number, h: number, M: Mats) => {
  const frame = lam("sFrameWhite", () => ({ color: "#e3d6bd" }));
  const glass = lam("sWindowGlass", () => ({ color: "#9fc6d6" }));
  b.add(quad(V(x - w / 2, y, z + 0.01), V(x + w / 2, y, z + 0.01), V(x + w / 2, y + h, z + 0.01), V(x - w / 2, y + h, z + 0.01)), glass);
  const t = 0.07;
  b.add(boxGeo(V(x - w / 2 - t, y - t, z), V(x + w / 2 + t, y, z + 0.1)), frame);
  b.add(boxGeo(V(x - w / 2 - t, y + h, z), V(x + w / 2 + t, y + h + t, z + 0.1)), frame);
  b.add(boxGeo(V(x - w / 2 - t, y, z), V(x - w / 2, y + h, z + 0.1)), frame);
  b.add(boxGeo(V(x + w / 2, y, z), V(x + w / 2 + t, y + h, z + 0.1)), frame);
  b.add(boxGeo(V(x - 0.03, y, z), V(x + 0.03, y + h, z + 0.1)), frame);
  b.add(boxGeo(V(x - w / 2, y + h * 0.52, z), V(x + w / 2, y + h * 0.55, z + 0.1)), frame);
  // a thin curtain on one side
  b.add(quad(V(x + w / 2 - 0.02, y - 0.25, z + 0.16), V(x + w / 2 + 0.6, y - 0.25, z + 0.16), V(x + w / 2 + 0.55, y + h + 0.3, z + 0.16), V(x + w / 2 - 0.02, y + h + 0.3, z + 0.16), 1, 1), M.clothRed);
  void M;
};

/** a bed: wooden frame, striped mattress, pillow and a rumpled blanket */
export const ranjang = (b: Batch, x: number, y: number, z: number, w: number, l: number, M: Mats) => {
  const hw = w / 2, hl = l / 2;
  box(b, M.wood, x - hw, x + hw, y + 0.42, y + 0.52, z - hl, z + hl, 1);
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    box(b, M.wood, x + sx * (hw - 0.08) - 0.05, x + sx * (hw - 0.08) + 0.05, y, y + 0.52, z + sz * (hl - 0.08) - 0.05, z + sz * (hl - 0.08) + 0.05);
  box(b, M.wood, x - hw, x + hw, y + 0.52, y + 1.02, z - hl, z - hl + 0.1, 1);   // headboard
  box(b, M.wood, x - hw, x + hw, y + 0.52, y + 0.72, z + hl - 0.1, z + hl, 1);     // footboard
  box(b, M.sack, x - hw + 0.06, x + hw - 0.06, y + 0.52, y + 0.72, z - hl + 0.1, z + hl - 0.1, 2);   // mattress
  b.add(new THREE.SphereGeometry(0.34, 12, 8).scale(1.5, 0.42, 0.82), M.clothWhite, new THREE.Matrix4().makeTranslation(x - 0.18, y + 0.78, z - hl + 0.52));
  // blanket: a slab over the lower half with a fold at its head edge
  const bm = lam("sBlanket", () => ({ color: "#5a7fa8" }));
  box(b, bm, x - hw - 0.04, x + hw + 0.04, y + 0.7, y + 0.78, z - hl + 0.95, z + hl + 0.05, 1);
  b.add(new THREE.CylinderGeometry(0.1, 0.1, w + 0.08, 8).rotateZ(Math.PI / 2), bm, new THREE.Matrix4().makeTranslation(x, y + 0.79, z - hl + 0.95));
};

/** a plain nightstand with a bed lamp */
export const nakas = (b: Batch, x: number, y: number, z: number, M: Mats) => {
  box(b, M.plank, x - 0.28, x + 0.28, y + 0.5, y + 0.56, z - 0.24, z + 0.24, 1);
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    box(b, M.wood, x + sx * 0.24 - 0.03, x + sx * 0.24 + 0.03, y, y + 0.5, z + sz * 0.2 - 0.03, z + sz * 0.2 + 0.03);
  box(b, M.clothWhite, x - 0.26, x + 0.26, y + 0.56, y + 0.6, z - 0.22, z + 0.22, 0);
  b.add(new THREE.CylinderGeometry(0.04, 0.06, 0.24, 8), M.wood, new THREE.Matrix4().makeTranslation(x, y + 0.72, z));
  b.add(new THREE.ConeGeometry(0.18, 0.2, 10), lampMat(), new THREE.Matrix4().makeTranslation(x, y + 0.94, z));
};

/** a wall with a doorway, built from four slabs so the gap is a real hole (and reads as depth in a wide shot) */
export const dinding = (b: Batch, x: number, z: number, w: number, h: number, doorW: number, doorX: number, M: Mats, mat: THREE.Material) => {
  const hw = w / 2, dh = 2.1;
  const x0 = x - hw, x1 = x + hw, d0 = doorX - doorW / 2, d1 = doorX + doorW / 2;
  box(b, mat, x0, d0, 0, h, z - 0.1, z + 0.1, 2);
  box(b, mat, d1, x1, 0, h, z - 0.1, z + 0.1, 2);
  box(b, mat, d0, d1, dh, h, z - 0.1, z + 0.1, 2);
  // skirting board and a door frame, so the wall has a bottom edge
  box(b, M.plank, x0, x1, 0, 0.14, z + 0.1, z + 0.15, 2);
  box(b, M.wood, d0 - 0.08, d0, 0, dh + 0.08, z + 0.1, z + 0.18);
  box(b, M.wood, d1, d1 + 0.08, 0, dh + 0.08, z + 0.1, z + 0.18);
  box(b, M.wood, d0 - 0.08, d1 + 0.08, dh, dh + 0.08, z + 0.1, z + 0.18);
};

/** a pot of red flowers on the ground */
export const potBunga = (b: Batch, x: number, y: number, z: number, s: number, M: Mats) => {
  const pot = lam("sPot", () => ({ color: "#b06a4a" }));
  b.add(new THREE.CylinderGeometry(0.18 * s, 0.14 * s, 0.3 * s, 10), pot, new THREE.Matrix4().makeTranslation(x, y + 0.15 * s, z));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.add(new THREE.SphereGeometry(0.07 * s, 7, 6), M.produceB, new THREE.Matrix4().makeTranslation(x + Math.cos(a) * 0.14 * s, y + 0.4 * s, z + Math.sin(a) * 0.14 * s));
  }
  b.add(new THREE.SphereGeometry(0.08 * s, 8, 6), M.produceA, new THREE.Matrix4().makeTranslation(x, y + 0.5 * s, z));
};

/** a utility pole with a cross arm, the way a komplek's lane is strung with them */
export const tiang = (b: Batch, x: number, z: number, h: number, M: Mats) => {
  b.add(new THREE.CylinderGeometry(0.11, 0.15, h, 8).translate(0, h / 2, 0), M.stone, new THREE.Matrix4().makeTranslation(x, 0, z));
  box(b, M.wood, x - 0.7, x + 0.7, h - 0.5, h - 0.42, z - 0.06, z + 0.06);
  box(b, M.wood, x - 0.55, x + 0.55, h - 1.0, h - 0.93, z - 0.05, z + 0.05);
};

/** a school gate: two concrete pillars, two leaves of painted iron bars, and an arch over the name plate.
 *  `closed` swings both leaves across the opening so they meet at the centre (bars shut for the Sunday punchline) */
export const gerbang = (b: Batch, x: number, z: number, w: number, M: Mats, name = "SMA 1 NUSANTARA", closed = false) => {
  const paint = lam("sGatePaint", () => ({ color: "#3f6f8f" }));
  const hw = w / 2, pw = 0.42;
  for (const sx of [-1, 1]) {
    const px = x + sx * hw;
    box(b, M.stone, px - pw / 2, px + pw / 2, 0, 2.55, z - pw / 2, z + pw / 2, 0.6);
    box(b, M.stone, px - pw / 2 - 0.06, px + pw / 2 + 0.06, 2.55, 2.7, z - pw / 2 - 0.06, z + pw / 2 + 0.06, 0.6);
  }
  // the leaves, swung open (each is a bar frame ~3 m wide) or shut across the opening: hinged at the pillars, open
  // leaves angle out toward the yard, closed leaves run straight from each hinge to the centre
  for (const sx of [-1, 1]) {
    const hinge = x + sx * (closed ? hw - pw / 2 : hw - pw / 2 - 0.02);
    const len = closed ? hw - pw / 2 + 0.02 : hw - pw - 0.1, ang = closed ? 0 : sx * 1.15;
    const m = new THREE.Matrix4().makeRotationY(ang).setPosition(hinge, 0, z + 0.1);
    const add = (g: THREE.BufferGeometry) => b.add(g, paint, m);
    for (const yy of [0.12, 1.05, 1.98]) {
      const g = new THREE.BoxGeometry(len, 0.07, 0.05).translate(-sx * len / 2, yy, 0);
      add(g);
    }
    for (let i = 0; i <= 5; i++) add(new THREE.BoxGeometry(0.05, 2.0, 0.05).translate(-sx * (len * i / 5), 1.05, 0));
    // spear tips on top
    for (let i = 0; i <= 5; i++) add(new THREE.ConeGeometry(0.045, 0.22, 6).translate(-sx * (len * i / 5), 2.16, 0));
  }
  // the arch over the gate, with the school's name on both faces
  box(b, M.stone, x - hw - 0.12, x + hw + 0.12, 2.7, 3.5, z - 0.16, z + 0.16, 0.6);
  const sg = new THREE.PlaneGeometry(Math.min(3.4, w * 0.7), Math.min(3.4, w * 0.7) * 0.37);
  for (const zz of [z + 0.18, z - 0.18]) b.add(sg, signMat("SEKOLAH", name), new THREE.Matrix4().makeRotationY(zz > z ? 0 : Math.PI).setPosition(x, 3.1, zz));
};

/** a rubbish bin for the school yard */
export const tongSampah = (b: Batch, x: number, y: number, z: number, M: Mats) => {
  const lid = lam("sBinLid", () => ({ color: "#3f6f8f" }));
  b.add(new THREE.CylinderGeometry(0.24, 0.2, 0.66, 12), lid, new THREE.Matrix4().makeTranslation(x, y + 0.33, z));
  b.add(new THREE.CylinderGeometry(0.26, 0.26, 0.08, 12), M.dark, new THREE.Matrix4().makeTranslation(x, y + 0.7, z));
};

// ---------------- the teacher room: whiteboard, desk, sofa, trophy cabinet ----------------
/** a whiteboard facing +z with a marker tray and a few lesson scribbles */
export const papanTulis = (b: Batch, x: number, y: number, z: number, w: number, h: number, M: Mats) => {
  const frame = lam("sBoardFrame", () => ({ color: "#9b8f7a" }));
  const board = lam("sBoardWhite", () => ({ color: "#f2efe4" }));
  const ink = lam("sBoardInk", () => ({ color: "#5a6f86" }));
  const red = lam("sBoardRed", () => ({ color: "#b9463c" }));
  box(b, frame, x - w / 2 - 0.05, x + w / 2 + 0.05, y - 0.05, y + h + 0.05, z - 0.04, z + 0.04, 0);
  box(b, board, x - w / 2, x + w / 2, y, y + h, z + 0.04, z + 0.07, 0);
  box(b, frame, x - w / 2, x + w / 2, y - 0.1, y - 0.05, z, z + 0.16, 0);
  // the lesson: a date, a few lines, an underline and a circled mark
  for (let i = 0; i < 4; i++) {
    const ww = i === 1 ? 1.7 : 1.0 + (i % 2) * 0.55;
    box(b, ink, x - w / 2 + 0.2, x - w / 2 + 0.2 + ww, y + h - 0.24 - i * 0.19, y + h - 0.21 - i * 0.19, z + 0.075, z + 0.085, 0);
  }
  box(b, red, x + w / 2 - 0.95, x + w / 2 - 0.25, y + 0.2, y + 0.23, z + 0.075, z + 0.085, 0);
  box(b, red, x + w / 2 - 0.85, x + w / 2 - 0.35, y + 0.33, y + 0.36, z + 0.075, z + 0.085, 0);
  void M;
};

/** the teacher's desk: a wide top, four legs, a drawer pedestal, papers and a mug */
export const mejaGuru = (b: Batch, x: number, z: number, w: number, d: number, M: Mats) => {
  box(b, M.plank, x - w / 2, x + w / 2, 0.74, 0.8, z - d / 2, z + d / 2, 1);
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    box(b, M.wood, x + sx * (w / 2 - 0.08) - 0.04, x + sx * (w / 2 - 0.08) + 0.04, 0, 0.74, z + sz * (d / 2 - 0.08) - 0.04, z + sz * (d / 2 - 0.08) + 0.04, 0);
  box(b, M.wood, x + w / 2 - 0.52, x + w / 2 - 0.08, 0.2, 0.74, z - d / 2 + 0.06, z + d / 2 - 0.06, 1);
  for (const y of [0.38, 0.58]) box(b, M.plank, x + w / 2 - 0.48, x + w / 2 - 0.12, y, y + 0.03, z + d / 2 - 0.02, z + d / 2 + 0.02, 0);
  // papers and a mug on the top
  box(b, M.clothWhite, x - w / 2 + 0.16, x - w / 2 + 0.68, 0.8, 0.83, z - 0.22, z + 0.02, 0);
  box(b, M.clothWhite, x - w / 2 + 0.2, x - w / 2 + 0.62, 0.83, 0.85, z - 0.18, z - 0.02, 0);
  b.add(new THREE.CylinderGeometry(0.06, 0.05, 0.13, 10), lam("sMug", () => ({ color: "#d9d2c2" })), new THREE.Matrix4().makeTranslation(x + 0.35, 0.865, z + 0.12));
};

/** a plain wooden chair */
export const kursi = (b: Batch, x: number, z: number, M: Mats) => {
  box(b, M.wood, x - 0.24, x + 0.24, 0.42, 0.47, z - 0.22, z + 0.22, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    box(b, M.wood, x + sx * 0.2 - 0.03, x + sx * 0.2 + 0.03, 0, 0.42, z + sz * 0.18 - 0.03, z + sz * 0.18 + 0.03, 0);
  box(b, M.wood, x - 0.24, x + 0.24, 0.47, 1.0, z + 0.14, z + 0.2, 0);
};

/** the parents' sofa against the back wall: seat top at 0.46 m so a seated actor's hips line up */
export const sofa = (b: Batch, x: number, z: number, w: number, M: Mats) => {
  const fab = lam("sSofa", () => ({ color: "#7a4a42" }));
  const seat = lam("sSofaSeat", () => ({ color: "#8f5a50" }));
  const cush = lam("sSofaCush", () => ({ color: "#9c655a" }));
  const d = 0.82;
  box(b, fab, x - w / 2, x + w / 2, 0.02, 0.34, z - d / 2, z + d / 2, 0);
  box(b, seat, x - w / 2 + 0.08, x - 0.02, 0.34, 0.46, z - d / 2 + 0.06, z + d / 2, 0);
  box(b, seat, x + 0.02, x + w / 2 - 0.08, 0.34, 0.46, z - d / 2 + 0.06, z + d / 2, 0);
  box(b, fab, x - w / 2, x + w / 2, 0.46, 1.08, z - d / 2, z - d / 2 + 0.2, 0);
  for (const s of [-1, 1])
    box(b, fab, x + s * (w / 2 - 0.12) - 0.12, x + s * (w / 2 - 0.12) + 0.12, 0.46, 0.78, z - d / 2, z + d / 2 - 0.05, 0);
  // two seat cushions and two back cushions, so the sofa reads even in a tight two-shot
  for (const s of [-1, 1]) {
    box(b, cush, x + s * 0.53 - 0.44, x + s * 0.53 + 0.44, 0.46, 0.5, z - d / 2 + 0.14, z + d / 2 - 0.06, 0);
    box(b, cush, x + s * 0.53 - 0.42, x + s * 0.53 + 0.42, 0.56, 0.96, z - d / 2 + 0.05, z - d / 2 + 0.16, 0);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    box(b, M.wood, x + sx * (w / 2 - 0.14) - 0.05, x + sx * (w / 2 - 0.14) + 0.05, 0, 0.08, z + sz * (d / 2 - 0.12) - 0.05, z + sz * (d / 2 - 0.12) + 0.05, 0);
};

/** a trophy cabinet against the back wall: open shelves of gold cups behind a glass front */
export const lemariTrofi = (b: Batch, x: number, z: number, w: number, h: number, M: Mats) => {
  const gold = lam("sTrophy", () => ({ color: "#d9a441" }));
  const glass = lam("sTrophyGlass", () => ({ color: "#d7e8ec", transparent: true, opacity: 0.22 }));
  const back = lam("sTrophyBack", () => ({ color: "#6d5a48" }));
  // carcass: back, top, bottom, sides
  box(b, back, x - w / 2, x + w / 2, 0.05, h, z - 0.22, z - 0.2, 1);
  box(b, M.wood, x - w / 2, x + w / 2, h - 0.06, h, z - 0.22, z + 0.18, 0);
  box(b, M.wood, x - w / 2, x + w / 2, 0, 0.12, z - 0.22, z + 0.18, 0);
  for (const s of [-1, 1]) box(b, M.wood, x + s * (w / 2 - 0.03) - 0.03, x + s * (w / 2 - 0.03) + 0.03, 0, h, z - 0.22, z + 0.18, 1);
  for (const y of [0.48, 0.92, 1.36]) {
    box(b, M.plank, x - w / 2 + 0.06, x + w / 2 - 0.06, y, y + 0.035, z - 0.2, z + 0.12, 0);
    for (let i = 0; i < 3; i++) {
      const tx = x - w / 2 + 0.18 + i * (w - 0.36) / 2;
      b.add(new THREE.CylinderGeometry(0.03, 0.055, 0.17, 8), gold, new THREE.Matrix4().makeTranslation(tx, y + 0.12, z - 0.04));
      b.add(new THREE.SphereGeometry(0.035, 8, 6), gold, new THREE.Matrix4().makeTranslation(tx, y + 0.22, z - 0.04));
    }
  }
  // glass doors, slightly proud of the frame
  box(b, glass, x - w / 2 + 0.06, x + w / 2 - 0.06, 0.12, h - 0.06, z + 0.14, z + 0.15, 0);
  box(b, M.wood, x - 0.012, x + 0.012, 0.12, h - 0.06, z + 0.12, z + 0.17, 0);
};
