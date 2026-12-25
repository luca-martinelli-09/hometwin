import type { DeviceState, Live } from "../../shared/devices.ts";
import { targetKey } from "../../shared/devices.ts";
import type { Shortcut, ShortcutShape, ShortcutTarget } from "../../shared/shortcuts.ts";
import { shortcutKey } from "../../shared/shortcuts.ts";
import type { IconName } from "../ui/Icon.tsx";
import type { Found } from "./finder.ts";
import { foundScene } from "./finder.ts";
import type { Lamp } from "./lamps.ts";

const SHAPES: Record<Found["kind"], ShortcutShape> = {
  space: "arch",
  lamp: "circle",
  device: "4-sided-cookie",
  object: "square", // only looked for: it does nothing by itself
  scene: "9-sided-cookie",
};
/** A quick access as it is now. */
export interface ReadyShortcut {
  shortcut: Shortcut;
  name: string;
  icon: IconName;
  shape: ShortcutShape;
  on: boolean;
  available: boolean;
  /** It turns on and off, instead of opening or starting something. */
  toggles: boolean;
}
export function readyShortcuts(
  shortcuts: Shortcut[],
  known: Map<string, Found>,
  lamps: Map<string, Lamp>,
  devices: Live["devices"],
): ReadyShortcut[] {
  return shortcuts.map((shortcut) => {
    const found = shortcut.scene ? foundScene(shortcut.scene) : known.get(shortcutKey(shortcut)),
      look = { shortcut, ...lookOf(shortcut, found) };
    if (shortcut.kind === "scene")
      return { ...look, on: false, available: shortcut.scene?.available ?? false, toggles: false };
    if (shortcut.kind === "space")
      return {
        ...look,
        on: [...lamps.values()].some((l) => l.on && l.light.space === shortcut.space),
        available: found !== undefined,
        toggles: false,
      };
    const lamp = lamps.get(shortcut.element),
      device = devices[targetKey(shortcut)];
    if (lamp) return { ...look, on: lamp.on, available: lamp.available, toggles: true };
    return {
      ...look,
      on: device?.control?.on === true,
      available: device !== undefined,
      toggles: hasPower(device?.control),
    };
  });
}
export const hasPower = (control: DeviceState | null | undefined) =>
  control?.controls.some((c) => c.kind === "power") ?? false;

/** The look of a quick access: what was chosen for it, and for the rest what its kind has. */
export function lookOf(
  shortcut: Shortcut,
  found: Found | undefined,
): { name: string; icon: IconName; shape: ShortcutShape } {
  const kind = found?.kind ?? (shortcut.kind === "element" ? "device" : shortcut.kind);
  return {
    name: shortcut.name ?? found?.name ?? "",
    icon: shortcut.icon ?? found?.icon ?? "device",
    shape: shortcut.shape ?? SHAPES[kind],
  };
}
export const newShortcut = ({ target }: Found): Shortcut => ({ name: null, icon: null, shape: null, ...target });
/** Without what the server added: this is what it wants back. */
export const withoutScene = ({ scene: _, ...shortcut }: Shortcut): Omit<Shortcut, "scene"> & ShortcutTarget => shortcut;
export function moved<T>(list: T[], from: number, by: -1 | 1): T[] {
  const to = from + by;
  if (to < 0 || to >= list.length) return list;
  return list.with(from, list[to]!).with(to, list[from]!);
}
