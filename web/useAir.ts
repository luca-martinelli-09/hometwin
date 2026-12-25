import { useEffect, useMemo, useState } from "react";
import type { House } from "../shared/api.ts";
import type { Weather } from "../shared/weather.ts";
import { CLEAR } from "../shared/weather.ts";
import { locale, say, t } from "./lib/language.ts";
import { isLive, LIVE, sceneryTime, sceneryWeather, wallClock } from "./lib/scenery.ts";
import { foliage, skyAt, sunDirection, sunPosition } from "./lib/sky.ts";
import { currentWeather, weatherText, withGroundSnow } from "./lib/weather.ts";
import { useSame } from "./useSame.ts";
import type { Air } from "./view/houseView.ts";

const MINUTE = 60_000;
const romeTime = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });
const romeDay = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "Europe/Rome" });
/** Months since the start of the year, with decimals. */
const monthOf = (d: Date) => (wallClock(d).day / 365) * 12;

/** The current time, updated when the minute changes and when the page comes back to the front. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      setNow(new Date());
      timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE));
    };
    const wake = () => {
      if (!document.hidden) tick();
    };
    tick();
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  return now;
}

/** The weather of Open-Meteo every 15 minutes; after a failure it tries again in a minute. */
function useOpenMeteo({ lat, lon }: { lat: number; lon: number }) {
  const [state, setState] = useState<{ weather: Weather; text: string }>({ weather: CLEAR, text: t("weather.asking") });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>,
      stopped = false,
      asked = 0;
    const ask = async () => {
      clearTimeout(timer);
      asked = Date.now();
      const next = await currentWeather({ lat, lon }).catch(() => null);
      if (stopped) return;
      setState((s) =>
        next ? { weather: next, text: say(weatherText(next)) } : { ...s, text: t("weather.unavailable") },
      );
      timer = setTimeout(ask, next ? 15 * MINUTE : MINUTE);
    };
    const wake = () => {
      if (!document.hidden && Date.now() - asked > 15 * MINUTE) void ask();
    }; // timers stand still while the computer sleeps
    void ask();
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [lat, lon]);
  return state;
}

/** What Home Assistant said last: a line lost for a moment does not change the sky. */
function usePatience(said: Weather | null) {
  const [kept, setKept] = useState(said);
  useEffect(() => {
    if (said) return setKept(said);
    const timer = setTimeout(() => setKept(null), 2 * MINUTE);
    return () => clearTimeout(timer);
  }, [said]);
  return said ?? kept;
}

/** said: by Home Assistant, which comes first; null when it does not know. */
export function useAir(house: House, said: Weather | null) {
  const now = useNow(),
    home = usePatience(useSame(said)),
    web = useOpenMeteo(house.location),
    real = useSame(home ? withGroundSnow(home, web.weather) : web.weather),
    [scenery, setScenery] = useState(LIVE),
    live = isLive(scenery),
    when = useMemo(() => sceneryTime(now, scenery), [now, scenery]),
    weather = useMemo(() => sceneryWeather(real, scenery), [real, scenery]),
    { location } = house;
  const air = useMemo<Air>(() => {
    const sun = sunPosition(when, location),
      sky = skyAt(sun.height, weather);
    return {
      sky,
      sun: sunDirection(sun, location.yAxisAzimuth),
      night: sky.day < 0.45,
      ...foliage(monthOf(when)),
      minutes: wallClock(when).minutes,
    };
  }, [when, weather, location]);
  const { day } = scenery,
    text = live
      ? home
        ? say(weatherText(home))
        : web.text
      : day === null
        ? say(weatherText(weather))
        : t("sky.dated", { day: romeDay.format(when), weather: { key: `weather.${weather.name}` } });
  return {
    air,
    weather,
    weatherText: text,
    time: romeTime.format(when),
    now,
    scenery,
    setScenery,
    live,
    source: home ? "Home Assistant" : "Open-Meteo",
  };
}
