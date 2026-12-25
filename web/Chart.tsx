import type { PointerEvent } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import type { History, Period } from "../shared/devices.ts";
import type { Plot } from "./lib/chart.ts";
import { barPath, pick, timeTicks } from "./lib/chart.ts";
import { momentText, number, valueText } from "./lib/history.ts";
import { locale, t } from "./lib/language.ts";

const HEIGHT = 220,
  TOP = 10,
  BOTTOM = HEIGHT - 24, // the times are written below
  GAP = 8,
  LETTER = 7;
const UNDER: Record<Period, Intl.DateTimeFormatOptions> = {
  day: { hour: "2-digit", minute: "2-digit" },
  week: { weekday: "short" },
  month: { day: "numeric", month: "short" },
};

/** One measure over time. A finger, the mouse or the arrow keys choose a point; its value is told by the page. */
export function Chart({
  name,
  history: { shape, unit },
  plot,
  period,
  chosen,
  onChoose,
}: {
  name: string;
  history: History;
  plot: Plot;
  period: Period;
  /** Index of a point. */
  chosen: number | null;
  onChoose: (point: number | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null),
    [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const watcher = new ResizeObserver(() => setWidth(box.current?.clientWidth ?? 0));
    watcher.observe(box.current!);
    return () => watcher.disconnect();
  }, []);

  const { ticks, digits, from, to, slot, points, lines } = plot,
    numbers = ticks.map((n) => number(n, digits)),
    left = Math.max(...numbers.map((n) => n.length)) * LETTER + GAP,
    x = (at: number) => left + ((at - from) / (to - from)) * (width - left - 6),
    y = (value: number) => BOTTOM - ((value - ticks[0]!) / (ticks.at(-1)! - ticks[0]!)) * (BOTTOM - TOP),
    zero = y(Math.max(0, ticks[0]!)),
    under = new Intl.DateTimeFormat(locale, UNDER[period]);
  const step = Math.max(1, x(from + slot) - x(from)),
    bar = Math.min(24, step - 2);
  const path = (line: Plot["lines"][number]) =>
    line.map(
      ({ at, value }, i) => `${i ? (slot ? "L" : `H${x(at)}V`) : "M"}${i && !slot ? "" : `${x(at)} `}${y(value)}`,
    );
  const point = chosen === null ? undefined : points[chosen],
    value = point?.value,
    told = point ?? points.at(-1);
  const choose = (e: PointerEvent) => {
    const at =
      from + ((e.clientX - box.current!.getBoundingClientRect().left - left) / (width - left - 6)) * (to - from);
    onChoose(pick(plot, at));
  };

  return (
    <div
      ref={box}
      onPointerMove={choose}
      onPointerDown={choose}
      onPointerLeave={(e) => e.pointerType === "mouse" && onChoose(null)}
      className="relative touch-pan-y rounded-2xl has-focus-visible:outline-3 has-focus-visible:outline-primary"
      style={{ height: HEIGHT }}
    >
      {/* the keyboard and who does not see the chart go through its points with this */}
      <input
        type="range"
        className="pointer-events-none absolute inset-0 opacity-0"
        aria-label={t("history.chart", { name })}
        aria-valuetext={told && `${momentText(told, slot, period)}: ${valueText(told.value, unit, digits)}`}
        min={0}
        max={points.length - 1}
        value={chosen ?? points.length - 1}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && onChoose(chosen ?? points.length - 1)}
        onBlur={() => onChoose(null)}
        onChange={(e) => onChoose(Number(e.target.value))}
      />
      {width > 0 && (
        <svg aria-hidden="true" width={width} height={HEIGHT} className="block fill-muted text-xs tabular-nums">
          {ticks.map((tick, i) => (
            <g key={tick}>
              <path d={`M${left} ${y(tick)}H${width}`} className="stroke-highest" />
              <text x={left - GAP} y={y(tick)} dy="0.35em" textAnchor="end">
                {numbers[i]}
              </text>
            </g>
          ))}
          {timeTicks(from, to, period).map((at) => (
            <text key={at} x={Math.min(x(at), width - 18)} y={HEIGHT - 5} textAnchor="middle">
              {under.format(at)}
            </text>
          ))}
          {shape === "bars" &&
            points.map((p, i) => (
              <path
                key={p.at}
                d={barPath(x(p.at) + (step - bar) / 2, bar, zero, y(p.value!))}
                className={`fill-primary ${chosen === null || chosen === i ? "" : "opacity-45"}`}
              />
            ))}
          {lines.map((line) => (
            <g key={line[0]!.at}>
              {shape === "line" ? (
                <path
                  d={`M${line.map((p) => `${x(p.at)} ${y(p.max!)}`).join("L")}L${line
                    .toReversed()
                    .map((p) => `${x(p.at)} ${y(p.min!)}`)
                    .join("L")}Z`}
                  className="fill-primary opacity-15"
                />
              ) : (
                ticks[0] === 0 && (
                  <path d={`${path(line).join("")}V${zero}H${x(line[0]!.at)}Z`} className="fill-primary opacity-10" />
                )
              )}
              <path
                d={path(line).join("")}
                className="fill-none stroke-primary stroke-2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {line.length === 1 && (
                <circle cx={x(line[0]!.at)} cy={y(line[0]!.value)} r={3} className="fill-primary" />
              )}
            </g>
          ))}
          {point && shape !== "bars" && (
            <g>
              <path d={`M${x(point.at + slot / 2)} ${TOP}V${BOTTOM}`} className="stroke-muted" />
              {typeof value === "number" && (
                <circle
                  cx={x(point.at + slot / 2)}
                  cy={y(value)}
                  r={5}
                  className="fill-primary stroke-[var(--card)] stroke-2"
                />
              )}
            </g>
          )}
        </svg>
      )}
    </div>
  );
}
