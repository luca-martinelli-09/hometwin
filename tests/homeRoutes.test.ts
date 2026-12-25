import type { AddressInfo } from "node:net";
import { expect, onTestFinished, test, vi } from "vitest";
import { buildApp } from "../server/app.ts";
import { haLink } from "../server/db/schema.ts";
import type { HomeAssistant } from "../server/ha/client.ts";
import { connectHome, NO_HOME } from "../server/ha/client.ts";
import type { Link, Live } from "../shared/devices.ts";
import type { FakeEntity } from "./fakeHome.ts";
import { fakeHome } from "./fakeHome.ts";
import { houseWithDevices, load, tempDir, writeModel } from "./fixtures.ts";
import { inItalian } from "./inItalian.ts";

const LOOK = { name: null, icon: null, shape: null };
const SAME = { "sec-fetch-site": "same-origin" };
const quiet = { info() {}, warn() {}, error() {} };
const ENTITIES: Record<string, FakeEntity> = {
  "light.lamp": {
    state: "off",
    attributes: { friendly_name: "Lampada", supported_color_modes: ["brightness"], brightness: null },
  },
  "switch.garden": { state: "off" },
  "switch.gate": { state: "off" },
  "scene.evening": {
    state: "unknown",
    attributes: { friendly_name: "Sera", entity_id: ["light.lamp"] },
    gives: { "light.lamp": "on" },
  },
  "scene.arrival": { state: "unknown", attributes: { friendly_name: "Arrivo", entity_id: ["switch.gate"] } },
  "camera.balcony": { state: "idle", attributes: { access_token: "camera-secret" } },
};

async function server(home: HomeAssistant) {
  const dataDir = tempDir(),
    { db } = await load(dataDir, writeModel(tempDir(), houseWithDevices())),
    app = buildApp({ db, dataDir, webDir: tempDir(), home });
  onTestFinished(() => app.close());
  const ask = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) => {
    const r = await app.inject({ method, url, headers: SAME, ...(payload && { payload }) });
    return { status: r.statusCode, body: inItalian(r.json()), text: r.body };
  };
  return { app, ask, db };
}
async function setup(entities = ENTITIES) {
  const fake = await fakeHome({ entities }),
    client = connectHome({ url: fake.url, token: fake.token, log: quiet, retryEvery: 30 });
  onTestFinished(async () => {
    client.close();
    await fake.close();
  });
  await vi.waitFor(() => expect(client.connection).toBe("online"));
  return { fake, client, ...(await server(client)) };
}
const target = (element: string, module: number | null = null) => ({ element, module });

test("link, command, unlink", async () => {
  const { fake, ask } = await setup();
  const linked = await ask("POST", "/api/links", { ...target("room/lamp"), entity: "light.lamp" });
  expect(linked.body.data.links).toEqual([expect.objectContaining({ element: "room/lamp", name: "Lampada" })]);
  const done = await ask("POST", "/api/command", { targets: [target("room/lamp")], kind: "brightness", value: 30 });
  expect(done).toMatchObject({ status: 200, body: { success: true } });
  expect(fake.calls).toEqual([
    { domain: "light", service: "turn_on", data: { brightness_pct: 30 }, entities: ["light.lamp"] },
  ]);
  const found = await ask("GET", "/api/entities?element=room%2Flamp&q=lampada");
  expect(found.body.data).toEqual([expect.objectContaining({ entity: "light.lamp", linkedTo: ["Plafoniera"] })]);
  const { id } = linked.body.data.links[0];
  expect((await ask("DELETE", `/api/links/${id}`)).body.data.links).toEqual([]);
  expect(
    (await ask("POST", "/api/command", { targets: [target("room/lamp")], kind: "power", value: true })).status,
  ).toBe(409);
});

test("a power strip: each device is commanded and chosen on its own", async () => {
  const { fake, app, ask, db } = await setup();
  const socket = target("room/socket-01", 2),
    lamp = { ...socket, plugged: "light.lamp" };
  await ask("POST", "/api/links", { ...socket, entity: "switch.garden" });
  const { body } = await ask("POST", "/api/links", { ...socket, entity: "light.lamp", role: "plugged" });
  expect(body.data.links.map((l: Link) => l.role)).toEqual(["control", "plugged"]);
  const power = (t: object) => ask("POST", "/api/command", { targets: [t], kind: "power", value: true });
  expect([await power(lamp), await power(socket)]).toMatchObject([{ status: 200 }, { status: 200 }]);
  expect(fake.calls.map((c) => c.entities)).toEqual([["light.lamp"], ["switch.garden"]]);
  expect(await power({ ...socket, plugged: "switch.gate" })).toMatchObject({ status: 409 }); // not linked here
  const wrong = { ...target("room/lamp"), entity: "switch.garden", role: "plugged" };
  expect(await ask("POST", "/api/links", wrong)).toMatchObject({
    status: 409,
    body: { error: "Più dispositivi insieme si collegano solo a una presa." },
  });
  expect((await ask("GET", "/api/entities?element=room%2Flamp&role=reading")).body.data).toEqual([]);
  expect((await ask("GET", "/api/entities?element=room%2Flamp&role=boss")).status).toBe(400);

  const chosen = { ...LOOK, kind: "element", ...lamp };
  expect(await ask("PUT", "/api/shortcuts", [chosen])).toMatchObject({ status: 200 });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { heard } = await events(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`),
    seen = () => (heard.at(-1)?.data as Live | undefined)?.shortcuts;
  await vi.waitFor(() => expect(seen()).toEqual([chosen]));
  fake.rename("light.lamp", "light.desk");
  await vi.waitFor(() => expect(seen()).toEqual([{ ...chosen, plugged: "light.desk" }]));
  const before = heard.length;
  fake.remake("light.desk");
  await vi.waitFor(() => expect(db.select().from(haLink).all().at(-1)!.registryId).toBe("made-again"));
  await vi.waitFor(() => expect(heard.length).toBeGreaterThan(before));
  expect(seen()).toEqual([{ ...chosen, plugged: "light.desk" }]);
  await ask("DELETE", `/api/links/${body.data.links[1].id}`);
  await vi.waitFor(() => expect(seen()).toEqual([]));
  expect(await ask("PUT", "/api/shortcuts", [chosen])).toMatchObject({ status: 409 });
});

test("many at once: what cannot be reached is skipped, each entity is asked once", async () => {
  const { fake, ask } = await setup({ ...ENTITIES, "switch.garden": { state: "unavailable" } });
  for (const [element, entity] of [
    ["room/lamp", "light.lamp"],
    ["garden/lamp", "switch.garden"],
    ["garden/gate", "switch.gate"],
  ])
    await ask("POST", "/api/links", { ...target(element!), entity });
  await ask("POST", "/api/links", { ...target("room/socket-01", 0), entity: "light.lamp" });
  const all = [target("room/lamp"), target("garden/lamp"), target("room/socket-01", 0), target("room/ghost")];
  expect((await ask("POST", "/api/command", { targets: all, kind: "power", value: false })).status).toBe(200);
  expect(fake.calls).toEqual([{ domain: "light", service: "turn_off", data: {}, entities: ["light.lamp"] }]);
  const alone = await ask("POST", "/api/command", { targets: [target("garden/lamp")], kind: "power", value: true });
  expect(alone).toMatchObject({ status: 409, body: { error: "Il dispositivo non è raggiungibile." } });
});

test("the gate opens only when confirmed", async () => {
  const { fake, ask } = await setup();
  await ask("POST", "/api/links", { ...target("garden/gate"), entity: "switch.gate" });
  const open = { targets: [target("garden/gate")], kind: "power", value: true };
  expect((await ask("POST", "/api/command", open)).status).toBe(428);
  // hidden among others it still counts
  await ask("POST", "/api/links", { ...target("room/lamp"), entity: "light.lamp" });
  const mixed = { ...open, targets: [target("room/lamp"), target("garden/gate")] };
  expect((await ask("POST", "/api/command", mixed)).status).toBe(428);
  expect(fake.calls).toEqual([]);
  expect((await ask("POST", "/api/command", { ...open, confirmed: true })).status).toBe(200);
  expect(fake.calls).toHaveLength(1);
});

test("a lamp that must ask is refused too, until somebody says otherwise", async () => {
  const { fake, ask } = await setup();
  const { body } = await ask("POST", "/api/links", { ...target("room/lamp"), entity: "light.lamp" }),
    path = `/api/links/${body.data.links[0].id}`,
    turn = { targets: [target("room/lamp")], kind: "power", value: true };
  expect((await ask("PUT", path, { ask: "always" })).body.data.links[0]).toMatchObject({ ask: "always" });
  expect((await ask("POST", "/api/command", turn)).status).toBe(428);
  expect((await ask("PUT", path, { ask: "sometimes" })).status).toBe(400);
  await ask("PUT", path, { ask: "never" });
  expect((await ask("POST", "/api/command", turn)).status).toBe(200);
  expect(fake.calls).toHaveLength(1);
});

test("requests that are not well made", async () => {
  const { fake, app, ask } = await setup();
  await ask("POST", "/api/links", { ...target("room/lamp"), entity: "light.lamp" });
  const targets = [target("room/lamp")];
  for (const wrong of [
    {},
    { targets, kind: "power" },
    { targets, kind: "power", value: "on" },
    { targets: [], kind: "power", value: true },
    { targets, kind: "call_service", value: "homeassistant.stop" },
    { targets: [{ element: "all", module: "x" }], kind: "power", value: true },
  ])
    expect((await ask("POST", "/api/command", wrong)).status, JSON.stringify(wrong)).toBe(400);
  const text = await app.inject({
    method: "POST",
    url: "/api/command",
    headers: { ...SAME, "content-type": "text/plain" },
    payload: JSON.stringify({ targets, kind: "power", value: true }),
  });
  expect(text.statusCode).toBe(400);
  expect((await ask("POST", "/api/links", { ...target("room/lamp"), entity: "light.ghost" })).status).toBe(409);
  expect(fake.calls).toEqual([]);
});

test("a device that says no, a house that is far away", async () => {
  const { fake, client, ask } = await setup();
  await ask("POST", "/api/links", { ...target("room/lamp"), entity: "light.lamp" });
  const on = { targets: [target("room/lamp")], kind: "power", value: true };
  fake.reject = "Timeout talking to device";
  expect(await ask("POST", "/api/command", on)).toMatchObject({
    status: 409, // not 502: Cloudflare would put its own page in place of the reason
    body: { error: "Home Assistant non è riuscito a farlo: Timeout talking to device" },
  });
  fake.cut = true;
  expect(await ask("POST", "/api/command", on)).toMatchObject({
    status: 503,
    body: { error: expect.stringContaining("durante il comando: controlla prima di riprovare") },
  });
  fake.cut = false;
  fake.down = true;
  fake.drop();
  await vi.waitFor(() => expect(client.connection).toBe("connecting"));
  expect(await ask("POST", "/api/command", on)).toMatchObject({
    status: 503,
    body: { error: "Home Assistant non è raggiungibile." },
  });
});

test("the camera: only the linked one, never kept", async () => {
  const { fake, app, ask } = await setup();
  const url = "/api/camera?element=room%2Ftv";
  expect((await ask("GET", url)).status).toBe(404);
  await ask("POST", "/api/links", { ...target("room/tv"), entity: "light.lamp" });
  expect((await ask("GET", url)).status).toBe(404); // a lamp takes no pictures
  await ask("POST", "/api/links", { ...target("room/tv"), entity: "camera.balcony" });
  const r = await app.inject({ url, headers: SAME });
  expect(r.headers).toMatchObject({
    "content-type": "image/jpeg",
    "cache-control": "no-store",
    "last-modified": expect.stringContaining("GMT"),
  });
  expect(r.rawPayload.equals(fake.camera.body)).toBe(true);
  fake.camera = { ...fake.camera, status: 500 };
  await vi.waitFor(
    async () =>
      expect(await ask("GET", url)).toMatchObject({
        status: 409,
        body: { error: "Home Assistant non è riuscito a farlo: la telecamera non dà un'immagine." },
      }),
    { timeout: 6000, interval: 500 },
  );
}, 10_000);

/** Reads a stream of events as the page does. */
async function events(url: string) {
  const stop = new AbortController(),
    r = await fetch(`${url}/api/events`, { headers: SAME, signal: stop.signal }),
    heard: { event: string; data: unknown }[] = [];
  onTestFinished(() => stop.abort());
  (async () => {
    let text = "";
    for await (const chunk of r.body!.pipeThrough(new TextDecoderStream())) {
      text += chunk;
      const parts = text.split("\n\n");
      text = parts.pop()!;
      for (const p of parts) {
        const field = (name: string) => p.match(new RegExp(`^${name}: (.*)$`, "m"))?.[1];
        const event = field("event")!;
        if (event !== "people") heard.push({ event, data: inItalian(JSON.parse(field("data")!)) }); // see login.test.ts
      }
    }
  })().catch(() => {});
  return { r, heard, stop };
}

test("events: a snapshot at once, then the changes, and no secrets", async () => {
  const { fake, app, ask } = await setup();
  await ask("POST", "/api/links", { ...target("room/lamp"), entity: "light.lamp" });
  await ask("POST", "/api/links", { ...target("room/tv"), entity: "camera.balcony" });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { r, heard } = await events(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`);
  expect(Object.fromEntries(r.headers)).toMatchObject({
    "content-type": "text/event-stream",
    "cache-control": "no-cache, no-transform",
    "x-content-type-options": "nosniff",
  });
  await vi.waitFor(() => expect(heard).toHaveLength(1));
  const first = heard[0] as { event: string; data: Live };
  expect(first).toMatchObject({ event: "snapshot", data: { connection: "online" } });
  expect(Object.keys(first.data.devices).toSorted()).toEqual(["room/lamp", "room/tv"]);
  fake.set("light.lamp", "on", { supported_color_modes: ["brightness"], brightness: 255 });
  await vi.waitFor(() => expect(heard).toHaveLength(2));
  expect(heard[1]).toMatchObject({ event: "change", data: { devices: { "room/lamp": { control: { on: true } } } } });
  fake.down = true;
  fake.drop();
  await vi.waitFor(() =>
    expect(heard.at(-1)).toMatchObject({
      event: "snapshot",
      data: {
        connection: "connecting",
        devices: { "room/lamp": { control: { available: false, text: "In attesa di Home Assistant" } } },
      },
    }),
  );
  expect(JSON.stringify(heard)).not.toMatch(/secret|test-token|light\.lamp/);
});

test("nobody listens without reading", async () => {
  const { app } = await setup();
  for (const url of ["/api/events", "/api/camera", "/api/export"])
    expect((await app.inject({ method: "HEAD", url, headers: SAME })).statusCode).toBe(404);
});

test("closing the server does not wait for who is watching", async () => {
  const { app } = await setup();
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { heard } = await events(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`);
  await vi.waitFor(() => expect(heard).toHaveLength(1));
  const start = Date.now();
  await app.close();
  expect(Date.now() - start).toBeLessThan(1000);
});

test("without Home Assistant everything else works", async () => {
  const { app, ask } = await server(NO_HOME);
  expect((await ask("GET", "/api/links")).body.data).toMatchObject({
    links: [],
    areas: [],
    spaceAreas: { room: null },
  });
  expect((await ask("GET", "/api/entities?element=room%2Flamp&q=")).body.data).toEqual([]);
  expect(
    await ask("POST", "/api/command", { targets: [target("room/lamp")], kind: "power", value: true }),
  ).toMatchObject({ status: 503, body: { error: "Home Assistant non è collegato all'app." } });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { heard } = await events(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`);
  await vi.waitFor(() =>
    expect(heard).toEqual([
      {
        event: "snapshot",
        data: {
          connection: "off",
          devices: {},
          edition: expect.any(String),
          revision: 0,
          shortcuts: [],
          weather: null,
        },
      },
    ]),
  );
});

test("rooms, floors and what can be linked", async () => {
  const { ask } = await setup();
  expect((await ask("PUT", "/api/areas", { space: "room", area: null })).status).toBe(200);
  expect((await ask("PUT", "/api/areas", { level: 3, floor: null })).status).toBe(200);
  expect((await ask("PUT", "/api/areas", { space: "room" })).status).toBe(400);
  const { devices } = (await ask("GET", "/api/house")).body.data;
  expect(devices).toContainEqual({
    id: "room/socket-01",
    space: "room",
    name: "Presa doppia",
    ifcClass: "IfcOutlet",
    ifcType: "POWEROUTLET",
    sockets: [0, 2],
  });
  const ids = devices.map((d: { id: string }) => d.id);
  expect(ids).toEqual(expect.arrayContaining(["room/tv", "garden/gate"]));
  expect(ids).not.toEqual(expect.arrayContaining(["room/lamp"]));
  expect(ids).not.toEqual(expect.arrayContaining(["room/switch-01"])); // keys only
});

test("quick accesses: kept in order, with the scenes chosen", async () => {
  const { fake, app, ask } = await setup();
  expect((await ask("GET", "/api/scenes")).body.data).toEqual([
    { entity: "scene.arrival", name: "Arrivo", place: "", available: true, asks: false },
    { entity: "scene.evening", name: "Sera", place: "", available: true, asks: false },
  ]);
  const start = (entity: string, confirmed?: boolean) => ask("POST", "/api/scene", { entity, confirmed });
  expect(await start("scene.evening")).toMatchObject({ status: 409 }); // not chosen
  await ask("POST", "/api/links", { ...target("garden/gate"), entity: "switch.gate" });
  const list = [
    { ...LOOK, kind: "scene", entity: "scene.evening", name: " Buonasera ", icon: "moon", shape: "heart" },
    { ...LOOK, kind: "space", space: "room" },
    { ...LOOK, kind: "element", element: "room/socket-01", module: 2 },
    { ...LOOK, kind: "scene", entity: "scene.arrival" },
  ];
  expect(await ask("PUT", "/api/shortcuts", list)).toMatchObject({ status: 200 });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { heard } = await events(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`);
  const seen = () => (heard.at(-1)?.data as Live | undefined)?.shortcuts;
  await vi.waitFor(() =>
    expect(seen()).toEqual([
      {
        ...LOOK,
        kind: "scene",
        entity: "scene.evening",
        name: "Buonasera",
        icon: "moon",
        shape: "heart",
        scene: expect.objectContaining({ name: "Sera", asks: false }),
      },
      list[1],
      list[2],
      expect.objectContaining({ scene: expect.objectContaining({ name: "Arrivo", asks: true }) }),
    ]),
  );
  expect(await start("scene.evening")).toMatchObject({ status: 200 });
  expect(fake.calls).toEqual([{ domain: "scene", service: "turn_on", data: {}, entities: ["scene.evening"] }]);
  expect(await start("scene.arrival")).toMatchObject({ status: 428 }); // it opens the gate
  expect(await start("scene.arrival", true)).toMatchObject({ status: 200 });
  fake.rename("scene.evening", "scene.night");
  await vi.waitFor(() => expect(seen()?.[0]).toMatchObject({ entity: "scene.night", name: "Buonasera" }));
  expect(await ask("PUT", "/api/shortcuts", [list[1]])).toMatchObject({ status: 200 });
  await vi.waitFor(() => expect(seen()).toEqual([list[1]]));
});

test("scenes: open pages learn that one changed, and what is not known asks first", async () => {
  const { fake, app, ask } = await setup({
    ...ENTITIES,
    "scene.hue": { state: "unknown", attributes: { friendly_name: "Del ponte" } }, // it does not say what it moves
  });
  await ask("POST", "/api/links", { ...target("garden/gate"), entity: "switch.gate" });
  await ask(
    "PUT",
    "/api/shortcuts",
    ["scene.evening", "scene.hue"].map((entity) => ({ ...LOOK, kind: "scene", entity })),
  );
  const start = (entity: string) => ask("POST", "/api/scene", { entity });
  expect(await start("scene.hue")).toMatchObject({ status: 428 });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { heard } = await events(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`),
    evening = () => (heard.at(-1)?.data as Live | undefined)?.shortcuts?.[0]?.scene;
  await vi.waitFor(() => expect(evening()).toMatchObject({ available: true, asks: false }));
  fake.set("scene.evening", "unavailable");
  await vi.waitFor(() => expect(evening()).toMatchObject({ available: false }));
  fake.calls.length = 0;
  expect(await start("scene.evening")).toMatchObject({ status: 409 });
  expect(fake.calls).toEqual([]);
  fake.set("scene.evening", "unknown", { entity_id: ["light.lamp", "switch.gate"] }); // now it opens the gate too
  await vi.waitFor(() => expect(evening()).toMatchObject({ available: true, asks: true }));
});

test("quick accesses that make no sense leave the others as they were", async () => {
  const { ask, client } = await setup(),
    room = { ...LOOK, kind: "space", space: "room" };
  await ask("PUT", "/api/shortcuts", [room, { ...LOOK, kind: "scene", entity: "scene.evening" }]);
  for (const [status, wrong] of [
    [409, { ...room, space: "attic" }],
    [409, { ...LOOK, kind: "element", element: "room/nothing", module: null }],
    [409, { ...LOOK, kind: "scene", entity: "scene.unheard" }],
    [400, { ...LOOK, kind: "scene", entity: "light.lamp" }],
    [400, { ...room, icon: "skull" }],
    [400, { ...room, shape: "url(x)" }],
  ] as const)
    expect(await ask("PUT", "/api/shortcuts", [room, wrong]), JSON.stringify(wrong)).toMatchObject({ status });
  // while Home Assistant is away the ones already chosen can be moved
  client.close();
  const kept = [{ ...LOOK, kind: "scene", entity: "scene.evening" }, room];
  expect(await ask("PUT", "/api/shortcuts", kept)).toMatchObject({ status: 200 });
});

test("the video: only of a linked camera, only its files, and its address stays here", async () => {
  const { fake, app, ask } = await setup(),
    get = (url: string) => app.inject({ url, headers: SAME });
  const VIDEO = "/api/video/room/tv/-";
  expect((await get(`${VIDEO}/master_playlist.m3u8`)).statusCode).toBe(404);
  await ask("POST", "/api/links", { ...target("room/tv"), entity: "camera.balcony" });
  expect((await get(`${VIDEO}/playlist.m3u8`)).statusCode).toBe(404); // nobody started it
  const master = await get(`${VIDEO}/master_playlist.m3u8`);
  expect([master.statusCode, master.headers["content-type"], master.headers["cache-control"]]).toEqual([
    200,
    "application/vnd.apple.mpegurl",
    "no-store",
  ]);
  const list = await get(`${VIDEO}/playlist.m3u8?_HLS_msn=3&_HLS_part=1`);
  expect(master.body + list.body).not.toMatch(/secret|http/);
  expect(fake.watched).toEqual(["master_playlist.m3u8", "playlist.m3u8?_HLS_msn=3&_HLS_part=1"]);
  expect((await get(`${VIDEO}/segment/0.m4s`)).rawPayload.length).toBeGreaterThan(5000);
  for (const wrong of [
    `${VIDEO}/..%2F..%2F..%2Fapi%2Fconfig`,
    `${VIDEO}/segment/0.m4s%3Fx`,
    `${VIDEO}/../../states`,
    "/api/video/room/lamp/-/master_playlist.m3u8",
  ])
    expect((await get(wrong)).statusCode, wrong).toBe(404);
  expect((await get(`${VIDEO}/playlist.m3u8?_HLS_msn=../x`)).statusCode).toBe(400);
  fake.video = "another"; // Home Assistant restarted: the old address is gone, the page starts again
  expect((await get(`${VIDEO}/playlist.m3u8`)).statusCode).toBe(404);
  expect((await get(`${VIDEO}/master_playlist.m3u8`)).statusCode).toBe(200);
  fake.video = null;
  expect(await ask("GET", `${VIDEO}/master_playlist.m3u8`)).toMatchObject({
    status: 409,
    body: { error: "Home Assistant non è riuscito a farlo: la telecamera non dà un video." },
  });
});

test("a change made by hand reaches whoever is watching, and can be undone", async () => {
  const { app, ask } = await server(NO_HOME);
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { heard } = await events(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`);
  const edit = { kind: "describe", element: "room/lamp", name: "Lampadario" };
  expect(await ask("POST", "/api/edits", edit)).toMatchObject({ status: 200, body: { data: "room/lamp" } });
  await vi.waitFor(() => expect(heard.at(-1)).toMatchObject({ event: "snapshot", data: { revision: 1 } }));
  const { changes, revision } = (await ask("GET", "/api/edits")).body.data;
  expect([revision, changes[0]]).toMatchObject([1, { kind: "describe", element: "room/lamp", state: "done" }]);
  expect(await ask("POST", `/api/edits/${changes[0].id}/undo`)).toMatchObject({ status: 200 });
  expect(await ask("POST", `/api/edits/${changes[0].id}/undo`)).toMatchObject({ status: 409 });
  expect((await ask("GET", "/api/house")).body.data).toMatchObject({
    revision: 2,
    lights: [{ name: "Plafoniera" }, {}],
  });
  for (const wrong of [{ kind: "describe" }, { kind: "burn", element: "room/lamp" }, { ...edit, name: " " }])
    expect(await ask("POST", "/api/edits", wrong)).toMatchObject({ status: 400 });
});
