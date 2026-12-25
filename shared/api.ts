import type { Arrangement, SheetField } from "./edits.ts";
import type { Message } from "./message.ts";

/** What GET /api/house returns: all the Casa view needs. */
export interface House {
  /** The same as in Live: when they differ, the page shows a house that is no longer here. */
  edition: string;
  /** Grows with every change made in the app: when it differs from Live, the page reads the house again. */
  revision: number;
  modelVersion: string;
  name: string;
  location: { lat: number; lon: number; yAxisAzimuth: number };
  levels: Level[];
  spaces: Space[];
  lights: Light[];
  devices: Linkable[];
  /** The objects where the model has a fire that can be lit. */
  fires: string[];
  arrangement: Arrangement;
  /** The objects that have something written on their sheet. */
  sheets: Described[];
}
export interface Described {
  id: string;
  space: string | null;
  name: string;
  note: string;
  ifcClass: string;
  ifcType: string;
  sheet: SheetField[];
}
/** Something that can be linked to Home Assistant, besides the lamps. */
export interface Linkable {
  id: string;
  space: string | null;
  name: string;
  ifcClass: string;
  ifcType: string;
  /** Places of the sockets in the plate: with two or more, each is linked on its own. */
  sockets: number[];
}
export interface Level {
  id: number;
  name: string;
  z: number;
}
export interface Space {
  id: string;
  level: number;
  storey: string;
  name: string;
  z: number;
  height: number /** m² */;
  area: number;
  outline: [number, number][];
}
/** space is null outdoors. */
export interface Light {
  id: string;
  space: string | null;
  name: string;
  lumen: number;
  kelvin: number | null;
  color: string | null;
  tunable: boolean;
}

/** whole: the file replaced everything; otherwise only the 3D model is new. */
export interface Imported {
  whole: boolean;
  added: number;
  /** Names of what is no longer in the house. */
  removed: string[];
  /** Names of what was put in the app on a wall that this model has somewhere else. */
  shifted: string[];
  /** Objects that a model had removed and this one has again. */
  restored: number;
  /** Objects that were waiting for their light to be calculated again, and now have it. */
  settled: number;
}

export type ApiResponse<T> = { success: true; data: T } | { success: false; error: Message };
