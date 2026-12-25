import type { House } from "../../shared/api.ts";
import type { Person } from "../../shared/people.ts";
import { t } from "./language.ts";

/** Where somebody is, as the house can show it. */
export interface Whereabouts {
  person: Person;
  /** null: away, unknown, or in no room we know. */
  space: string | null;
  /** False when it is only the Wi-Fi access point the phone uses: it can be in the next room. */
  isSure: boolean;
  text: string;
}

export function whereIs(person: Person, house: House): Whereabouts {
  const { near, home } = person,
    at = (space: string | null, isSure: boolean, text: string): Whereabouts => ({ person, space, isSure, text });
  if (near?.kind === "room") {
    const room = house.spaces.find((s) => s.id === near.space);
    if (room) return at(room.id, true, room.name);
  }
  if (near?.kind === "wifi") {
    // its own name, if it has one in the sheet
    const thing = [...house.sheets, ...house.devices].find((d) => d.id === near.element),
      room = house.spaces.find((s) => s.id === thing?.space);
    if (thing) return at(thing.space, false, t("person.near", { name: (room ?? thing).name }));
  }
  return at(null, false, t(home === null ? "person.unknown" : home ? "person.home" : "person.away"));
}

export function initials(name: string) {
  const words = name.trim().split(/\s+/),
    letters = [words[0], words.length > 1 ? words.at(-1) : ""].map((w) => [...(w ?? "")][0] ?? "");
  return letters.join("").toLocaleUpperCase();
}
