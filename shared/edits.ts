import type { Link } from "./devices.ts";
import type { Placement } from "./housePackage.ts";
import type { Pose, Size, WallLine } from "./placement.ts";

export const MODULE_KINDS = ["key", "socket", "blank", "phone", "tv"] as const;
export type ModuleKind = (typeof MODULE_KINDS)[number];
/** One place of a wall plate. Everything but kind is only about keys. */
export interface PlateModule {
  kind: ModuleKind;
  name: string;
  keyKind: "switch" | "button" | null;
  /** What it does besides the lights, such as a doorbell. */
  function: string;
  confirmed: boolean | null;
  lights: string[];
}
export const blankModule = (kind: ModuleKind): PlateModule => ({
  kind,
  name: "",
  keyKind: kind === "key" ? "switch" : null,
  function: "",
  confirmed: kind === "key" ? true : null,
  lights: [],
});
export const LARGEST_PLATE = 7;
/** As the plates of the house: 11.5 cm for three places, and 2.4 for each one more. */
export const plateSize = (places: number): Size => [Math.max(8, 11.5 + (places - 3) * 2.4), 1.6, 8];

export interface SheetField {
  group: string;
  name: string;
  value: string;
}
/** The fields everything has, with their names in IFC. */
export const SHEET = {
  brand: { group: "Pset_ManufacturerTypeInformation", name: "Manufacturer" },
  model: { group: "Pset_ManufacturerTypeInformation", name: "ModelReference" },
  serial: { group: "Pset_ManufacturerOccurrence", name: "SerialNumber" },
  /** YYYY-MM-DD */
  bought: { group: "Pset_ManufacturerOccurrence", name: "AcquisitionDate" },
  link: { group: "Casa", name: "Link" },
  /** In the house's network. */
  address: { group: "Casa", name: "IPAddress" },
  /** Of a router or a repeater: its name for the devices connected to it. */
  accessPoint: { group: "Casa", name: "AccessPoint" },
} as const;
/** Group of the fields the owner invents. */
export const OWN_FIELDS = "Casa_Own";

export const EDIT_KINDS = ["describe", "plate", "move", "add", "remove", "restore", "hide", "show"] as const;
export type EditKind = (typeof EDIT_KINDS)[number];
/** placement null: back where the model has it. */
export type Edit =
  | { kind: "describe"; element: string; name?: string; note?: string; sheet?: SheetField[] }
  | { kind: "plate"; element: string; modules: PlateModule[] }
  | { kind: "move"; element: string; placement: Placement | null }
  | { kind: "add"; space: string; name: string; placement: Placement; modules: PlateModule[] }
  | { kind: "remove" | "restore" | "hide" | "show"; element: string };

/** Everything about an element that the app can change. */
export interface ElementState {
  productType: string;
  name: string;
  note: string;
  sheet: SheetField[];
  /** Only when it was moved in the app. */
  placement: Placement | null;
  modules: PlateModule[];
  /** Only for a change of the plate: the links go away with their sockets, and come back with them. */
  links?: { place: number | null; entity: string; registryId: string | null; role: Link["role"] }[];
  /** Not there when false: the changes made before one could hide things have no such field. */
  hidden?: true;
  removed: boolean;
}

/** An object of the house, as the editor needs it. */
export interface Item {
  id: string;
  space: string | null;
  name: string;
  note: string;
  ifcClass: string;
  ifcType: string;
  movable: boolean;
  added: boolean;
  removed: boolean;
  /** By the owner: only the editor shows it. */
  hidden: boolean;
  size: Size | null;
  placement: Placement | null;
  /** Where the model has it; null when it was added in the app. */
  home: Placement | null;
  supportedBy: string | null;
  isLight: boolean;
  modules: PlateModule[];
  sheet: SheetField[];
}
export interface Wall extends WallLine {
  space: string;
  curved: boolean;
}
export interface Change {
  id: number;
  /** Milliseconds. */
  at: number;
  kind: EditKind;
  element: string;
  state: "done" | "undone" /** something changed the same object again */ | "covered";
}
export interface Workshop {
  revision: number;
  items: Item[];
  walls: Wall[];
  /** Newest first. */
  changes: Change[];
}

/** What is no longer as the 3D model draws it, waiting for its light to be calculated again. */
export interface Arrangement {
  moved: { id: string; from: Pose; to: Pose }[];
  /** Drawn in the model, and not to be shown: removed, or drawn by the page. */
  gone: string[];
  /** Hidden by the owner, with what stands on it: only the editor shows it, and one sees through it. */
  hidden: string[];
  /** Drawn by the page. */
  plates: { id: string; space: string | null; pose: Pose; size: Size; kinds: ModuleKind[] }[];
  /** Taken away or hidden with its shadow still in the model, or back without it. */
  relight: string[];
}
export const waiting = ({ moved, plates, relight }: Arrangement) =>
  new Set([...moved.map((m) => m.id), ...plates.map((p) => p.id), ...relight]);
