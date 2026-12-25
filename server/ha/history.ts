import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { History, Period } from "../../shared/devices.ts";
import { PERIODS } from "../../shared/devices.ts";
import { ok, RequestError } from "../reply.ts";
import type { HomeAssistant, Question } from "./client.ts";
import { HomeError } from "./client.ts";
import type { EntityState } from "./deviceState.ts";
import { hasHistory } from "./deviceState.ts";
import type { HaLinks } from "./links.ts";

const DAY = 86_400_000,
  DAYS: Record<Period, number> = { day: 1, week: 7, month: 30 };
/** More would not be seen on a screen: each of these pieces keeps its peaks. */
const PIECES = 120;

const query = z.object({ link: z.coerce.number().int(), period: z.enum(PERIODS) });
// history: seconds; statistics: milliseconds
const states = z.record(z.string(), z.array(z.object({ s: z.string(), lu: z.number() })));
const amount = z.number().nullish();
const statistics = z.record(
  z.string(),
  z.array(z.object({ start: z.number(), change: amount, mean: amount, min: amount, max: amount })),
);
type Point = History["points"][number];

/** What the clock of the house says, as if it were in Greenwich. */
const clock = (at: number) => Date.parse(`${new Date(at).toLocaleString("sv-SE", { timeZone: "Europe/Rome" })}Z`);
/** So many days before, at the same hour of the clock: the days begin at its midnight, also when it has changed. */
function daysBefore(to: number, days: number) {
  const from = to - days * DAY;
  return from + clock(to) - days * DAY - clock(from);
}
/** Counted without end, such as energy: what matters is how much was added. */
const isCounter = ({ attributes: { state_class } }: EntityState) =>
  state_class === "total" || state_class === "total_increasing";

/** What it said in the period, from the memory of Home Assistant. */
export async function readHistory(home: HomeAssistant, entity: EntityState, period: Period): Promise<History> {
  const { entity_id: id, attributes } = entity,
    to = Date.now(),
    unit = typeof attributes.unit_of_measurement === "string" ? attributes.unit_of_measurement : "",
    between = (from: number) => ({ start_time: new Date(from).toISOString(), end_time: new Date(to).toISOString() });
  async function ask<T>(schema: z.ZodType<Record<string, T[]>>, message: Question): Promise<T[]> {
    const answer = schema.safeParse(await home.ask(message));
    if (!answer.success) throw new HomeError("rejected", "", "error.homeNoReason");
    return answer.data[id] ?? [];
  }
  const recorded = (from: number, step: "hour" | "day", types: string[]) =>
    ask(statistics, {
      type: "recorder/statistics_during_period",
      ...between(from),
      statistic_ids: [id],
      period: step,
      types,
    });

  if (isCounter(entity)) {
    // Home Assistant begins from midnight: today is one of the days
    const from = period === "day" ? to - DAY : daysBefore(to, DAYS[period] - 1),
      rows = await recorded(from, period === "day" ? "hour" : "day", ["change"]),
      points = rows.flatMap((r): Point[] => (typeof r.change === "number" ? [{ at: r.start, value: r.change }] : []));
    return { shape: "bars", unit, from, to, points };
  }
  const from = period === "day" ? to - DAY : daysBefore(to, DAYS[period]);
  if (period !== "day") {
    const rows = await recorded(from, period === "week" ? "hour" : "day", ["mean", "min", "max"]),
      points = rows.flatMap((r): Point[] =>
        typeof r.mean === "number" ? [{ at: r.start, value: r.mean, min: r.min ?? r.mean, max: r.max ?? r.mean }] : [],
      );
    if (points.length) return { shape: "line", unit, from, to, points };
  }
  const said = await ask(states, {
      type: "history/history_during_period",
      ...between(from),
      entity_ids: [id],
      minimal_response: true,
      no_attributes: true,
    }),
    points = said.map(({ s, lu }): Point => {
      const value = s === "" ? Number.NaN : Number(s);
      return { at: Math.max(from, lu * 1000), value: Number.isFinite(value) ? value : null };
    });
  return { shape: "steps", unit, from, to, points: thin(points, from, to) };
}

/** Of each piece of the period only the first, the last, the lowest, the highest and a hole. */
export function thin(points: Point[], from: number, to: number): Point[] {
  if (points.length <= PIECES) return points;
  const pieces = Map.groupBy(points, ({ at }) => Math.floor(((at - from) / (to - from)) * PIECES));
  return [...pieces.values()].flatMap((all) => {
    const numbers = all.filter((p) => p.value !== null).toSorted((a, b) => a.value! - b.value!),
      kept = new Set([all[0], all.at(-1), numbers[0], numbers.at(-1), all.find((p) => p.value === null)]);
    return all.filter((p) => kept.has(p));
  });
}

export function historyRoutes(app: FastifyInstance, home: HomeAssistant, links: HaLinks) {
  /** Only of the sensors linked to the house. */
  app.get("/api/history", async (request) => {
    const { link, period } = query.parse(request.query),
      row = links.rows().find((r) => r.id === link && r.role === "reading");
    if (!row) throw new RequestError("error.notLinked");
    if (home.connection !== "online") throw new HomeError("offline", "Home Assistant is not connected");
    const entity = home.state(row.entity);
    if (!entity) throw new RequestError("error.entityGone");
    if (!hasHistory(entity)) throw new RequestError("error.cannot");
    return ok(await readHistory(home, entity, period));
  });
}
