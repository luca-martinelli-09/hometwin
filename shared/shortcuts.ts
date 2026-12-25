import { targetKey } from "./devices.ts";

/** What a quick access can look like: icons drawn in web/ui/shapes.ts, in the order they are offered; shapes of Material 3. */
export const ICON_GROUPS = {
  lights: [
    "lamp",
    "bulb",
    "floorLamp",
    "deskLamp",
    "ledStrip",
    "lantern",
    "candle",
    "sun",
    "moon",
    "sunrise",
    "sunset",
  ],
  rooms: [
    "home",
    "sofa",
    "bed",
    "food",
    "pot",
    "desk",
    "chair",
    "table",
    "shelf",
    "cabinet",
    "bath",
    "shower",
    "sink",
    "toilet",
    "stairs",
    "door",
    "window",
    "shutter",
    "curtains",
    "gate",
    "garage",
    "car",
    "bike",
    "tree",
    "flower",
    "leaf",
    "bbq",
  ],
  devices: [
    "plug",
    "strip",
    "switch",
    "power",
    "bolt",
    "meter",
    "battery",
    "ups",
    "heat",
    "radiator",
    "boiler",
    "fan",
    "air",
    "drop",
    "oven",
    "microwave",
    "fridge",
    "washer",
    "vacuum",
    "screen",
    "speaker",
    "headphones",
    "laptop",
    "printer",
    "router",
    "wifi",
    "phone",
    "camera",
    "device",
  ],
  moments: [
    "film",
    "music",
    "book",
    "game",
    "party",
    "glass",
    "coffee",
    "gift",
    "work",
    "gym",
    "alarm",
    "clock",
    "bell",
    "people",
    "paw",
    "heart",
    "star",
    "flame",
    "snow",
    "rain",
    "away",
    "shield",
    "locked",
    "key",
    "eye",
  ],
} as const;
export type ShortcutIcon = (typeof ICON_GROUPS)[keyof typeof ICON_GROUPS][number];
export const SHORTCUT_ICONS: readonly ShortcutIcon[] = Object.values(ICON_GROUPS).flat();
export const SHORTCUT_SHAPES = [
  "circle",
  "square",
  "slanted",
  "pill",
  "arch",
  "gem",
  "pentagon",
  "diamond",
  "sunny",
  "4-sided-cookie",
  "6-sided-cookie",
  "9-sided-cookie",
  "12-sided-cookie",
  "4-leaf-clover",
  "8-leaf-clover",
  "flower",
  "puffy",
  "soft-burst",
  "heart",
  "ghost-ish",
] as const;
export type ShortcutShape = (typeof SHORTCUT_SHAPES)[number];

/** null: the look and the name it would have anyway. */
export interface ShortcutLook {
  name: string | null;
  icon: ShortcutIcon | null;
  shape: ShortcutShape | null;
}
export type ShortcutTarget =
  | { kind: "space"; space: string }
  /** plugged: one of the devices of a power strip. */
  | { kind: "element"; element: string; module: number | null; plugged?: string }
  /** A scene of Home Assistant. */
  | { kind: "scene"; entity: string };
/** One of the quick accesses, in the order chosen. The server adds what it knows about a scene. */
export type Shortcut = ShortcutLook & ShortcutTarget & { scene?: Scene };
export interface Scene {
  entity: string;
  name: string;
  /** Area in Home Assistant. */
  place: string;
  available: boolean;
  /** It moves something that asks before moving. */
  asks: boolean;
}
export const shortcutKey = (s: ShortcutTarget) =>
  s.kind === "space" ? `space:${s.space}` : s.kind === "scene" ? s.entity : `element:${targetKey(s)}`;
