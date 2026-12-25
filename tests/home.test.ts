import { describe, expect, test } from "vitest";
import type { House, Light } from "../shared/api.ts";
import { CLEAR } from "../shared/weather.ts";
import type { Point } from "../web/lib/geometry.ts";
import { centroid, contains } from "../web/lib/geometry.ts";
import { say } from "../web/lib/language.ts";
import {
  adjust,
  countText,
  lightsAt,
  numberedName,
  parseLightState,
  parsePlace,
  placeHash,
  turn,
  whiteColor,
} from "../web/lib/lights.ts";
import { foliage, skyAt, sunDirection, sunPosition } from "../web/lib/sky.ts";
import { parseWeather, weatherText, weatherUrl } from "../web/lib/weather.ts";

const light = (id: string, space: string | null, name = "Lampada"): Light => ({
  id,
  space,
  name,
  lumen: 800,
  kelvin: 3000,
  color: null,
  tunable: false,
});
const space = (id: string, level: number) => ({
  id,
  level,
  storey: "first-floor",
  name: id,
  z: 0,
  height: 270,
  area: 10,
  outline: [],
});
const lights = [
  light("kitchen/a", "kitchen"),
  light("kitchen/b", "kitchen"),
  light("den/a", "den"),
  light("garden/a", null),
];
const house: House = {
  edition: "",
  revision: 0,
  arrangement: { moved: [], gone: [], hidden: [], plates: [], relight: [] },
  sheets: [],
  fires: [],
  modelVersion: "1",
  name: "Casa",
  location: { lat: 0, lon: 0, yAxisAzimuth: 0 },
  levels: [],
  spaces: [space("kitchen", 3), space("den", 1)],
  devices: [],
  lights,
};

describe("lights", () => {
  test("the lamps of a room, of a level and of the whole house", () => {
    const ids = (level: number, s: string | null) => lightsAt(house, { level, space: s }).map((l) => l.id);
    expect(ids(3, "kitchen")).toEqual(["kitchen/a", "kitchen/b"]);
    expect(ids(1, null)).toEqual(["den/a"]);
    expect(ids(0, null)).toHaveLength(4);
  });
  test("numbers only lamps with the same name in the same room", () => {
    expect(lights.map((l) => numberedName(l, lights))).toEqual(["Lampada 1", "Lampada 2", "Lampada", "Lampada"]);
  });
  test.each([
    [[], [], "Nessuna luce"],
    [["a"], [], "Luce spenta"],
    [["a", "b"], ["c"], "Luci spente"],
    [["a"], ["a"], "Luce accesa"],
    [["a", "b"], ["b", "a"], "2 luci accese"],
    [["a", "b"], ["b"], "1 di 2 accese"],
  ])("%j with %j on: %s", (ids, on, text) => {
    expect(countText(ids, on)).toBe(text);
  });
  test("adjusting a lamp turns it on and keeps the other settings", () => {
    const s = adjust(adjust({ on: [], settings: {} }, "den/a", { kelvin: 4000 }), "den/a", { level: 0.4 });
    expect(s).toEqual({ on: ["den/a"], settings: { "den/a": { level: 0.4, kelvin: 4000 } } });
    expect(turn(s, ["den/a"], false).on).toEqual([]);
  });
  test("remembers valid data and drops the rest", () => {
    const text = JSON.stringify({
      on: ["den/a", "den/a", "gone", 3],
      settings: {
        "den/a": { level: 0.5, kelvin: 90000, color: "url(x)" },
        "kitchen/a": { level: 7 },
        "kitchen/b": null,
        gone: { level: 1 },
      },
    });
    expect(parseLightState(text, lights)).toEqual({ on: ["den/a"], settings: { "den/a": { level: 0.5 } } });
    for (const bad of [null, "", "{", "3", "null", '{"on":5}', "[]"])
      expect(parseLightState(bad, lights)).toEqual({ on: [], settings: {} });
  });
  test("whites go from warm to cold and stop at the ends", () => {
    expect(whiteColor(2200)).toEqual([255, 191, 122]);
    expect(whiteColor(1000)).toEqual(whiteColor(2200));
    expect(whiteColor(9000)).toEqual([218, 232, 255]);
  });
  test("address of a place", () => {
    expect(parsePlace("#den", house)).toEqual({ level: 1, space: "den" });
    expect(parsePlace("#0", house)).toEqual({ level: 0, space: null });
    for (const h of ["", "#7", "#gone"]) expect(parsePlace(h, house)).toEqual({ level: 3, space: null });
    expect([placeHash({ level: 1, space: "den" }), placeHash({ level: 2, space: null })]).toEqual(["#den", "#2"]);
  });
});

describe("sun, sky and weather", () => {
  const rome = { lat: 41.9, lon: 12.5 };
  test("the sun is south at noon, high in June, below the horizon at night", () => {
    const june = sunPosition(new Date("2026-06-21T11:12:00Z"), rome),
      december = sunPosition(new Date("2026-12-21T11:08:00Z"), rome);
    expect(june.height).toBeCloseTo(71.5, 0);
    expect(december.height).toBeCloseTo(24.7, 0);
    expect(Math.abs(june.azimuth - 180)).toBeLessThan(3);
    expect(Math.abs(december.azimuth - 180)).toBeLessThan(3);
    expect(sunPosition(new Date("2026-06-21T23:00:00Z"), rome).height).toBeLessThan(-20);
  });
  test("direction in the scene: y axis pointing south, sun in the south", () => {
    const [x, y, z] = sunDirection({ height: 30, azimuth: 180 }, 180);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(0.5);
    expect(z).toBeCloseTo(-0.866, 2);
  });
  test("clouds hide the sun and night stays readable", () => {
    expect(skyAt(40, CLEAR).sunLight).toBeGreaterThan(3);
    expect(skyAt(40, { ...CLEAR, clouds: 1 }).sunLight).toBe(0);
    expect(skyAt(-40, CLEAR)).toMatchObject({ day: 0, moon: true });
  });
  test("mulberries are bare in winter and yellow in late October", () => {
    expect(foliage(0.5).leaves).toBe(0);
    expect(foliage(6)).toEqual({ leaves: 1, autumn: 0 });
    expect(foliage(10.1).autumn).toBeGreaterThan(0.5);
  });
  test("reads Open-Meteo and asks only for a rough position", () => {
    const w = parseWeather({
      current: { interval: 900, weather_code: 61, cloud_cover: 90, precipitation: 0.5, temperature_2m: 12.4 },
    });
    expect(w).toMatchObject({ name: "rain", clouds: 0.9, rain: 2, snow: 0, storm: false, radiation: null });
    expect(say(weatherText(w))).toBe("Pioggia, 12 °C");
    const snow = parseWeather({ current: { weather_code: 73, cloud_cover: 100, snowfall: 0.2 } });
    expect(snow).toMatchObject({ name: "snow", rain: 0, snowOnGround: 0 });
    expect(skyAt(20, snow).snow).toBe(0.35); // it is falling: a little is already there
    expect(skyAt(20, { ...snow, snowOnGround: 0.8 }).snow).toBe(0.8);
    expect(skyAt(20, { ...snow, name: "sleet", rain: 1 }).snow).toBe(0);
    for (const bad of [null, {}, { current: {} }, { current: { weather_code: "x", cloud_cover: 1 } }])
      expect(() => parseWeather(bad)).toThrow();
    expect(weatherUrl({ lat: 41.8933, lon: 12.4829 })).toContain("latitude=41.9&longitude=12.5&");
  });
});

test("points and centre of an L-shaped room", () => {
  const room: Point[] = [
    [0, 0],
    [4, 0],
    [4, 2],
    [2, 2],
    [2, 4],
    [0, 4],
  ];
  expect([contains([1, 3], room), contains([3, 3], room), contains([3, 1], room), contains([-1, 1], room)]).toEqual([
    true,
    false,
    true,
    false,
  ]);
  expect(centroid(room).map((v) => +v.toFixed(3))).toEqual([1.667, 1.667]);
});
