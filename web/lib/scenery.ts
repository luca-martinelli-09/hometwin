import type { Weather, WeatherName } from "../../shared/weather.ts";
import { CLEAR } from "../../shared/weather.ts";
import { sunPosition } from "./sky.ts";

/** What was chosen in place of the real time and weather; null is the real one. day: 0 is 1 January. minutes: from midnight. */
export interface Scenery {
  day: number | null;
  minutes: number | null;
  weather: ReadyWeather | null;
}
export const LIVE: Scenery = { day: null, minutes: null, weather: null };
export const isLive = (s: Scenery) => s.day === null && s.minutes === null && s.weather === null;

const DAY = 864e5,
  MINUTE = 6e4;
export const DAY_MINUTES = 1440;
const ready = {
  clear: {},
  partlyCloudy: { clouds: 0.45 },
  overcast: { clouds: 1 },
  rain: { clouds: 1, rain: 4, wind: 12 },
  storm: { clouds: 1, rain: 18, wind: 35, storm: true },
  snow: { clouds: 1, snow: 2, snowOnGround: 1 },
} satisfies Partial<Record<WeatherName, Partial<Weather>>>;
export type ReadyWeather = keyof typeof ready;
export const READY_WEATHERS = Object.keys(ready) as ReadyWeather[];

/** A day in the middle of each season, [month, day]. */
export const SEASONS = { spring: [4, 20], summer: [7, 10], autumn: [11, 5], winter: [1, 15] } as const;
export type Season = keyof typeof SEASONS;
export const seasonDay = (season: Season, year: number) => {
  const [month, day] = SEASONS[season];
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / DAY);
};

const rome = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Rome",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});
/** The clock on the wall of the house, whatever the time zone of the browser. */
export function wallClock(date: Date) {
  const p = Object.fromEntries(rome.formatToParts(date).map(({ type, value }) => [type, Number(value)])) as Record<
    "year" | "month" | "day" | "hour" | "minute",
    number
  >;
  const midnight = Date.UTC(p.year, p.month - 1, p.day);
  return {
    year: p.year,
    day: Math.round((midnight - Date.UTC(p.year, 0, 1)) / DAY),
    minutes: p.hour * 60 + p.minute,
  };
}
function fromWallClock(year: number, day: number, minutes: number) {
  const wall = Date.UTC(year, 0, 1 + day, 0, minutes);
  let real = wall;
  // twice: the first guess may fall on the other side of the change to summer time
  for (let i = 0; i < 2; i++) {
    const c = wallClock(new Date(real));
    real += wall - Date.UTC(c.year, 0, 1 + c.day, 0, c.minutes);
  }
  return new Date(real);
}
export function sceneryTime(now: Date, { day, minutes }: Scenery): Date {
  if (day === null && minutes === null) return now;
  const real = wallClock(now);
  return fromWallClock(real.year, day ?? real.day, minutes ?? real.minutes);
}
export function sceneryWeather(real: Weather, scenery: Scenery): Weather {
  if (scenery.weather) return { ...CLEAR, name: scenery.weather, ...ready[scenery.weather] };
  // the sunlight and the degrees of now do not belong to another hour
  return isLive(scenery) ? real : { ...real, temperature: null, radiation: null, direct: null };
}

export const MOMENTS = ["dawn", "noon", "dusk", "night"] as const;
export type Moment = (typeof MOMENTS)[number];
/** The minutes of each moment on a day: dawn and dusk move with the seasons. */
export function momentsOf(year: number, day: number, location: { lat: number; lon: number }): Record<Moment, number> {
  const midnight = fromWallClock(year, day, 0).getTime(),
    times = Array.from({ length: DAY_MINUTES / 5 }, (_, i) => i * 5),
    after = (minutes: number) => new Date(midnight + minutes * MINUTE),
    isUp = (minutes: number) => sunPosition(after(minutes), location).height > 0,
    // on the days the clocks change they do not count the minutes since midnight
    shown = (minutes: number) => wallClock(after(minutes)).minutes;
  return {
    dawn: shown(times.find(isUp) ?? 360),
    noon: 750,
    dusk: shown(times.findLast(isUp) ?? 1080),
    night: 1380,
  };
}
