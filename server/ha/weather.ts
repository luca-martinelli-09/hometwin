import type { Weather } from "../../shared/weather.ts";
import { CLEAR } from "../../shared/weather.ts";
import type { Entity, HomeAssistant } from "./client.ts";
import { domainOf } from "./deviceState.ts";

/** The conditions of Home Assistant. They do not say how much it rains: the amounts are what the words suggest. */
const CONDITIONS = new Map<string, Partial<Weather>>([
  ["sunny", {}],
  ["clear-night", {}],
  ["partlycloudy", { name: "partlyCloudy", clouds: 0.45 }],
  ["cloudy", { name: "overcast", clouds: 1 }],
  ["fog", { name: "fog", clouds: 1 }],
  ["rainy", { name: "rain", clouds: 1, rain: 2 }],
  ["pouring", { name: "pouring", clouds: 1, rain: 12 }],
  ["snowy", { name: "snow", clouds: 1, snow: 1.5 }],
  ["snowy-rainy", { name: "sleet", clouds: 1, rain: 1, snow: 0.7 }],
  ["hail", { name: "hailstorm", clouds: 1, rain: 8, storm: true, hail: true }],
  ["lightning", { name: "storm", clouds: 1, storm: true }],
  ["lightning-rainy", { name: "storm", clouds: 1, rain: 10, storm: true }],
  ["windy", { name: "windy", clouds: 0.2, wind: 40 }],
  ["windy-variant", { name: "windy", clouds: 0.8, wind: 40 }],
]);
const KMH: Record<string, number> = { "km/h": 1, "m/s": 3.6, mph: 1.609344, kn: 1.852, "ft/s": 1.09728 };
const POINTS = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(" ");

const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The weather where the house is; null when Home Assistant does not know it, and the page asks somebody else. */
export function weatherOf(
  home: Pick<HomeAssistant, "connection" | "state"> & { entities(): Pick<Entity, "id" | "hidden">[] },
): Weather | null {
  if (home.connection !== "online") return null;
  // shortcut: the first that knows, by id; let the owner choose when a house has several that disagree
  const known = home
    .entities()
    .filter((e) => domainOf(e.id) === "weather" && !e.hidden)
    .map((e) => home.state(e.id)!)
    .toSorted((a, b) => a.entity_id.localeCompare(b.entity_id))
    .find((e) => CONDITIONS.has(e.state));
  if (!known) return null;
  const weather: Weather = { ...CLEAR, ...CONDITIONS.get(known.state) },
    { attributes: a } = known,
    covered = number(a.cloud_coverage),
    degrees = number(a.temperature),
    speed = number(a.wind_speed),
    unit = KMH[String(a.wind_speed_unit)],
    point = POINTS.indexOf(String(a.wind_bearing));
  return {
    ...weather,
    clouds: covered === null || weather.name === "fog" ? weather.clouds : Math.min(1, Math.max(0, covered / 100)),
    wind: speed !== null && unit ? speed * unit : weather.wind,
    windFrom: number(a.wind_bearing) ?? (point < 0 ? weather.windFrom : point * 22.5),
    temperature: degrees !== null && a.temperature_unit === "°F" ? ((degrees - 32) * 5) / 9 : degrees,
  };
}
