// The library's starting contents. Written to public/library on first run (the dev API does it) so the studio opens with
// a small, consistent company: Pak Budi and Bu Susi (adults), Joko (child), the two places, and one example script.
import type { CharacterSpec, LocationSpec, ScriptSpec } from "./spec";
import { ROLE_PRESETS, defaultFlags } from "./spec";
import type { Outfit } from "./toon";

const at = "2026-01-01T08:00:00.000Z";

const make = (id: string, name: string, role: keyof typeof ROLE_PRESETS, seed: number, patch: Partial<CharacterSpec> = {}): CharacterSpec => {
  const p = ROLE_PRESETS[role];
  return {
    id, name, role: p.role, prompt: "", seed,
    // the preset's build belongs in the outfit (the app writes it there on save); without it a child is drawn adult-bodied
    outfit: { skin: "#ebbb92", build: p.build, ...p.outfit } as Outfit,
    scale: p.scale,
    createdAt: at,
    ...patch,
  };
};

export const SEED_CHARACTERS: CharacterSpec[] = [
  make("pak-budi", "Pak Budi", "bapak", 3, { prompt: "Bapak paruh baya berkemeja hijau army, peci hitam, dan batik emas" }),
  make("bu-susi", "Bu Susi", "ibu", 5, { prompt: "Ibu memakai kebaya merah marun dan rambut digelung" }),
  make("joko", "Joko", "anak", 2, { prompt: "Anak laki-laki memakai kaos kuning, celana biru, dan rambut hitam" }),
];

export const SEED_LOCATIONS: LocationSpec[] = [
  {
    id: "sawah-senja", name: "Sawah Senja", kind: "sawah", waktu: "senja", seed: 4,
    prompt: "Sawah terasering saat senja, ada warung kopi, rumah panggung, dan gunung di kejauhan",
    props: defaultFlags("sawah"), createdAt: at,
  },
  {
    id: "pasar-pagi", name: "Pasar Pagi", kind: "pasar", waktu: "pagi", seed: 7,
    prompt: "Pasar pagi dengan los tenda terpal, keranjang sayur, karung beras, dan lampu sepanjang gang",
    props: defaultFlags("pasar"), createdAt: at,
  },
];

export const SEED_SCRIPTS: ScriptSpec[] = [
  {
    id: "contoh-sawah", title: "Pulang ke Sawah", locationId: "sawah-senja", seconds: 15,
    prompt: "Pak Budi melambai, Joko berlari ke arahnya di sawah saat senja",
    cast: [
      { characterId: "pak-budi", action: "melambai", at: [-1.0, 1.0], facing: 1 },
      { characterId: "joko", action: "berlari", at: [2.2, 1.4], facing: -1 },
    ],
    createdAt: at,
  },
  {
    id: "contoh-pasar", title: "Pagi di Pasar", locationId: "pasar-pagi", seconds: 12,
    prompt: "Bu Susi menunjuk dagangan, Joko tertawa di pasar pagi",
    cast: [
      { characterId: "bu-susi", action: "menunjuk", at: [-0.9, 1.1], facing: 1 },
      { characterId: "joko", action: "tertawa", at: [1.2, 0.9], facing: -1 },
    ],
    createdAt: at,
  },
];

/** the props a composition/preview needs for a script document */
export const filmProps = (scriptId: string) => {
  const script = SEED_SCRIPTS.find((s) => s.id === scriptId) ?? SEED_SCRIPTS[0];
  const location = SEED_LOCATIONS.find((l) => l.id === script.locationId) ?? SEED_LOCATIONS[0];
  const characters = SEED_CHARACTERS.filter((c) => script.cast.some((e) => e.characterId === c.id));
  return { script, location, characters };
};
