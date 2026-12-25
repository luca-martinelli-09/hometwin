import { useEffect, useMemo, useRef } from "react";
import type { House } from "../shared/api.ts";
import { locale, t } from "./lib/language.ts";
import type { ReadyWeather, Scenery, Season } from "./lib/scenery.ts";
import {
  DAY_MINUTES,
  isLive,
  LIVE,
  MOMENTS,
  momentsOf,
  READY_WEATHERS,
  SEASONS,
  sceneryTime,
  seasonDay,
  wallClock,
} from "./lib/scenery.ts";
import { Choices } from "./ui/Choices.tsx";
import { Icon } from "./ui/Icon.tsx";
import { Button, IconButton } from "./ui/material.ts";
import { ValueSlider } from "./ui/ValueSlider.tsx";

const clock = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: "Europe/Rome" });
const calendar = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "Europe/Rome" });
const REAL = "real";

/** Another hour, day and weather for the drawing. It stays beside the house, which changes while the sliders move. */
export function SkyPanel({
  house,
  now,
  scenery,
  source,
  onChange,
  onClose,
}: {
  house: House;
  now: Date;
  scenery: Scenery;
  /** Who says what the real weather is. */
  source: string;
  onChange: (scenery: Scenery) => void;
  onClose: () => void;
}) {
  const when = sceneryTime(now, scenery),
    { year, day, minutes } = wallClock(when),
    moments = useMemo(() => momentsOf(year, day, house.location), [year, day, house.location]),
    heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current!.focus({ preventScroll: true }), []);
  return (
    <section aria-labelledby="sky-title">
      <header className="mb-2 flex min-h-14 items-center justify-between gap-3">
        <h1 ref={heading} id="sky-title" tabIndex={-1} className="text-2xl font-medium tracking-tight outline-none">
          {t("sky.title")}
        </h1>
        <IconButton title={t("close")} aria-label={t("close")} onClick={onClose}>
          <Icon name="close" />
        </IconButton>
      </header>
      <p className="mb-5 text-sm text-muted">{t("sky.text")}</p>
      <div className="grid gap-2 @2xl:grid-cols-2">
        <div className="grid content-start gap-3 rounded-3xl bg-card p-4">
          <h2 className="flex justify-between font-medium">
            {t("sky.time")} <output className="tabular-nums">{clock.format(when)}</output>
          </h2>
          <Choices
            label={t("sky.time")}
            value={MOMENTS.find((m) => scenery.minutes === moments[m]) ?? null}
            options={MOMENTS.map((id) => ({ id, name: t(`moment.${id}`) }))}
            onChange={(m) => onChange({ ...scenery, minutes: moments[m] })}
          />
          <ValueSlider
            label={t("sky.time")}
            text={clock.format(when)}
            value={minutes}
            max={DAY_MINUTES - 1}
            onChange={(v) => onChange({ ...scenery, minutes: v })}
          />
        </div>
        <div className="grid content-start gap-3 rounded-3xl bg-card p-4">
          <h2 className="flex justify-between font-medium">
            {t("sky.season")} <output className="tabular-nums">{calendar.format(when)}</output>
          </h2>
          <Choices
            label={t("sky.season")}
            value={
              (Object.keys(SEASONS) as Season[]).find(
                (s) => scenery.day !== null && scenery.day === seasonDay(s, year),
              ) ?? null
            }
            options={(Object.keys(SEASONS) as Season[]).map((id) => ({ id, name: t(`season.${id}`) }))}
            onChange={(s) => onChange({ ...scenery, day: seasonDay(s, year) })}
          />
          <ValueSlider
            label={t("sky.day")}
            text={calendar.format(when)}
            value={day}
            max={(Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 864e5 - 1}
            onChange={(v) => onChange({ ...scenery, day: v })}
          />
        </div>
        <div className="grid content-start gap-3 rounded-3xl bg-card p-4">
          <h2 className="font-medium">{t("sky.weather")}</h2>
          <Choices<ReadyWeather | typeof REAL>
            label={t("sky.weather")}
            value={scenery.weather ?? REAL}
            options={[
              { id: REAL, name: t("sky.real") },
              ...READY_WEATHERS.map((id) => ({
                id,
                name: t("weather.short", { weather: { key: `weather.${id}` } }),
              })),
            ]}
            onChange={(w) => onChange({ ...scenery, weather: w === REAL ? null : w })}
          />
          <p className="text-sm text-muted">{t("sky.source", { source })}</p>
        </div>
      </div>
      <Button className="mt-4" variant="filled" disabled={isLive(scenery)} onClick={() => onChange(LIVE)}>
        {t("sky.live")}
      </Button>
    </section>
  );
}
