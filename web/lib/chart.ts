import type { History, Period } from "../../shared/devices.ts";

const HOUR = 3_600_000,
  DAY = 24 * HOUR;
type Point = History["points"][number];
type Drawn = Omit<Point, "value"> & { value: number };

/** A history ready to be drawn. */
export interface Plot {
  points: Point[];
  /** How long each point lasts: 0 for values as they were said. */
  slot: number;
  /** Round numbers: the first and the last are the ends of the drawing. */
  ticks: number[];
  /** Decimals of those numbers: with fewer, two of them could look the same. */
  digits: number;
  from: number;
  to: number;
  /** Pieces of line, without the holes. */
  lines: Drawn[][];
}

/** Round numbers around all the values. */
export function ticksOf(low: number, high: number): number[] {
  if (low === high) return low === 0 ? ticksOf(0, 1) : ticksOf(low - 1, high + 1);
  const wanted = (high - low) / 5,
    power = 10 ** Math.floor(Math.log10(wanted)),
    step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((s) => s >= wanted * 0.999)!,
    first = Math.floor(low / step),
    last = Math.ceil(high / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(10)));
}

export function plotOf({ shape, from, to, points }: History, period: Period): Plot {
  const slot = shape === "steps" ? 0 : (shape === "bars" ? period === "day" : period === "week") ? HOUR : DAY,
    values = points.flatMap((p) => [p.value, p.min, p.max].filter((v) => typeof v === "number")),
    high = Math.max(...values, shape === "bars" ? 0 : -Infinity),
    lowest = Math.min(...values, shape === "bars" ? 0 : Infinity),
    // zero is shown when it is near: half of the height must not look like nothing
    low = lowest > 0 && lowest <= high / 2 ? 0 : lowest,
    ticks = values.length ? ticksOf(low, high) : [];
  return {
    points,
    slot,
    ticks,
    digits: Math.max(0, ...ticks.map((n) => String(n).split(".")[1]?.length ?? 0)),
    from: Math.min(from, points[0]?.at ?? from),
    to: Math.max(to, (points.at(-1)?.at ?? to) + slot),
    lines: shape === "bars" ? [] : slot ? means(points, slot) : steps(points, to),
  };
}
function steps(points: Point[], to: number): Drawn[][] {
  const lines: Drawn[][] = [];
  points.forEach(({ at, value }, i) => {
    const before = lines.at(-1);
    if (value === null) return;
    const end = { at: points[i + 1]?.at ?? to, value },
      start = { at, value };
    // it stays until the next one: that one takes its place, a hole or now ends the line
    const ends = points[i + 1] === undefined || points[i + 1]!.value === null,
      piece = ends ? [start, end] : [start];
    if (before && points[i - 1]?.value !== null) before.push(...piece);
    else lines.push(piece);
  });
  return lines;
}
function means(points: Point[], slot: number): Drawn[][] {
  const lines: Drawn[][] = [];
  points.forEach((p, i) => {
    if (p.value === null) return;
    const drawn = { ...p, value: p.value, at: p.at + slot / 2 };
    if (i > 0 && p.at - points[i - 1]!.at < slot * 1.5) lines.at(-1)!.push(drawn);
    else lines.push([drawn]);
  });
  return lines;
}

/** Which point tells of a moment. */
export function pick({ points, slot }: Plot, at: number): number {
  if (!slot)
    return Math.max(
      0,
      points.findLastIndex((p) => p.at <= at),
    );
  const far = (p: Point) => Math.abs(p.at + slot / 2 - at);
  return points.reduce((best, p, i) => (far(p) < far(points[best]!) ? i : best), 0);
}

/** A bar from the zero line to its value, rounded only there. */
export function barPath(x: number, width: number, zero: number, end: number) {
  const round = Math.min(4, width / 2, Math.abs(zero - end)),
    side = end < zero ? end + round : end - round,
    right = x + width;
  return `M${x} ${zero}V${side}Q${x} ${end} ${x + round} ${end}H${right - round}Q${right} ${end} ${right} ${side}V${zero}Z`;
}

/** Where to write the time: every six hours, the middle of each day, one day in seven. */
export function timeTicks(from: number, to: number, period: Period): number[] {
  const start = new Date(from),
    day = (n: number, hour: number) =>
      new Date(start.getFullYear(), start.getMonth(), start.getDate() + n, hour).getTime(),
    all =
      period === "day"
        ? [0, 1].flatMap((n) => [0, 6, 12, 18].map((h) => day(n, h)))
        : Array.from({ length: 32 }, (_, n) => day(n, 12)),
    inside = all.filter((at) => at > from && at < to);
  return period === "month" ? inside.toReversed().filter((_, i) => i % 7 === 3) : inside;
}
