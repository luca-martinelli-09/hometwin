import { expect, test } from "vitest";
import type { EntityState } from "../server/ha/deviceState.ts";
import { weatherOf } from "../server/ha/weather.ts";
import { it } from "../shared/languages/it.ts";
import { CLEAR } from "../shared/weather.ts";
import { say } from "../web/lib/language.ts";
import { parseWeather, weatherText, withGroundSnow } from "../web/lib/weather.ts";

/** A Home Assistant that only knows the weather. */
const home = (entities: Record<string, [state: string, attributes?: Record<string, unknown>, hidden?: boolean]>) => ({
  connection: "online" as const,
  entities: () => Object.entries(entities).map(([id, [, , hidden = false]]) => ({ id, hidden })),
  state: (id: string): EntityState | undefined =>
    entities[id] && { entity_id: id, state: entities[id][0], attributes: entities[id][1] ?? {} },
});
const METRIC = { temperature_unit: "°C", wind_speed_unit: "km/h" };

test("what Home Assistant says about the weather", () => {
  const fog = { ...METRIC, temperature: 4.2, cloud_coverage: 93, wind_bearing: 153.8, wind_speed: 4.3 };
  expect(weatherOf(home({ "weather.home": ["fog", fog] }))).toEqual({
    ...CLEAR,
    name: "fog",
    clouds: 1,
    wind: 4.3,
    windFrom: 153.8,
    temperature: 4.2,
  });
  const rain = weatherOf(home({ "weather.home": ["rainy", { ...METRIC, temperature: 9, cloud_coverage: 70 }] }))!;
  expect(rain).toMatchObject({ name: "rain", clouds: 0.7 });
  expect(rain.rain).toBeGreaterThan(0);
  expect(weatherOf(home({ "weather.home": ["pouring"] }))!.rain).toBeGreaterThan(rain.rain * 3);
  expect(weatherOf(home({ "weather.home": ["snowy"] }))).toMatchObject({ rain: 0, snow: 1.5 });
  expect(weatherOf(home({ "weather.home": ["lightning"] }))).toMatchObject({ name: "storm", storm: true, rain: 0 });
  expect(weatherOf(home({ "weather.home": ["sunny"] }))).toEqual(CLEAR); // the units are not a must
});

test("other units, and the wind by the name of where it comes from", () => {
  const imperial = { temperature_unit: "°F", temperature: 50, wind_speed_unit: "mph", wind_speed: 10 };
  const w = weatherOf(home({ "weather.home": ["windy", { ...imperial, wind_bearing: "NW" }] }))!;
  expect(w).toMatchObject({ temperature: 10, windFrom: 315 });
  expect(w.wind).toBeCloseTo(16.1, 1);
  expect(weatherOf(home({ "weather.home": ["windy", { wind_speed_unit: "m/s", wind_speed: 5 }] }))!.wind).toBe(18);
  // a unit we do not know gives no number, rather than a wrong one
  expect(weatherOf(home({ "weather.home": ["cloudy", { wind_speed_unit: "Beaufort", wind_speed: 9 }] }))!.wind).toBe(
    CLEAR.wind,
  );
  const odd = { temperature: Number.NaN, cloud_coverage: "a lot", wind_bearing: "?", wind_speed: null };
  expect(weatherOf(home({ "weather.home": ["cloudy", odd] }))).toEqual({ ...CLEAR, name: "overcast", clouds: 1 });
});

test("the first one that knows, or none", () => {
  const two = { "weather.a": ["unavailable"], "weather.b": ["sunny"], "sensor.c": ["rainy"] } as const;
  expect(weatherOf(home(two as never))).toMatchObject({ name: "clear" });
  for (const none of [
    {},
    { "weather.a": ["unavailable"] },
    { "weather.a": ["unknown"] },
    { "weather.a": ["exceptional"] },
    { "weather.a": ["toString"] },
    { "weather.a": ["sunny", {}, true] },
  ])
    expect(weatherOf(home(none as never)), JSON.stringify(none)).toBeNull();
  expect(weatherOf({ ...home({ "weather.a": ["sunny"] }), connection: "connecting" })).toBeNull();
});

test("the snow on the ground is known only to Open-Meteo", () => {
  const cold = { ...CLEAR, temperature: -1 };
  expect(withGroundSnow(cold, { ...CLEAR, name: "snow", snow: 2, snowOnGround: 0.8 })).toEqual({
    ...cold,
    snowOnGround: 0.8,
  });
  // it snows only for Open-Meteo: that is a guess about now, and Home Assistant has another
  const guess = parseWeather({ current: { weather_code: 71, cloud_cover: 100, snowfall: 0.07, snow_depth: 0 } });
  expect(guess.snow).toBeGreaterThan(0);
  expect(withGroundSnow({ ...CLEAR, name: "rain", rain: 2 }, guess).snowOnGround).toBe(0);
  const deep = parseWeather({ current: { weather_code: 71, cloud_cover: 100, snowfall: 0.07, snow_depth: 0.05 } });
  expect(withGroundSnow({ ...CLEAR, name: "rain", rain: 2 }, deep).snowOnGround).toBe(1);
});

test("every weather has its words", () => {
  for (const state of ["pouring", "snowy-rainy", "windy", "windy-variant", "hail", "partlycloudy", "clear-night"]) {
    const { name } = weatherOf(home({ "weather.a": [state] }))!;
    expect(it[`weather.${name}`], state).toBeTruthy();
  }
  expect(say(weatherText(weatherOf(home({ "weather.a": ["pouring", { temperature: 6 }] }))!))).toBe(
    "Pioggia forte, 6 °C",
  );
  expect(say(weatherText({ ...CLEAR, temperature: -0.3 }))).toBe("Sereno, 0 °C");
});
