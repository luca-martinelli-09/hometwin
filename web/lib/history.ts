import type { History, Period } from "../../shared/devices.ts";
import { locale, t } from "./language.ts";

const HOUR = 3_600_000;
/** As many decimals as the size of the number needs, or as those beside the chart. */
export const number = (value: number, digits = 0) =>
  new Intl.NumberFormat(locale, {
    useGrouping: false, // as in the rows
    maximumFractionDigits: Math.max(digits, Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 2),
  }).format(value);
export const valueText = (value: number | null, unit: string, digits?: number) =>
  value === null ? t("history.gap") : t("device.value", { value: number(value, digits), unit }).trim();

const TIME = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }),
  DATE = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" });
/** When a point is: an hour, a day, or the moment it was said. */
export function momentText({ at }: { at: number }, slot: number, period: Period) {
  if (slot > HOUR) return DATE.format(at);
  const time = slot ? `${TIME.format(at)}–${TIME.format(at + slot)}` : TIME.format(at);
  return period === "day" ? time : `${DATE.format(at)}, ${time}`;
}

/** The whole period in a few words; null when there is nothing. */
export function summaryText({ shape, unit, points }: History, digits?: number): string | null {
  const values = points.flatMap((p) => (p.value === null ? [] : [p.min ?? p.value, p.max ?? p.value]));
  if (!values.length) return null;
  if (shape === "bars")
    return t("history.total", {
      value: valueText(
        points.reduce((sum, p) => sum + (p.value ?? 0), 0),
        unit,
        digits,
      ),
    });
  return t("history.range", {
    low: valueText(Math.min(...values), unit, digits),
    high: valueText(Math.max(...values), unit, digits),
  });
}
