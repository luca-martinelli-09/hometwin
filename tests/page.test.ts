import { describe, expect, test } from "vitest";
import type { House } from "../shared/api.ts";
import type { Device, Live, Measure } from "../shared/devices.ts";
import { CLEAR } from "../shared/weather.ts";
import { partsOf } from "../web/lib/devices.ts";
import { findable, search } from "../web/lib/finder.ts";
import { indoorAt, indoorOf, indoorText } from "../web/lib/indoor.ts";
import { withoutHidden } from "../web/lib/items.ts";
import { say } from "../web/lib/language.ts";
import { initials, whereIs } from "../web/lib/people.ts";
import { isLive, LIVE, momentsOf, sceneryTime, sceneryWeather, seasonDay, wallClock } from "../web/lib/scenery.ts";
import { lookOf, moved } from "../web/lib/shortcuts.ts";
import { sunPosition } from "../web/lib/sky.ts";

const space = (id: string, name: string, level: number) => ({
  id,
  name,
  level,
  storey: "",
  z: 0,
  height: 270,
  area: 10,
  outline: [] as [number, number][],
});
const lamp = (id: string, s: string | null, name: string) => ({
  id,
  space: s,
  name,
  lumen: 800,
  kelvin: 3000,
  color: null,
  tunable: false,
});
const device = (id: string, s: string | null, name: string, ifcClass = "IfcOutlet", sockets: number[] = []) => ({
  id,
  space: s,
  name,
  ifcClass,
  ifcType: "",
  sockets,
});
const HOUSE: House = {
  edition: "a",
  revision: 0,
  arrangement: { moved: [], gone: [], hidden: [], plates: [], relight: [] },
  sheets: [],
  fires: [],
  modelVersion: "1",
  name: "Casa",
  location: { lat: 41.9, lon: 12.5, yAxisAzimuth: 0 },
  levels: [
    { id: 0, name: "Tutta la casa", z: 0 },
    { id: 1, name: "Cantina", z: 0 },
    { id: 3, name: "Appartamento", z: 300 },
  ],
  spaces: [space("living", "Soggiorno", 3), space("kitchen", "Cucina", 3), space("cellar", "Cantina", 1)],
  lights: [lamp("living/lamp", "living", "Piantana"), lamp("garden/lamp", null, "Faretto")],
  devices: [
    device("living/thermostat", "living", "Termostato", "IfcUnitaryControlElement"),
    device("living/plate", "living", "Presa del caffè", "IfcOutlet", [0, 1]),
    device("kitchen/fridge", "kitchen", "Frigorifero", "IfcElectricAppliance"),
  ],
};

test("what is hidden is nowhere outside the editor", () => {
  const plate = (id: string) => ({
    id,
    space: "living",
    pose: { x: 0, y: 0, z: 30, rotation: 0 },
    size: [8, 2, 8] as [number, number, number],
    kinds: ["socket" as const],
  });
  const seen = withoutHidden({
    ...HOUSE,
    arrangement: {
      moved: [],
      gone: ["living/old"],
      hidden: ["living/lamp", "living/plate"],
      plates: [plate("living/plate"), plate("living/new")],
      relight: [],
    },
  });
  expect(seen.lights.map((l) => l.id)).toEqual(["garden/lamp"]);
  expect(seen.devices.map((d) => d.id)).toEqual(["living/thermostat", "kitchen/fridge"]);
  expect(seen.arrangement).toMatchObject({
    gone: ["living/old", "living/lamp", "living/plate"],
    hidden: [],
    plates: [{ id: "living/new" }],
  });
});

test("hiding one of two doors does not give its name to the other", () => {
  const door = (n: number) => device(`living/door-${n}`, "living", "Basculante", "IfcDoor"),
    house = { ...HOUSE, devices: [door(1), door(2)] },
    seen = withoutHidden({
      ...house,
      arrangement: { moved: [], gone: [], hidden: ["living/door-1"], plates: [], relight: [] },
    }),
    names = (h: House) => h.devices.flatMap((d) => partsOf(d, h.devices)).map((p) => p.name);
  expect(names(house)).toEqual(["Basculante 1", "Basculante 2"]);
  expect(names(seen)).toEqual(["Basculante 2"]);
});

describe("another time and weather", () => {
  const NOW = new Date("2026-07-10T08:30:00Z");
  test("the clock of the house, summer time included", () => {
    expect(wallClock(NOW)).toEqual({ year: 2026, day: 190, minutes: 630 });
    const at = (day: number | null, minutes: number | null) =>
      sceneryTime(NOW, { ...LIVE, day, minutes })
        .toISOString()
        .slice(0, 16);
    expect(at(null, null)).toBe("2026-07-10T08:30");
    expect(at(null, 1380)).toBe("2026-07-10T21:00");
    expect(at(seasonDay("winter", 2026), null)).toBe("2026-01-15T09:30");
    expect(at(0, 0)).toBe("2025-12-31T23:00");
    expect(at(87, 60)).toBe("2026-03-29T00:00"); // the night the clock changes
    expect(at(87, 240)).toBe("2026-03-29T02:00");
  });
  test("dawn and dusk move with the seasons", () => {
    const winter = momentsOf(2026, seasonDay("winter", 2026), HOUSE.location),
      summer = momentsOf(2026, seasonDay("summer", 2026), HOUSE.location);
    expect(winter.dawn).toBeGreaterThan(7 * 60);
    expect(summer.dawn).toBeLessThan(6 * 60);
    expect(summer.dusk - winter.dusk).toBeGreaterThan(3 * 60);
  });
  test("dawn and dusk are right also on the days the clocks change", () => {
    for (const [month, date] of [
      [2, 29],
      [9, 25],
    ] as const) {
      const day = (Date.UTC(2026, month, date) - Date.UTC(2026, 0, 1)) / 864e5,
        { dawn, dusk } = momentsOf(2026, day, HOUSE.location);
      for (const minutes of [dawn, dusk]) {
        const sun = sunPosition(sceneryTime(NOW, { ...LIVE, day, minutes }), HOUSE.location);
        expect(Math.abs(sun.height), `${date}, ${minutes}`).toBeLessThan(1.5); // degrees; the moments are 5 minutes apart
      }
    }
  });
  test("a ready-made weather, and the real one without what belongs only to now", () => {
    const real = { ...CLEAR, clouds: 0.5, temperature: 21, radiation: 700, direct: 500 };
    expect(sceneryWeather(real, LIVE)).toBe(real);
    expect(sceneryWeather(real, { ...LIVE, weather: "snow" })).toMatchObject({ name: "snow", snowOnGround: 1 });
    expect(sceneryWeather(real, { ...LIVE, minutes: 0 })).toEqual({
      ...real,
      temperature: null,
      radiation: null,
      direct: null,
    });
    expect([isLive(LIVE), isLive({ ...LIVE, day: 0 })]).toEqual([true, false]);
  });
});

describe("temperatures", () => {
  const degrees = (value: number): Measure => ({ kind: "temperature", value, unit: "°C" }),
    reading = (...measures: Measure[]) => ({
      id: 1,
      name: "s",
      kind: null,
      text: { key: "device.on" } as const,
      measures,
      chart: true,
    }),
    thermostat: Device = {
      control: {
        available: true,
        on: true,
        text: { key: "device.on" },
        controls: [],
        confirm: [],
        camera: false,
        measures: [degrees(20.44)],
      },
      readings: [],
    };
  const devices: Live["devices"] = {
    "living/plate#1": {
      control: null,
      readings: [reading(degrees(25)), reading({ kind: "humidity", value: 48.6, unit: "%" })],
    },
    "living/thermostat": thermostat,
    "garden/lamp": { control: null, readings: [reading(degrees(3))] },
    "kitchen/fridge": { control: null, readings: [reading(degrees(4))] }, // the cold inside is not the kitchen's
    "attic/gone": thermostat,
  };
  test("one for each room, the thermostat before the sensors", () => {
    const all = indoorOf(HOUSE, devices);
    expect(all.map((i) => say(indoorText(i)))).toEqual(["Soggiorno 20,4 °C, 49%", "All'aperto 3 °C"]);
    expect(all[0]!.element).toBe("living/thermostat");
  });
  test("those of the place, or all of them where nothing measures", () => {
    const all = indoorOf(HOUSE, devices),
      at = (level: number, s: string | null) => indoorAt(all, HOUSE, { level, space: s }).map((i) => i.space);
    expect(at(3, "living")).toEqual(["living"]);
    expect(at(3, null)).toEqual(["living"]);
    expect(at(3, "kitchen")).toEqual(["living", null]);
    expect(at(0, null)).toEqual(["living", null]);
    expect(indoorOf(HOUSE, {})).toEqual([]);
  });
});

test("search: every word, in the name or in the place, without accents", () => {
  const all = findable(
      HOUSE,
      HOUSE.devices.flatMap((d) => partsOf(d, HOUSE.devices)),
    ),
    names = (text: string) => search(all, text).map((f) => f.name);
  expect(names("caffe")).toEqual(["Presa del caffè, 1ª presa", "Presa del caffè, 2ª presa"]);
  expect(names("soggiorno termo")).toEqual(["Termostato"]);
  expect(names("CUCINA")).toEqual(["Cucina", "Frigorifero"]);
  expect(names("aperto")).toEqual(["Faretto"]);
  expect(names("garage")).toEqual([]);
  // the beginning of a word first, then also inside
  expect(names("ermo")).toEqual(["Termostato"]);
  const gate = { ...all[0]!, name: "Cancelletto" },
    bed = { ...all[0]!, name: "Letto singolo" };
  expect(search([gate, bed], "letto")).toEqual([bed]);
  expect(search([gate], "letto")).toEqual([gate]);
  expect(names(" ")).toHaveLength(all.length);
  expect(search(all, "faretto")[0]!.place).toEqual({ level: 0, space: null });
});

test("quick accesses: the look chosen wins, the rest comes from what they are", () => {
  const [room] = findable(HOUSE, []),
    base = { kind: "space", space: "living", name: null, icon: null, shape: null } as const;
  expect(lookOf(base, room)).toEqual({ name: "Soggiorno", icon: "door", shape: "arch" });
  expect(lookOf({ ...base, name: "Salotto", icon: "sofa", shape: "heart" }, room)).toEqual({
    name: "Salotto",
    icon: "sofa",
    shape: "heart",
  });
  expect(moved([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
  expect(moved([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
});

test("where somebody is: a room, near an access point, or only at home", () => {
  const person = { id: "person.anna", name: "Anna", me: false, hidden: false, home: true, near: null, devices: null },
    where = (change: object, house = HOUSE) => {
      const { space, isSure, text } = whereIs({ ...person, ...change }, house);
      return [space, isSure, text];
    };
  expect(where({ near: { kind: "room", space: "kitchen" } })).toEqual(["kitchen", true, "Cucina"]);
  expect(where({ near: { kind: "wifi", element: "living/plate" } })).toEqual(["living", false, "Vicino a: Soggiorno"]);
  const router = {
    ...{ id: "garden/router", name: "Ripetitore del giardino", space: null },
    ...{ ifcClass: "IfcCommunicationsAppliance", ifcType: "REPEATER", note: "", sheet: [] },
  };
  expect(where({ near: { kind: "wifi", element: "garden/router" } }, { ...HOUSE, sheets: [router] })).toEqual([
    null,
    false,
    "Vicino a: Ripetitore del giardino",
  ]);
  // the house was changed in the meantime
  for (const near of [
    { kind: "room", space: "gone" },
    { kind: "wifi", element: "gone" },
  ])
    expect(where({ near })).toEqual([null, false, "In casa"]);
  expect(where({ home: false })).toEqual([null, false, "Fuori casa"]);
  expect(where({ home: null })).toEqual([null, false, "Posizione non nota"]);
  expect(["Anna", "anna maria rossi", " 👩 Bo ", ""].map(initials)).toEqual(["A", "AR", "👩B", ""]);
});
