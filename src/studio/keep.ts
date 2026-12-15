// Unsaved drafts survive a tab switch. The menus unmount when another menu is open (each preview owns a 3D world,
// so keeping all three alive would cost two extra shadow maps for nothing); these plain holders keep the form state.
import type { CharacterSpec, LocationSpec, ScriptSpec } from "../../templates/studio/spec";
import type { FilmJob } from "./api";

export type Store = {
  karakter: CharacterSpec | null;
  lokasi: LocationSpec | null;
  actorId: string;
  naskah: ScriptSpec | null;
  job: FilmJob | null;
};

export const keep: Store = { karakter: null, lokasi: null, actorId: "", naskah: null, job: null };
