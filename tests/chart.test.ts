import { describe, expect, test } from "vitest";
import type { History } from "../shared/devices.ts";
import { barPath, pick, plotOf, ticksOf, timeTicks } from "../web/lib/chart.ts";
import { number, valueText } from "../web/lib/history.ts";

const HOUR = 3_600_000,
  DAY = 24 * HOUR;
const FROM = new Date(2026, 11, 24, 15, 20).getTime(); // in the time of the page
const history = (shape: History["shape"], points: History["points"], days = 1): History => ({
  shape,
  unit: "W",
  from: FROM,
  to: FROM + days * DAY,
  points,
});

describe("the numbers beside the chart", () => {
  test("round, and around all the values", () => {
    expect(ticksOf(0, 2300)).toEqual([0, 500, 1000, 1500, 2000, 2500]);
    expect(ticksOf(0, 0.9)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(ticksOf(19.2, 21.4)).toEqual([19, 19.5, 20, 20.5, 21, 21.5]);
    expect(ticksOf(-3, 12)).toEqual([-5, 0, 5, 10, 15]);
  });
  test("a value that never changes is in the middle, and zero is not negative", () => {
    expect(ticksOf(20, 20)).toEqual([19, 19.5, 20, 20.5, 21]);
    expect(ticksOf(0, 0)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });
  test("no two of them look the same", () => {
    for (const [low, high] of [
      [1012.3, 1014.1],
      [49.98, 50.02],
      [230, 230],
      [0.001, 0.007],
      [226, 237],
    ] as const) {
      const at = (value: number, h: number) => ({ at: FROM + h * HOUR, value }),
        { ticks, digits } = plotOf(history("steps", [at(low, 1), at(high, 2)]), "day"),
        said = ticks.map((n) => number(n, digits));
      expect(new Set(said).size, said.join(" ")).toBe(ticks.length);
    }
    expect(valueText(1013.4, "hPa", 1)).toBe("1013,4 hPa");
    expect(valueText(2300.4, "W", 0)).toBe("2300 W");
  });
});

describe("a chart", () => {
  test("every value stays until the next one, with a hole where there was none", () => {
    const at = (h: number, value: number | null) => ({ at: FROM + h * HOUR, value }),
      plot = plotOf(history("steps", [at(0, 5), at(3, 120), at(6, null), at(8, 7)]), "day");
    expect(plot.lines.map((l) => l.map((p) => [(p.at - FROM) / HOUR, p.value]))).toEqual([
      [
        [0, 5],
        [3, 120],
        [6, 120],
      ],
      [
        [8, 7],
        [24, 7],
      ],
    ]);
    expect([plot.ticks[0], plot.from, plot.to]).toEqual([0, FROM, FROM + DAY]);
    expect([0, 2.9, 3, 5.9, 7, 23].map((h) => pick(plot, FROM + h * HOUR))).toEqual([0, 0, 1, 1, 2, 3]);
  });
  test("means are in the middle of their hour, and a missing hour is a hole", () => {
    const mean = (h: number) => ({ at: FROM + h * HOUR, value: 20, min: 18, max: 23 }),
      plot = plotOf(history("line", [mean(0), mean(1), mean(5)], 7), "week");
    expect(plot.lines.map((l) => l.map((p) => (p.at - FROM) / HOUR))).toEqual([[0.5, 1.5], [5.5]]);
    expect([plot.ticks[0]! <= 18, plot.ticks.at(-1)! >= 23]).toEqual([true, true]);
    expect(pick(plot, FROM + 1.9 * HOUR)).toBe(1);
  });
  test("bars start from zero and their first and last hour are whole", () => {
    const hour = new Date(2026, 11, 24, 15).getTime(),
      plot = plotOf(
        history("bars", [
          { at: hour, value: 3 },
          { at: hour + HOUR, value: 4 },
        ]),
        "day",
      );
    expect([plot.ticks[0], plot.from, plot.slot]).toEqual([0, hour, HOUR]);
    expect(pick(plot, hour + 1.1 * HOUR)).toBe(1);
    // rounded only at the end of the value, on whichever side it is
    expect(barPath(10, 20, 100, 40)).toBe("M10 100V44Q10 40 14 40H26Q30 40 30 44V100Z");
    expect(barPath(10, 20, 100, 130)).toBe("M10 100V126Q10 130 14 130H26Q30 130 30 126V100Z");
    expect(barPath(10, 20, 100, 98)).toBe("M10 100V100Q10 98 12 98H28Q30 98 30 100V100Z");
  });
  test("times below: the quarters of a day, each day, each week", () => {
    const hours = timeTicks(FROM, FROM + DAY, "day").map((d) => new Date(d).getHours());
    expect(hours).toEqual([18, 0, 6, 12]);
    const days = timeTicks(FROM, FROM + 7 * DAY, "week").map((d) => new Date(d));
    expect(days.map((d) => [d.getDate(), d.getHours()])).toEqual([25, 26, 27, 28, 29, 30, 31].map((d) => [d, 12]));
    expect(timeTicks(FROM, FROM + 30 * DAY, "month")).toHaveLength(4);
  });
});
