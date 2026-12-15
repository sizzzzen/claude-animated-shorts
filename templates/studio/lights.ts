// Light presets per time of day. The sun is CAMERA-RELATIVE and frozen per shot (world.ts update()):
// az = degrees from the shot camera's forward axis (0 = sun straight ahead = backlight, +90 = screen right,
// 180 = behind camera), el = elevation. lit/shade/lift are LINEAR RGB multipliers for shade.ts (may exceed 1).
// Field names follow lighting.md 9.1 exactly (the CHAR and POST agents read them); values are tuned on renders.
type C3 = [number, number, number];
export type LightPreset = {
  az: number; el: number;
  lit: C3; shade: C3; lift: C3; lambert: number; sideK: number; term: number;      // world two-tone (shade.ts)
  charTint: C3; charShade: number; charGrad: number; bodyGrad: number; sideTint: C3; // character cards (cast.ts)
  blob: C3; actorShadow: boolean;                                                    // contact blobs / card shadows
  top: string; hor: string; skyCurve: C3; fog: string; fogNear: number; fogFar: number; sunDisc: string; // depth.md 6.5
  sunCol: string; sunI: number; sky: string; ground: string; hemiI: number;         // three lights (unpatched mats only)
  bias: number; normalBias: number;
};
export const LIGHTS: Record<"day" | "golden" | "morning", LightPreset> = {
  day: {
    az: 75, el: 48,
    lit: [1.58, 1.5, 1.33], shade: [0.3, 0.29, 0.36], lift: [0.05, 0.06, 0.11], lambert: 0.35, sideK: 0.84, term: 0.2,
    charTint: [1.0, 0.94, 0.92], charShade: 0.86, charGrad: 0.07, bodyGrad: 0.2, sideTint: [0.92, 0.90, 0.96],
    blob: [0.62, 0.58, 0.58], actorShadow: false,
    top: "#3e7fd2", hor: "#b8d0ec", skyCurve: [0.0, 0.5, 0.6], fog: "#b8d0ec", fogNear: 25, fogFar: 300, sunDisc: "#000000",
    sunCol: "#fff3e0", sunI: 2.8, sky: "#dcecff", ground: "#b49a78", hemiI: 0.55,
    bias: -0.00025, normalBias: 0.015,
  },
  golden: {
    az: 6, el: 10,
    lit: [1.44, 0.78, 0.36], shade: [0.36, 0.28, 0.23], lift: [0.15, 0.105, 0.075], lambert: 0.35, sideK: 0.84, term: 0.07,
    charTint: [1.0, 0.8, 0.6], charShade: 0.88, charGrad: 0.1, bodyGrad: 0.25, sideTint: [0.88, 0.82, 0.9],
    blob: [0.75, 0.74, 0.9], actorShadow: true,
    top: "#6a4f8c", hor: "#ffd08a", skyCurve: [0.05, 0.6, 1.0], fog: "#f2b78e", fogNear: 50, fogFar: 380, sunDisc: "#ffcf9e",
    sunCol: "#ffb877", sunI: 5.0, sky: "#e2bcae", ground: "#9c7663", hemiI: 0.55,
    bias: -0.0006, normalBias: 0.03,
  },
  // pasar pagi: low east sun, cool blue sky overhead with a warm gold horizon, long soft shadows
  morning: {
    az: -8, el: 13,
    lit: [1.34, 1.08, 0.84], shade: [0.34, 0.35, 0.44], lift: [0.08, 0.08, 0.11], lambert: 0.35, sideK: 0.84, term: 0.12,
    charTint: [1.0, 0.92, 0.8], charShade: 0.88, charGrad: 0.09, bodyGrad: 0.25, sideTint: [0.88, 0.87, 0.95],
    blob: [0.7, 0.7, 0.9], actorShadow: true,
    top: "#9dc0dd", hor: "#ffd8a4", skyCurve: [0.05, 0.3, 1.0], fog: "#e9cbaa", fogNear: 45, fogFar: 320, sunDisc: "#ffe6bf",
    sunCol: "#ffd5a2", sunI: 3.9, sky: "#cfe0ee", ground: "#8f7a63", hemiI: 0.6,
    bias: -0.0006, normalBias: 0.03,
  },
};

/** world-only look per light (sky stops by elevation in degrees, river colours, cloud palette). All colours are
 *  ON-SCREEN targets under the current PBR-Neutral tone map; world.ts pre-inverts the tone map (shade.ts untone). */
export type WorldLook = {
  sky: { c: string[]; e: number[] };                         // 5 stops: c[i] at elevation e[i] (deg), smoothstep between
  water: { near: string; mid: string; far: string; crest: string; trough: string; glint: string; shade: C3 };
  bounce: C3;                                                 // shade.ts uBounce: albedo x bounce on shaded faces turned to the lens
  sat: number;                                                // shade.ts uSat: world albedo saturation (1 = as painted)
  cloud: { lit: string; mid: string; shade: string };
};
export const LOOK: Record<"day" | "golden" | "morning", WorldLook> = {
  day: {
    // depth.md 2.2: horizon #9fb6e6 just above the skyline, upper sky #5e93d9 at ~20 deg (grade: frame top #5997e2)
    sky: { c: ["#b8d0ec", "#9cbfea", "#6a9fe0", "#4f8cdb", "#3373cc"], e: [0, 3, 8, 16, 40] },
    water: { near: "#22a7b6", mid: "#167fb2", far: "#1a5596", crest: "#7ddfe8", trough: "#0e4a80", glint: "#ffffff", shade: [0.5, 0.56, 0.72] },
    cloud: { lit: "#fbf8f1", mid: "#e1e5f3", shade: "#c3cbe9" },
    bounce: [0, 0, 0],
    sat: 1.08,
  },
  golden: {
    // sunset, not dusk: #ffd08a horizon, peach/orange through ~10 deg, warm rose at 20, muted warm mauve only near the top
    // (the golden grade adds ~+11/255 blue to shadows/mids, so these lean warm)
    sky: { c: ["#ffc47c", "#f7ae78", "#e8967c", "#c4848e", "#8a6f8a"], e: [0, 4, 10, 20, 40] },
    water: { near: "#1e3a6e", mid: "#355f96", far: "#d4a48e", crest: "#d9a088", trough: "#16294f", glint: "#ffe2b0", shade: [0.42, 0.46, 0.72] },
    cloud: { lit: "#ffd2a8", mid: "#f2a08f", shade: "#a98fc4" },
    bounce: [0.05, 0.025, 0.005],
    sat: 1.1,
  },
  morning: {
    // dawn: warm gold at the horizon, pale blue by ~15 deg; the grade is the day preset, so these stay slightly cool
    sky: { c: ["#ffd9a8", "#ffcf9c", "#f6c8a4", "#bcd0e6", "#8fb4d8"], e: [0, 3, 8, 17, 40] },
    water: { near: "#4a6a72", mid: "#6f8a92", far: "#d9b294", crest: "#ffe3bc", trough: "#2c4a55", glint: "#fff1d2", shade: [0.5, 0.56, 0.72] },
    cloud: { lit: "#fff1dc", mid: "#f2d9c4", shade: "#c1c2d8" },
    bounce: [0.05, 0.045, 0.03],
    sat: 1.06,
  },
};
