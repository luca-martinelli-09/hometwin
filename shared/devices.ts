import type { Message } from "./message.ts";
import type { Shortcut } from "./shortcuts.ts";
import type { Weather } from "./weather.ts";

/** What a device can do right now, decided by the server from what its Home Assistant entity declares. */
export type Control =
  | { kind: "power"; value: boolean | null }
  /** 1-100 */
  | { kind: "brightness"; value: number | null }
  | { kind: "kelvin"; value: number | null; min: number; max: number }
  /** #rrggbb */
  | { kind: "color"; value: string | null }
  | { kind: "open" | "close" | "stop" | "lock" | "unlock" }
  | { kind: "play" | "pause" | "previous" | "next" }
  /** 0-100 */
  | { kind: "volume"; value: number | null }
  | { kind: "mute"; value: boolean }
  /** 0 closed, 100 open */
  | { kind: "position"; value: number | null }
  | { kind: "target"; value: number; min: number; max: number; step: number; unit: string }
  | { kind: "mode"; value: string; options: string[] }
  | { kind: "source"; value: string | null; options: string[] };
export type ControlKind = Control["kind"];

export interface DeviceState {
  available: boolean;
  /** null when the entity has no on and off, or does not know. */
  on: boolean | null;
  text: Message;
  controls: Control[];
  /** Actions that need a confirmation: the page asks first and the server insists. */
  confirm: ControlKind[];
  camera: boolean;
  measures: Measure[];
}
/** What the air is like where the device is. */
export interface Measure {
  kind: "temperature" | "humidity";
  value: number;
  unit: string;
}
export interface Reading {
  /** The one of its link. */
  id: number;
  name: string;
  /** What it measures: device class in Home Assistant. */
  kind: string | null;
  text: Message;
  measures: Measure[];
  /** A number, so it has a history. */
  chart: boolean;
}
/** What is linked to an element, to one socket of a plate, or to the power strip in that socket. */
export interface Device {
  /** Only where several devices share the socket: what tells them apart. kind: domain and device class. */
  own?: { name: string; kind: string };
  control: DeviceState | null;
  readings: Reading[];
}
/** off: not configured. refused: the token is not accepted, and the server has stopped trying. */
export type Connection = "off" | "connecting" | "online" | "refused";
/** Keys come from targetKey. */
export interface Live {
  /** Another one after every import, and when the server starts. */
  edition: string;
  revision: number;
  connection: Connection;
  devices: Record<string, Device>;
  shortcuts: Shortcut[];
  /** null when Home Assistant does not know it. */
  weather: Weather | null;
}

/** An element, or the socket at a position of its plate. */
export interface Target {
  element: string;
  module: number | null;
  /** Entity of a device of the power strip in that socket; without it, the first one linked there. */
  plugged?: string;
}
export const targetKey = ({ element, module, plugged }: Target) =>
  `${element}${module === null ? "" : `#${module}`}${plugged ? `@${plugged}` : ""}`;
/** The element a key of targetKey is about. */
export const elementOf = (key: string) => key.replace(/[#@].*$/, "");

export type Action =
  | { kind: "power" | "mute"; value: boolean }
  | { kind: "brightness" | "kelvin" | "position" | "target" | "volume"; value: number }
  | { kind: "color" | "mode" | "source"; value: string }
  | { kind: "open" | "close" | "stop" | "lock" | "unlock" | "play" | "pause" | "previous" | "next" };
export type Command = Action & { targets: Target[]; confirmed?: boolean };

/** When a device asks before it obeys: before it turns on, or opens; before it turns off, or closes; both. */
export const ASKING = ["never", "on", "off", "always"] as const;
export type Asking = (typeof ASKING)[number];
/** A relay on these moves something that lets people in: a door, a gate, the glass of an entrance, an intercom. */
export const opensHouse = ({ ifcClass, ifcType }: { ifcClass: string; ifcType: string }) =>
  ["IfcDoor", "IfcWindow"].includes(ifcClass) || `${ifcClass} ${ifcType}` === "IfcCommunicationsAppliance NOTDEFINED";

/** plugged: beside the control, in the same socket. */
export type LinkRole = "control" | "reading" | "plugged";
export interface Link extends Omit<Target, "plugged"> {
  id: number;
  entity: string;
  role: LinkRole;
  /** Name in Home Assistant; null when the entity is no longer there. */
  name: string | null;
  place: string;
  /** null when it is not something that turns on, or opens. */
  ask: Asking | null;
}
export interface Links {
  links: Link[];
  areas: { id: string; name: string }[];
  floors: { id: string; name: string }[];
  /** Home Assistant area of each room and floor of each level: chosen, or the one with the same name. */
  spaceAreas: Record<string, string | null>;
  levelFloors: Record<string, string | null>;
}
export interface EntityMatch {
  entity: string;
  name: string;
  /** Area and device. */
  place: string;
  text: Message;
  /** Fits this kind of element. */
  suited: boolean;
  /** Names of the elements already linked to it. */
  linkedTo: string[];
}

export const PERIODS = ["day", "week", "month"] as const;
export type Period = (typeof PERIODS)[number];
/** What a sensor said in a period. */
export interface History {
  /** steps: every value as it was said. line: the mean of each hour or day. bars: how much was added in each. */
  shape: "steps" | "line" | "bars";
  unit: string;
  /** Milliseconds. */
  from: number;
  to: number;
  /** value is null from when it said nothing. min and max only for a line. */
  points: { at: number; value: number | null; min?: number; max?: number }[];
}
