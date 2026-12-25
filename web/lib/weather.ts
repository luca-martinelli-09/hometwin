import type { Message } from "../../shared/message.ts";
import type { Weather, WeatherName } from "../../shared/weather.ts";

// WMO codes used by Open-Meteo: each name holds up to its code
const CODES: [number, WeatherName][] = [
  [0, "clear"],
  [1, "mostlyClear"],
  [2, "partlyCloudy"],
  [3, "overcast"],
  [48, "fog"],
  [57, "drizzle"],
  [67, "rain"],
  [77, "snow"],
  [82, "showers"],
  [86, "snowShowers"],
  [95, "storm"],
  [99, "hailstorm"],
];
const FIELDS =
  "temperature_2m,weather_code,cloud_cover,precipitation,snowfall,snow_depth,wind_speed_10m,wind_direction_10m,shortwave_radiation,direct_radiation";
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** One decimal is about 10 km: enough for the weather, and the address does not leave the house. */
export const weatherUrl = ({ lat, lon }: { lat: number; lon: number }) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(1)}&longitude=${lon.toFixed(1)}&timezone=Europe%2FRome&current=${FIELDS}`;

export async function currentWeather(location: { lat: number; lon: number }): Promise<Weather> {
  const r = await fetch(weatherUrl(location), {
    signal: AbortSignal.timeout(10_000),
    referrerPolicy: "no-referrer",
    credentials: "omit",
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Open-Meteo answered ${r.status}`);
  return parseWeather(await r.json());
}

export function parseWeather(answer: unknown): Weather {
  const c = (answer as { current?: Record<string, unknown> } | null)?.current;
  const read = (key: string, min: number, max: number) => {
    const v = c?.[key];
    return typeof v === "number" && Number.isFinite(v) ? clamp(v, min, max) : null;
  };
  const code = read("weather_code", 0, 99),
    clouds = read("cloud_cover", 0, 100);
  if (code === null || clouds === null) throw new Error("Open-Meteo answered without current data");
  const between = (a: number, b: number) => code >= a && code <= b,
    perHour = 3600 / (read("interval", 60, 86400) ?? 900);
  const snows = between(71, 77) || between(85, 86),
    rains = between(51, 67) || between(80, 82) || code >= 95;
  return {
    name: CODES.find(([k]) => code <= k)![1],
    clouds: between(45, 48) ? 1 : clouds / 100,
    rain: rains ? clamp((read("precipitation", 0, 100) ?? 0) * perHour, 0.4, 60) : 0,
    snow: snows ? clamp((read("snowfall", 0, 50) ?? 0) * perHour, 0.3, 10) : 0,
    snowOnGround: clamp((read("snow_depth", 0, 5) ?? 0) / 0.05, 0, 1),
    wind: read("wind_speed_10m", 0, 200) ?? 0,
    windFrom: read("wind_direction_10m", 0, 360) ?? 0,
    storm: code >= 95,
    hail: code >= 96,
    temperature: read("temperature_2m", -60, 60),
    radiation: read("shortwave_radiation", 0, 1400),
    direct: read("direct_radiation", 0, 1400),
  };
}

/** What Home Assistant says, with the only thing of the drawing that it never knows. */
export const withGroundSnow = (home: Weather, { snowOnGround }: Weather): Weather => ({
  ...home,
  snowOnGround,
});

export function weatherText({ name, temperature }: Weather): Message {
  const weather = { key: `weather.${name}` } as const;
  return temperature === null
    ? { key: "weather.short", values: { weather } }
    : { key: "weather.both", values: { weather, degrees: Math.round(temperature) } };
}
