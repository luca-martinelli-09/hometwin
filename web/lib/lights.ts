import type { House, Light } from "../../shared/api.ts";
import type { Action } from "../../shared/devices.ts";
import type { MessageKey } from "../../shared/message.ts";
import { t } from "./language.ts";

/** level 0-1; kelvin and color only when changed from the lamp's own. */
export interface LightSetting {
  level: number;
  kelvin?: number;
  color?: string;
}
export interface LightState {
  on: readonly string[];
  settings: Readonly<Record<string, LightSetting>>;
}
/** space null: the whole level. Level 0 is the house from outside. */
export interface Place {
  level: number;
  space: string | null;
}

export const KELVIN = [2200, 6500] as const;
export const LED_COLORS: Record<string, MessageKey> = {
  "#ff8a3c": "color.orange",
  "#ff5a5a": "color.red",
  "#ff4fb0": "color.pink",
  "#7a4dff": "color.purple",
  "#35b6ff": "color.blue",
  "#3ee08a": "color.green",
};

const STORAGE_KEY = "casa-lights";
const EMPTY: LightState = { on: [], settings: {} };

/** What the browser remembers. Damaged data and what is no longer in the house are dropped. */
export function parseLightState(text: string | null, lights: { id: string }[]): LightState {
  let raw: { on?: unknown; settings?: unknown } | null;
  try {
    raw = JSON.parse(text ?? "null");
  } catch {
    return EMPTY;
  }
  if (!raw || typeof raw !== "object") return EMPTY;
  const known = new Set(lights.map((l) => l.id)),
    between = (v: unknown, a: number, b: number): v is number => typeof v === "number" && v >= a && v <= b;
  const settings = Object.entries((raw.settings ?? {}) as Record<string, Partial<LightSetting> | null>).flatMap(
    ([id, s]) =>
      known.has(id) && s && between(s.level, 0.01, 1)
        ? [
            [
              id,
              {
                level: s.level,
                ...(between(s.kelvin, ...KELVIN) && { kelvin: s.kelvin }),
                ...(s.color && s.color in LED_COLORS && { color: s.color }),
              },
            ],
          ]
        : [],
  );
  return {
    on: Array.isArray(raw.on) ? [...new Set(raw.on)].filter((id): id is string => known.has(id as string)) : [],
    settings: Object.fromEntries(settings),
  };
}
export function loadLightState(lights: { id: string }[]): LightState {
  try {
    return parseLightState(localStorage.getItem(STORAGE_KEY), lights);
  } catch {
    return EMPTY;
  }
}
export function saveLightState(state: LightState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* without browser storage the state lasts for this visit */
  }
}

export const turn = (state: LightState, ids: string[], on: boolean): LightState => ({
  ...state,
  on: on ? [...new Set([...state.on, ...ids])] : state.on.filter((id) => !ids.includes(id)),
});
/** Changing a lamp also turns it on. */
export const adjust = (state: LightState, id: string, change: Partial<LightSetting>): LightState =>
  turn({ ...state, settings: { ...state.settings, [id]: { level: 1, ...state.settings[id], ...change } } }, [id], true);

/** What a command does to a lamp that lives only in the drawing. */
export function simulate(state: LightState, id: string, action: Action): LightState {
  if (action.kind === "power") return turn(state, [id], action.value);
  if (action.kind === "brightness") return adjust(state, id, { level: action.value / 100 });
  if (action.kind === "kelvin") return adjust(state, id, { kelvin: action.value });
  if (action.kind === "color") return adjust(state, id, { color: action.value });
  return state;
}

export function lightsAt(house: House, { level, space }: Place): Light[] {
  if (space) return house.lights.filter((l) => l.space === space);
  if (level === 0) return house.lights;
  const spaces = new Set(house.spaces.filter((s) => s.level === level).map((s) => s.id));
  return house.lights.filter((l) => l.space !== null && spaces.has(l.space));
}

/** Two things with the same name in the same room get a number. */
export function numberedName<T extends { space: string | null; name: string }>(one: T, all: T[]) {
  const twins = all.filter((l) => l.space === one.space && l.name === one.name);
  return twins.length > 1 ? `${one.name} ${twins.indexOf(one) + 1}` : one.name;
}

export function countText(ids: string[], on: readonly string[]) {
  const n = ids.filter((id) => on.includes(id)).length;
  if (!ids.length) return t("lights.none");
  if (!n) return t("lights.off", { n: ids.length });
  if (n === ids.length) return t("lights.on", { n });
  return t("lights.some", { n, all: ids.length });
}

/** A white light as it looks indoors, where the eye has already adapted to warm light: [r, g, b] 0-255. */
export function whiteColor(kelvin: number): [number, number, number] {
  const T = [
    [2200, 255, 191, 122],
    [2700, 255, 211, 161],
    [3000, 255, 220, 180],
    [4000, 255, 241, 223],
    [5000, 247, 246, 255],
    [6500, 218, 232, 255],
  ] as const;
  const k = Math.min(KELVIN[1], Math.max(KELVIN[0], kelvin)),
    i = Math.max(
      1,
      T.findIndex((t) => t[0] >= k),
    ),
    a = T[i - 1]!,
    b = T[i]!,
    q = (k - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((j) => Math.round(a[j]! + (b[j]! - a[j]!) * q)) as [number, number, number];
}

/** "#2" is a level, "#kitchen" a room; anything else opens the apartment. */
export function parsePlace(hash: string, house: House): Place {
  const key = hash.replace(/^#/, ""),
    space = house.spaces.find((s) => s.id === key);
  if (space) return { level: space.level, space: space.id };
  return { level: /^[0-3]$/.test(key) ? Number(key) : 3, space: null };
}
export const placeHash = ({ level, space }: Place) => `#${space ?? level}`;
