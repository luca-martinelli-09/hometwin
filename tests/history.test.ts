import { expect, onTestFinished, test, vi } from "vitest";
import { buildApp } from "../server/app.ts";
import type { HomeAssistant, Question } from "../server/ha/client.ts";
import { connectHome } from "../server/ha/client.ts";
import { readHistory } from "../server/ha/history.ts";
import type { History, Link } from "../shared/devices.ts";
import { fakeHome } from "./fakeHome.ts";
import { houseWithDevices, load, tempDir, writeModel } from "./fixtures.ts";
import { inItalian } from "./inItalian.ts";

const HOUR = 3_600_000,
  SAME = { "sec-fetch-site": "same-origin" };
async function setup() {
  const sensor = (unit: string, more: object = {}) => ({
      state: "10",
      attributes: { unit_of_measurement: unit, ...more },
    }),
    fake = await fakeHome({
      entities: {
        "sensor.power": sensor("W", { device_class: "power", state_class: "measurement" }),
        "sensor.energy": sensor("kWh", { device_class: "energy", state_class: "total_increasing" }),
        "binary_sensor.door": { state: "on" },
        "switch.plug": { state: "on" },
      },
    }),
    client = connectHome({ url: fake.url, token: fake.token, log: { info() {}, warn() {}, error() {} } }),
    dataDir = tempDir(),
    { db } = await load(dataDir, writeModel(tempDir(), houseWithDevices())),
    app = buildApp({ db, dataDir, webDir: tempDir(), home: client });
  onTestFinished(async () => {
    await app.close();
    client.close();
    await fake.close();
  });
  await vi.waitFor(() => expect(client.connection).toBe("online"));
  const ids: Record<string, number> = {};
  for (const entity of ["sensor.power", "sensor.energy", "binary_sensor.door", "switch.plug"]) {
    const payload = { element: "room/lamp", module: null, entity },
      r = await app.inject({ method: "POST", url: "/api/links", headers: SAME, payload });
    ids[entity] = r.json().data.links.find((l: Link) => l.entity === entity).id;
  }
  const history = async (entity: string, period: string) => {
    const r = await app.inject({ url: `/api/history?link=${ids[entity] ?? entity}&period=${period}`, headers: SAME }),
      body = inItalian(r.json());
    return { status: r.statusCode, error: body.error, data: body.data as History };
  };
  return { fake, client, history };
}

test("a day: every value as it was said, with a hole where it said nothing", async () => {
  const { fake, history } = await setup(),
    now = Date.now() / 1000;
  fake.history = () => [
    { s: "5", lu: now - 2 * 86_400, a: {} }, // what it was when the day began
    { s: "120.5", lu: now - 7200 },
    { s: "unavailable", lu: now - 3600 },
    { s: "7", lu: now - 60 },
  ];
  const { status, data } = await history("sensor.power", "day");
  expect(status).toBe(200);
  expect(data).toMatchObject({ shape: "steps", unit: "W" });
  expect(data.to - data.from).toBe(24 * HOUR);
  expect(data.points.map((p) => p.value)).toEqual([5, 120.5, null, 7]);
  expect(data.points[0]!.at).toBe(data.from);
  expect(data.points[1]!.at).toBeCloseTo((now - 7200) * 1000, -1);
  expect(fake.asked).toMatchObject([
    {
      type: "history/history_during_period",
      entity_ids: ["sensor.power"],
      minimal_response: true,
      no_attributes: true,
    },
  ]);
});

test("a day with thousands of values: few leave, the peaks remain", async () => {
  const { fake, history } = await setup(),
    now = Date.now() / 1000;
  fake.history = () =>
    Array.from({ length: 8000 }, (_, i) => ({
      s: i === 5001 ? "2300" : i === 6002 ? "-4" : String(50 + (i % 7)),
      lu: now - 86_000 + i * 10,
    }));
  const { points } = (await history("sensor.power", "day")).data;
  expect(points.length).toBeLessThan(700);
  expect(points.length).toBeGreaterThan(200);
  expect(points.map((p) => p.value)).toEqual(expect.arrayContaining([2300, -4]));
  expect(points.map((p) => p.at)).toEqual(points.map((p) => p.at).toSorted((a, b) => a - b));
});

test("a week and a month come from the statistics; without them, from what is still kept", async () => {
  const { fake, history } = await setup(),
    start = Date.now() - 5 * HOUR;
  fake.statistics = () => [{ start, end: start + HOUR, mean: 20, min: 5, max: 90 }];
  expect((await history("sensor.power", "week")).data).toMatchObject({
    shape: "line",
    points: [{ at: start, value: 20, min: 5, max: 90 }],
  });
  await history("sensor.power", "month");
  expect(fake.asked).toMatchObject([
    { type: "recorder/statistics_during_period", period: "hour", types: ["mean", "min", "max"] },
    { period: "day" },
  ]);
  fake.statistics = () => [];
  fake.history = () => [{ s: "8", lu: start / 1000 }];
  expect((await history("sensor.power", "week")).data).toMatchObject({ shape: "steps", points: [{ value: 8 }] });
});

test("what is counted, such as energy: how much in each hour or day", async () => {
  const { fake, history } = await setup(),
    start = Date.now() - 5 * HOUR;
  fake.statistics = () => [
    { start, end: start + HOUR, change: 0.4 },
    { start: start + HOUR, end: start + 2 * HOUR, change: null },
    { start: start + 2 * HOUR, end: start + 3 * HOUR, change: 1.1 },
  ];
  const { data } = await history("sensor.energy", "day");
  expect(data).toMatchObject({ shape: "bars", unit: "kWh" });
  expect(data.points).toEqual([
    { at: start, value: 0.4 },
    { at: start + 2 * HOUR, value: 1.1 },
  ]);
  await history("sensor.energy", "week");
  expect(fake.asked).toMatchObject([{ period: "hour", types: ["change"] }, { period: "day" }]);
  fake.statistics = () => [];
  expect((await history("sensor.energy", "month")).data.points).toEqual([]);
});

test("the days are whole also in the weeks after the clocks change", async () => {
  const entity = { entity_id: "sensor.energy", state: "1", attributes: { state_class: "total_increasing" } },
    asked: string[] = [],
    home = { ask: async (m: Question) => asked.push(m.start_time as string) && {} } as unknown as HomeAssistant;
  onTestFinished(() => void vi.useRealTimers());
  for (const now of ["2026-04-04T00:30+02:00", "2026-10-30T23:30+01:00", "2026-12-24T12:00+01:00"]) {
    vi.useFakeTimers({ now: new Date(now), toFake: ["Date"] });
    await readHistory(home, entity, "week");
  }
  // six days before, at the same hour of the clock on the wall
  expect(asked.map((a) => Date.parse(a))).toEqual(
    ["2026-03-29T00:30+01:00", "2026-10-24T23:30+02:00", "2026-12-18T12:00+01:00"].map((a) => Date.parse(a)),
  );
});

test("only what is linked and measures something, only the periods that are there", async () => {
  const { fake, client, history } = await setup();
  for (const [entity, status] of [
    ["binary_sensor.door", 409],
    ["switch.plug", 409],
    ["9999", 409],
    ["sensor.power%3B", 400],
  ] as const)
    expect((await history(entity, "day")).status, entity).toBe(status);
  expect((await history("sensor.power", "century")).status).toBe(400);
  expect(fake.asked).toEqual([]);
  fake.history = () => [{ s: 5, lu: "yesterday" }]; // not what it should be
  expect((await history("sensor.power", "day")).status).toBe(409);
  fake.down = true;
  fake.drop();
  await vi.waitFor(() => expect(client.connection).toBe("connecting"));
  expect(await history("sensor.power", "day")).toMatchObject({
    status: 503,
    error: "Home Assistant non è raggiungibile.",
  });
});
