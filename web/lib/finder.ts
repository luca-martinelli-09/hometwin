import type { House } from "../../shared/api.ts";
import type { Scene, ShortcutTarget } from "../../shared/shortcuts.ts";
import type { IconName } from "../ui/Icon.tsx";
import type { Part } from "./devices.ts";
import { t } from "./language.ts";
import type { Place } from "./lights.ts";
import { numberedName } from "./lights.ts";

/** Something of the house that can be looked for. */
export interface Found {
  kind: "space" | "lamp" | "device" | "object" | "scene";
  name: string;
  /** Room, or level for a room. */
  where: string;
  icon: IconName;
  /** null for a scene, which is nowhere. */
  place: Place | null;
  target: ShortcutTarget;
}

export function findable(house: House, parts: Part[]): Found[] {
  const spaces = new Map(house.spaces.map((s) => [s.id, s])),
    levels = new Map(house.levels.map((l) => [l.id, l.name])),
    homes = new Map([...house.lights, ...house.devices].map((d) => [d.id, d.space]));
  const at = (element: string) => {
    const space = spaces.get(homes.get(element) ?? "");
    return {
      where: space?.name ?? t("panel.outdoors"),
      place: { level: space?.level ?? 0, space: space?.id ?? null },
    };
  };
  return [
    ...house.spaces.map(
      (s): Found => ({
        kind: "space",
        name: s.name,
        where: levels.get(s.level) ?? "",
        icon: "door",
        place: { level: s.level, space: s.id },
        target: { kind: "space", space: s.id },
      }),
    ),
    ...house.lights.map(
      (l): Found => ({
        kind: "lamp",
        name: numberedName(l, house.lights),
        icon: "lamp",
        ...at(l.id),
        target: { kind: "element", element: l.id, module: null },
      }),
    ),
    ...parts.map(
      ({ target, name, icon }): Found => ({
        kind: "device",
        name,
        icon,
        ...at(target.element),
        target: { kind: "element", ...target },
      }),
    ),
  ];
}
export const foundScene = ({ entity, name, place }: Scene): Found => ({
  kind: "scene",
  name,
  where: place,
  icon: "star",
  place: null,
  target: { kind: "scene", entity },
});

/** Without accents and capitals. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** What has all the words, in its name or in its place; what has them in the name comes first. A word inside another counts only when nothing begins with it: "letto" is not "cancelletto". */
export function search(all: Found[], text: string): Found[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (!words.length) return all;
  const begins = (where: string) => {
      const parts = plain(where).split(/[^\p{L}\p{N}]+/u);
      return words.every((w) => parts.some((p) => p.startsWith(w)));
    },
    contains = (where: string) => words.every((w) => plain(where).includes(w));
  for (const has of [begins, contains]) {
    const found = all.filter((f) => has(`${f.name} ${f.where}`));
    if (found.length) return [...found.filter((f) => has(f.name)), ...found.filter((f) => !has(f.name))];
  }
  return [];
}
