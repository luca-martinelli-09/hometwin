import { expect, onTestFinished, test, vi } from "vitest";
import { connectHome } from "../server/ha/client.ts";
import { fakeHome } from "./fakeHome.ts";

type Setup = Parameters<typeof fakeHome>[0];
const LAMP = { state: "on", attributes: { friendly_name: "Lampada", supported_color_modes: ["onoff"] } };
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

async function connected(setup: Setup = {}, options = {}) {
  const home = await fakeHome({ entities: { "light.a": LAMP }, ...setup }),
    client = connectHome({ url: home.url, token: home.token, log, retryEvery: 30, ...options }),
    changes: (string[] | null)[] = [];
  client.onChange((c) => changes.push(c && [...c]));
  onTestFinished(async () => {
    client.close();
    await home.close();
  });
  return { home, client, changes };
}
const online = (client: ReturnType<typeof connectHome>) =>
  vi.waitFor(() => expect(client.connection).toBe("online"), 3000);

test("states arrive and follow the house", async () => {
  const { home, client, changes } = await connected();
  expect(client.connection).toBe("connecting");
  await online(client);
  expect(client.state("light.a")).toMatchObject({ state: "on", attributes: { friendly_name: "Lampada" } });
  changes.length = 0;
  home.set("light.a", "off");
  await vi.waitFor(() => expect(client.state("light.a")!.state).toBe("off"));
  expect(changes.filter(Boolean)).toEqual([["light.a"]]); // the names of the rooms arrive when they like, as null
  expect(client.state("light.none")).toBeUndefined();
});

test("a refused token is tried once", async () => {
  const { home, client } = await connected({}, { token: "wrong" });
  await vi.waitFor(() => expect(client.connection).toBe("refused"));
  await new Promise((r) => setTimeout(r, 200));
  expect(home.logins).toBe(1);
  await expect(client.call({ domain: "light", service: "turn_on", data: {} }, ["light.a"])).rejects.toMatchObject({
    reason: "offline",
  });
});

test("a server that is not there yet is awaited", async () => {
  const first = await fakeHome(),
    port = Number(new URL(first.url).port);
  await first.close();
  const client = connectHome({ url: first.url, token: first.token, log, retryEvery: 30 });
  await new Promise((r) => setTimeout(r, 100));
  expect(client.connection).toBe("connecting");
  const home = await fakeHome({ port, entities: { "light.a": LAMP } });
  onTestFinished(async () => {
    client.close();
    await home.close();
  });
  await online(client);
});

test("a dropped line comes back with fresh states, and commands wait for nobody", async () => {
  const { home, client, changes } = await connected();
  await online(client);
  changes.length = 0;
  home.down = true;
  home.drop();
  await vi.waitFor(() => expect(client.connection).toBe("connecting"));
  await expect(client.call({ domain: "light", service: "turn_off", data: {} }, ["light.a"])).rejects.toMatchObject({
    reason: "offline",
  });
  home.set("light.a", "off");
  home.down = false;
  await online(client);
  expect(client.state("light.a")!.state).toBe("off");
  expect(changes.filter((c) => c === null).length).toBeGreaterThanOrEqual(2); // gone, back
  expect(home.calls).toEqual([]);
});

test("a line that goes silent is noticed, even while connecting again", async () => {
  const { home, client } = await connected({}, { pingEvery: 40, pingTimeout: 40, connectTimeout: 100 });
  await online(client);
  home.mute = true;
  await vi.waitFor(() => expect(client.connection).toBe("connecting"));
  await new Promise((r) => setTimeout(r, 250)); // long enough to try again and find nobody
  home.mute = false;
  await online(client);
});

test("rooms come from the entity, its device or the device it belongs to; secrets stay out", async () => {
  const { client } = await connected({
    floors: { first: "Primo piano" },
    areas: { kitchen: { name: "Cucina", floor: "first" }, hall: { name: "Atrio" } },
    devices: { hub: { name: "Hub", area: "kitchen" }, plug: { name: "Ciabatta", parent: "hub" } },
    entities: {
      "switch.a": { state: "on", device: "plug", attributes: { friendly_name: "Presa 1" } },
      "switch.b": { state: "on", device: "plug", area: "hall" },
      "sensor.c": { state: "1", category: "diagnostic", hidden: true },
      "light.yaml": { state: "on", unregistered: true },
    },
  });
  await online(client);
  await vi.waitFor(() => expect(client.areas).toHaveLength(2));
  const entities = new Map(client.entities().map((e) => [e.id, e]));
  expect(entities.get("switch.a")).toEqual({
    id: "switch.a",
    registryId: "registry-switch.a",
    name: "Presa 1",
    area: "kitchen",
    device: "Ciabatta",
    deviceId: "plug",
    category: null,
    hidden: false,
  });
  expect(entities.get("switch.b")!.area).toBe("hall");
  expect(entities.get("sensor.c")).toMatchObject({ category: "diagnostic", hidden: true });
  expect(entities.get("light.yaml")).toMatchObject({ registryId: null, area: null });
  expect(client.areas).toContainEqual({ id: "kitchen", name: "Cucina", floor: "first" });
  expect(client.floors).toEqual([{ id: "first", name: "Primo piano" }]);
  expect(JSON.stringify(client.entities())).not.toContain("secret-code");
});

test("a renamed entity is found again by its registry id", async () => {
  const { home, client } = await connected();
  await online(client);
  await vi.waitFor(() => expect(client.entities()[0]!.registryId).toBe("registry-light.a"));
  home.rename("light.a", "light.b");
  await vi.waitFor(() =>
    expect(client.entities()).toEqual([expect.objectContaining({ id: "light.b", registryId: "registry-light.a" })]),
  );
});

test("commands: done, refused by the device, too slow", async () => {
  const { home, client } = await connected({}, { callTimeout: 60 });
  await online(client);
  const off = { domain: "light", service: "turn_off", data: {} };
  await client.call(off, ["light.a"]);
  expect(home.calls).toEqual([{ ...off, entities: ["light.a"] }]);
  await vi.waitFor(() => expect(client.state("light.a")!.state).toBe("off"));
  home.reject = "Device did not answer";
  await expect(client.call(off, ["light.a"])).rejects.toMatchObject({
    reason: "rejected",
    message: "Device did not answer",
  });
  home.slow = true;
  await client.call(off, ["light.a"]); // the answer will come from the states
  await expect(client.ask({ type: "history/history_during_period" })).rejects.toMatchObject({
    reason: "rejected", // it is there, only slow
    detail: "error.homeSlow",
  });
});

test("the camera's picture is shared, checked and never a page", async () => {
  const { home, client } = await connected({ entities: { "camera.a": { state: "idle" } } }, { pictureEvery: 50 });
  await online(client);
  const [one, two] = await Promise.all([client.picture("camera.a"), client.picture("camera.a")]);
  expect(one).toEqual({ type: "image/jpeg", body: home.camera.body, since: expect.any(Date) });
  expect(two).toBe(one);
  expect(home.pictures).toBe(1);
  await new Promise((r) => setTimeout(r, 60));
  expect((await client.picture("camera.a")).since).toBe(one.since); // the same picture again
  await new Promise((r) => setTimeout(r, 60));
  home.camera = { ...home.camera, body: Buffer.from([0xff, 0xd8, 0, 0xff, 0xd9]) };
  expect((await client.picture("camera.a")).since.getTime()).toBeGreaterThan(one.since.getTime());
  await new Promise((r) => setTimeout(r, 60));
  home.camera = { ...home.camera, type: "text/html" };
  await expect(client.picture("camera.a")).rejects.toThrow();
  await new Promise((r) => setTimeout(r, 60));
  home.camera = { ...home.camera, type: "image/jpeg", status: 500 };
  await expect(client.picture("camera.a")).rejects.toThrow();
});

test("big houses: megabytes in one message", async () => {
  const entities = Object.fromEntries(
    Array.from({ length: 6000 }, (_, i) => [
      `sensor.s${i}`,
      { state: String(i), attributes: { text: `${i} `.repeat(400) } },
    ]),
  );
  const { client } = await connected({ entities });
  await online(client);
  expect(client.state("sensor.s5999")!.state).toBe("5999");
  await vi.waitFor(() => expect(client.entities()[0]!.registryId).toBeTruthy(), 3000);
});
