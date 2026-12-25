import type { House } from "../../shared/api.ts";
import type { Item, Wall } from "../../shared/edits.ts";
import type { MessageKey } from "../../shared/message.ts";
import { lengthOf } from "../../shared/placement.ts";
import type { Found } from "./finder.ts";
import { iconOf } from "./icons.ts";
import { locale, t } from "./language.ts";
import { numberedName } from "./lights.ts";

const SIDES = [
  "wall.north",
  "wall.northEast",
  "wall.east",
  "wall.southEast",
  "wall.south",
  "wall.southWest",
  "wall.west",
  "wall.northWest",
] as const satisfies MessageKey[];
const metres = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The side of the room where a wall is, as a compass would say. yAxisAzimuth: where the y of the plan points. */
export function sideOf({ x0, y0, x1, y1 }: Wall, yAxisAzimuth: number) {
  // from the inside one looks at it to the left of its direction
  const azimuth = (Math.atan2(y0 - y1, x1 - x0) * 180) / Math.PI + yAxisAzimuth;
  return SIDES[((Math.round(azimuth / 45) % 8) + 8) % 8]!;
}
/** "Parete a nord, 4,05 m"; the ones that would be the same get a number. */
export function wallNames(walls: Wall[], yAxisAzimuth: number): { id: string; name: string }[] {
  const names = walls.map((w) =>
    t("wall.name", { side: t(sideOf(w, yAxisAzimuth)), length: metres.format(lengthOf(w) / 100) }),
  );
  return walls.map(({ id }, i) => {
    const same = names.filter((n) => n === names[i]).length > 1;
    return {
      id,
      name: same ? `${names[i]} (${names.slice(0, i + 1).filter((n) => n === names[i]).length})` : names[i]!,
    };
  });
}

export const itemName = (item: Item, items: Item[]) =>
  numberedName(
    item,
    items.filter((i) => !i.removed || i.id === item.id),
  );

/** The keys that turn a lamp on: the plate, and the place of the key in it. */
export const keysOf = (lamp: string, items: Item[]) =>
  items.flatMap((item) =>
    item.removed ? [] : item.modules.flatMap((m, place) => (m.lights.includes(lamp) ? [{ item, place }] : [])),
  );

/** A link that a browser can open. */
export function safeLink(text: string): string | null {
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
/** A page as people write it: "www.example.com/lamps". */
export const webLink = (text: string) =>
  safeLink(/^[\w-]+(\.[\w-]+)+(:\d{1,5})?([/?]\S*)?$/.test(text) ? `https://${text}` : text);
/** The page of a device at an address of the house's network, with or without a port and a path. */
export const addressLink = (text: string) =>
  safeLink(/^[\w-]+(\.[\w-]+)*(:\d{1,5})?([/?]\S*)?$/.test(text) ? `http://${text}` : text);

/** The house as one sees it outside the editor. The second door stays "Door 2" when the first one is hidden. */
export function withoutHidden(house: House): House {
  const { gone, hidden, plates } = house.arrangement;
  if (!hidden.length) return house;
  const isShown = ({ id }: { id: string }) => !hidden.includes(id),
    shown = <T extends { id: string; space: string | null; name: string }>(all: T[]): T[] =>
      all.filter(isShown).map((one) => ({ ...one, name: numberedName(one, all) }));
  return {
    ...house,
    lights: shown(house.lights),
    devices: shown(house.devices),
    sheets: shown(house.sheets),
    arrangement: { ...house.arrangement, gone: [...gone, ...hidden], hidden: [], plates: plates.filter(isShown) },
  };
}

/** The objects that are not already in a list, to be looked for. */
export function findableItems(
  items: (Pick<Item, "id" | "space" | "name" | "ifcClass" | "ifcType"> & { removed?: boolean })[],
  house: House,
  already: Found[],
): Found[] {
  const known = new Set(already.map((f) => f.target.kind === "element" && f.target.element)),
    spaces = new Map(house.spaces.map((s) => [s.id, s]));
  return items.flatMap((item): Found[] => {
    if (item.removed || known.has(item.id)) return [];
    const space = spaces.get(item.space ?? "");
    return [
      {
        kind: "object",
        name: numberedName(item, items),
        where: space?.name ?? t("panel.outdoors"),
        icon: iconOf(item),
        place: { level: space?.level ?? 0, space: space?.id ?? null },
        target: { kind: "element", element: item.id, module: null },
      },
    ];
  });
}
