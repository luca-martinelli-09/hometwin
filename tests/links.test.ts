import { eq } from "drizzle-orm";
import { expect, onTestFinished, test, vi } from "vitest";
import { element, haLink, plateModule } from "../server/db/schema.ts";
import { createEdits } from "../server/edits.ts";
import { connectHome } from "../server/ha/client.ts";
import { createLinks } from "../server/ha/links.ts";
import { createLive } from "../server/ha/live.ts";
import { createShortcuts } from "../server/shortcuts.ts";
import type { Live } from "../shared/devices.ts";
import { blankModule } from "../shared/edits.ts";
import { fakeHome } from "./fakeHome.ts";
import { houseWithDevices, load, tempDir, writeModel } from "./fixtures.ts";
import { inItalian } from "./inItalian.ts";

const DIMMER = {
  state: "off",
  attributes: { friendly_name: "Lampadario", supported_color_modes: ["brightness"], brightness: null },
};
async function setup(more: NonNullable<Parameters<typeof fakeHome>[0]>["entities"] = {}) {
  const home = await fakeHome({
    floors: { up: "Livello 3", down: "Cantina" },
    areas: { room: { name: "stanza", floor: "up" }, other: { name: "Altra", floor: "down" } },
    devices: { d1: { name: "Shelly", area: "room" }, d2: { name: "Shelly" } },
    entities: {
      "light.dimmer": { ...DIMMER, device: "d1" },
      "light.other": { state: "on", area: "other", attributes: { friendly_name: "Àltra luce" } },
      "switch.plug": { state: "on", device: "d1", attributes: { friendly_name: "Relè" } },
      "switch.gate": { state: "off", attributes: { friendly_name: "Apricancello" } },
      "sensor.power": { state: "12.5", device: "d1", attributes: { unit_of_measurement: "W" } },
      "sensor.signal": { state: "-60", device: "d1", category: "diagnostic" },
      "light.hidden": { state: "on", hidden: true },
      "automation.night": { state: "on" },
      ...more,
    },
  });
  const dataDir = tempDir(),
    { db } = await load(dataDir, writeModel(tempDir(), houseWithDevices())),
    client = connectHome({ url: home.url, token: home.token, log: { info() {}, warn() {}, error() {} } });
  const links = createLinks(db, client),
    shortcuts = createShortcuts(db, client, links),
    edits = createEdits(db),
    live = createLive(client, links, shortcuts, edits);
  onTestFinished(async () => {
    client.close();
    await home.close();
  });
  await vi.waitFor(() => {
    expect(client.connection).toBe("online");
    expect(client.areas).toHaveLength(2);
  });
  return { home, db, client, links, live, shortcuts, edits, dataDir };
}
const LAMP = { element: "room/lamp", module: null };

test("linking: one control for each element or socket, readings as many as needed", async () => {
  const { links, db } = await setup();
  links.add({ ...LAMP, entity: "light.other" });
  links.add({ ...LAMP, entity: "light.dimmer" }); // takes the place of the first
  links.add({ ...LAMP, entity: "sensor.power" });
  links.add({ ...LAMP, entity: "sensor.signal" });
  links.add({ element: "room/socket-01", module: 2, entity: "switch.plug" });
  expect(links.all().links).toEqual([
    expect.objectContaining({ ...LAMP, entity: "light.dimmer", role: "control", name: "Lampadario" }),
    expect.objectContaining({ ...LAMP, entity: "sensor.power", role: "reading" }),
    expect.objectContaining({ ...LAMP, entity: "sensor.signal", role: "reading" }),
    expect.objectContaining({ element: "room/socket-01", module: 2, entity: "switch.plug", place: "stanza, Shelly" }),
  ]);
  expect(db.select().from(haLink).all()[0]!.registryId).toBe("registry-light.dimmer");
  links.remove(links.all().links[0]!.id);
  expect(links.all().links.map((l) => l.entity)).toEqual(["sensor.power", "sensor.signal", "switch.plug"]);
});

const SOCKET = { element: "room/socket-01", module: 2 };
test("a power strip: the first device and the ones beside it, only on a socket", async () => {
  const { links, live } = await setup();
  const beside = (entity: string, where: typeof SOCKET | typeof LAMP = SOCKET) =>
    links.add({ ...where, entity, role: "plugged" });
  links.add({ ...SOCKET, entity: "switch.plug" });
  beside("light.dimmer");
  beside("light.dimmer"); // twice changes nothing
  beside("switch.plug"); // it is already the first one
  beside("sensor.power"); // a sensor only tells something, wherever it is added from
  const roles = () => links.all().links.map((l) => [l.entity, l.role]);
  expect(roles()).toEqual([
    ["switch.plug", "control"],
    ["light.dimmer", "plugged"],
    ["sensor.power", "reading"],
  ]);
  expect(() => beside("light.other", LAMP)).toThrow();
  expect(links.control({ ...SOCKET, plugged: "light.dimmer" })?.entity).toBe("light.dimmer");
  expect(links.control({ ...SOCKET, plugged: "switch.plug" })).toBeUndefined();
  expect(links.control(SOCKET)?.entity).toBe("switch.plug");
  const { devices } = live.now();
  expect(inItalian(devices)).toEqual({
    "room/socket-01#2": {
      own: { name: "Relè", kind: "switch" },
      control: expect.objectContaining({ on: true }),
      readings: [expect.objectContaining({ text: "12,5 W" })],
    },
    "room/socket-01#2@light.dimmer": {
      own: { name: "Lampadario", kind: "light" },
      control: expect.objectContaining({ on: false, text: "Spenta" }),
      readings: [],
    },
  });
  links.add({ ...SOCKET, entity: "light.dimmer" }); // the first one is replaced by one that was beside it
  expect(roles()).toEqual([
    ["light.dimmer", "control"],
    ["sensor.power", "reading"],
  ]);
  expect(live.now().devices["room/socket-01#2"]!.own).toBeUndefined(); // alone again: it has the name of the socket
});

test("in a power strip a meter goes with its own device, the others with the first one", async () => {
  const { home, links, live } = await setup({
    "light.other": { state: "on", device: "d2" },
    "sensor.other": { state: "8", device: "d2", attributes: { unit_of_measurement: "W" } },
    "sensor.alone": { state: "7", attributes: { unit_of_measurement: "W" } },
  });
  links.add({ ...SOCKET, entity: "switch.plug" });
  links.add({ ...SOCKET, entity: "light.other", role: "plugged" });
  for (const entity of ["sensor.power", "sensor.other", "sensor.alone"]) links.add({ ...SOCKET, entity });
  const readings = (devices = live.now().devices) =>
    Object.fromEntries(Object.entries(devices).map(([key, d]) => [key, d.readings.map((r) => r.name)]));
  expect(readings()).toEqual({
    "room/socket-01#2": ["sensor.power", "sensor.alone"],
    "room/socket-01#2@light.other": ["sensor.other"],
  });
  const heard: unknown[] = [];
  live.listen((_, l) => heard.push(readings(l.devices!)));
  home.set("sensor.other", "9");
  await vi.waitFor(() => expect(heard).toEqual([{ "room/socket-01#2@light.other": ["sensor.other"] }]));
});

test("a device of a power strip changes alone, and still asks when it moves the gate", async () => {
  const { home, links, live } = await setup();
  links.add({ element: "garden/gate", module: null, entity: "switch.gate" });
  links.add({ ...SOCKET, entity: "switch.plug" });
  links.add({ ...SOCKET, entity: "switch.gate", role: "plugged" });
  expect(live.now().devices["room/socket-01#2@switch.gate"]!.control!.confirm).toEqual(["power"]);
  const heard: string[][] = [];
  live.listen((_, l) => heard.push(Object.keys(l.devices!)));
  home.set("switch.plug", "off");
  await vi.waitFor(() => expect(heard).toEqual([["room/socket-01#2"]]));
  home.set("switch.gate", "on");
  await vi.waitFor(() => expect(heard[1]?.toSorted()).toEqual(["garden/gate", "room/socket-01#2@switch.gate"]));
});

test("links that make no sense are refused", async () => {
  const { links } = await setup();
  for (const [why, wrong] of Object.entries({
    "an element that is not there": { element: "room/ghost", module: null, entity: "light.dimmer" },
    "an entity that is not there": { ...LAMP, entity: "light.ghost" },
    "a blank module": { element: "room/socket-01", module: 1, entity: "switch.plug" },
    "a wall key": { element: "room/switch-01", module: 0, entity: "light.dimmer" },
    "a whole wall switch": { element: "room/switch-01", module: null, entity: "light.dimmer" },
  }))
    expect(() => links.add(wrong), why).toThrow();
  expect(links.all().links).toEqual([]);
});

test("rooms and floors follow the names until one is chosen", async () => {
  const { links } = await setup();
  expect(links.all()).toMatchObject({
    spaceAreas: { room: "room" },
    levelFloors: { 3: "up", 2: null, 1: null, 0: null },
    areas: [
      { id: "other", name: "Altra" },
      { id: "room", name: "stanza" },
    ],
  });
  links.setArea("room", "other");
  links.setFloor(1, "down");
  expect(links.all()).toMatchObject({ spaceAreas: { room: "other" }, levelFloors: { 1: "down" } });
  links.setArea("room", null);
  expect(links.all().spaceAreas).toEqual({ room: null });
});

test("search: suited and near first, by any word, without the clutter", async () => {
  const { links } = await setup();
  const found = (q: string, target = LAMP as { element: string; module: number | null }) =>
    links.search(target, q).map((e) => e.entity);
  expect(found("")).toEqual([
    "light.dimmer",
    "switch.plug",
    "light.other",
    "switch.gate",
    "sensor.power",
    "sensor.signal",
  ]);
  expect(found("ALTRA")).toEqual(["light.other"]);
  expect(found("shelly luce")).toEqual(["light.dimmer"]);
  expect(found("socket")).toEqual(found("presa")); // whatever the language of the page
  expect(found("sensor.po")).toEqual(["sensor.power"]);
  expect(found("", { element: "garden/gate", module: null }).slice(0, 2).toSorted()).toEqual([
    "switch.gate",
    "switch.plug",
  ]);
  links.add({ ...LAMP, entity: "light.dimmer" });
  expect(inItalian(links.search(LAMP, "lampadario")[0])).toEqual({
    entity: "light.dimmer",
    name: "Lampadario",
    place: "stanza, Shelly",
    text: "Spenta",
    suited: true,
    linkedTo: ["Plafoniera"],
  });
});

test("search for one kind: only sensors, or only what can be commanded", async () => {
  const { home, links } = await setup();
  home.set("sensor.air", "19", { device_class: "temperature", unit_of_measurement: "°C" });
  home.set("sensor.oven", "900", { device_class: "power", unit_of_measurement: "W" });
  await vi.waitFor(() => expect(links.search(LAMP, "sensor.oven")).toHaveLength(1));
  const found = (role?: "reading" | "plugged") =>
    links.search(SOCKET, "", role).map((e) => `${e.entity}${e.suited ? " +" : ""}`);
  // consumption first, and what belongs to the device already linked here before the rest
  expect(found("reading")).toEqual(["sensor.oven +", "sensor.power", "sensor.air", "sensor.signal"]);
  expect(found("plugged").toSorted()).toEqual(["light.dimmer +", "light.other +", "switch.gate +", "switch.plug +"]);
  links.add({ ...SOCKET, entity: "switch.plug" });
  home.set("sensor.power", "12", { device_class: "power", unit_of_measurement: "W" });
  await vi.waitFor(() => expect(found("reading").slice(0, 2)).toEqual(["sensor.power +", "sensor.oven +"]));
});

test("live: a whole picture first, then only what changes", async () => {
  const { home, links, live } = await setup();
  links.add({ ...LAMP, entity: "light.dimmer" });
  links.add({ ...LAMP, entity: "sensor.power" });
  links.add({ element: "garden/gate", module: null, entity: "switch.gate" });
  const heard: { kind: string; live: Partial<Live> }[] = [];
  live.listen((kind, l) => heard.push({ kind, live: l }));
  expect(inItalian(live.now())).toEqual({
    connection: "online",
    edition: expect.any(String),
    revision: 0,
    devices: {
      "room/lamp": {
        control: expect.objectContaining({ on: false, text: "Spenta" }),
        readings: [
          { id: expect.any(Number), name: "sensor.power", kind: null, text: "12,5 W", measures: [], chart: true },
        ],
      },
      "garden/gate": { control: expect.objectContaining({ confirm: ["power"] }), readings: [] },
    },
    shortcuts: [],
    weather: null,
  });
  home.set("light.dimmer", "on", { ...DIMMER.attributes, brightness: 128 });
  await vi.waitFor(() => expect(heard).toHaveLength(1));
  expect(heard[0]).toMatchObject({
    kind: "change",
    live: { devices: { "room/lamp": { control: { on: true, controls: [{}, { value: 50 }] } } } },
  });
  expect(Object.keys(heard[0]!.live.devices!)).toEqual(["room/lamp"]);
  home.set("light.other", "off"); // not linked: nobody needs to know
  links.add({ ...LAMP, entity: "light.other" });
  await vi.waitFor(() => expect(heard.at(-1)!.kind).toBe("snapshot"));
  expect(heard).toHaveLength(2);
});

test("live: the weather of the house, for as long as it is known", async () => {
  const { home, live } = await setup();
  const heard: { kind: string; live: Partial<Live> }[] = [];
  live.listen((kind, l) => heard.push({ kind, live: l }));
  home.set("weather.home", "rainy", { temperature: 7 });
  await vi.waitFor(() => expect(heard).toHaveLength(1));
  expect(heard[0]).toEqual({ kind: "change", live: { weather: expect.objectContaining({ name: "rain" }) } });
  expect(live.now().weather).toMatchObject({ name: "rain", temperature: 7 });
  home.set("weather.home", "unavailable", {});
  await vi.waitFor(() => expect(heard.at(-1)).toEqual({ kind: "change", live: { weather: null } }));
});

test("a renamed entity stays linked, one that is gone says so", async () => {
  const { home, links, live, db } = await setup();
  links.add({ ...LAMP, entity: "light.dimmer" });
  home.rename("light.dimmer", "light.living_room");
  await vi.waitFor(() => expect(db.select().from(haLink).get()!.entityId).toBe("light.living_room"));
  expect(live.now().devices["room/lamp"]!.control!.available).toBe(true);
  home.remove("light.living_room");
  await vi.waitFor(() =>
    expect(inItalian(live.now().devices["room/lamp"]!.control)).toMatchObject({
      available: false,
      text: "Al momento non risulta in Home Assistant",
    }),
  );
});

test("a sensor replaced by another with its name, two names swapped: the links follow and the pages hear", async () => {
  const { home, links, live } = await setup();
  links.add({ ...LAMP, entity: "sensor.power" });
  links.add({ ...LAMP, entity: "sensor.signal" });
  const names = () => links.all().links.map((l) => [l.id, l.entity]),
    [first, second] = names().map(([id]) => id);
  home.swap("sensor.power", "sensor.signal");
  await vi.waitFor(() =>
    expect(names()).toEqual([
      [first, "sensor.signal"],
      [second, "sensor.power"],
    ]),
  );
  home.remove("sensor.power");
  home.rename("sensor.signal", "sensor.power");
  await vi.waitFor(() => expect(names().map(([, entity]) => entity)).toEqual(["sensor.power"]));
  const heard: string[] = [];
  live.listen((kind) => heard.push(kind));
  home.down = true;
  home.drop();
  await vi.waitFor(() => expect(heard).toContain("snapshot"));
});

test("undoing a plate brings its link back with the name the entity has now", async () => {
  const { home, client, links, edits } = await setup();
  links.add({ ...SOCKET, entity: "switch.plug" });
  const modules = edits.read().items.find((i) => i.id === SOCKET.element)!.modules;
  edits.apply({ kind: "plate", element: SOCKET.element, modules: modules.with(2, blankModule("tv")) });
  expect(links.all().links).toEqual([]);
  home.rename("switch.plug", "switch.renamed");
  await vi.waitFor(() =>
    expect(client.entities().find((e) => e.id === "switch.renamed")?.registryId).toBe("registry-switch.plug"),
  );
  edits.undo(edits.read().changes[0]!.id);
  expect(links.all().links).toMatchObject([{ ...SOCKET, entity: "switch.renamed" }]);
});

test("a restored copy with old names follows the renames at once", async () => {
  const { home, links, live, db } = await setup();
  links.add({ ...LAMP, entity: "light.dimmer" });
  home.rename("light.dimmer", "light.living_room");
  await vi.waitFor(() => expect(links.all().links[0]!.entity).toBe("light.living_room"));
  db.update(haLink).set({ entityId: "light.dimmer" }).run(); // what an older copy says
  live.reload();
  expect(links.all().links[0]).toMatchObject({ entity: "light.living_room", name: "Lampadario" });
});

test("what must ask first also asks from another object, or from a group with it inside", async () => {
  const { home, links, live } = await setup();
  const asks = (key: string) => live.now().devices[key]!.control!.confirm;
  links.add({ element: "garden/gate", module: null, entity: "switch.gate" });
  links.add({ element: "room/tv", module: null, entity: "switch.gate" }); // the intercom's relay
  links.add({ element: "room/socket-01", module: 0, entity: "switch.plug" });
  expect([asks("garden/gate"), asks("room/tv"), asks("room/socket-01#0")]).toEqual([["power"], ["power"], []]);
  home.set("cover.garage", "closed", { supported_features: 3, device_class: "garage" });
  home.set("cover.all", "closed", { supported_features: 3, entity_id: ["cover.garage", "cover.shutter"] });
  home.set("cover.shutters", "closed", { supported_features: 3, entity_id: ["cover.shutter"] });
  await vi.waitFor(() => {
    links.add({ ...LAMP, entity: "cover.all" });
    links.add({ element: "garden/lamp", module: null, entity: "cover.shutters" });
  });
  expect([asks("room/lamp"), asks("garden/lamp")]).toEqual([["open"], []]); // closing it never surprises anybody
  // a group inside a group, and even one that holds itself
  home.set("cover.house", "closed", { supported_features: 3, entity_id: ["cover.all", "cover.house"] });
  await vi.waitFor(() => {
    links.add({ element: "garden/lamp", module: null, entity: "cover.house" });
  });
  expect(asks("garden/lamp")).toEqual(["open"]);
  // the gate is linked to a group: each of its leaves asks too, wherever it is linked
  home.set("switch.leaves", "off", { entity_id: ["switch.plug"] });
  await vi.waitFor(() => {
    links.add({ element: "garden/gate", module: null, entity: "switch.leaves" });
  });
  expect(asks("room/socket-01#0")).toEqual(["power"]);
});

test("when a device asks is chosen for it, wherever it is linked", async () => {
  const { home, links, live, db } = await setup();
  const asks = (key: string) => live.now().devices[key]!.control!.confirm,
    link = (entity: string) => links.all().links.find((l) => l.entity === entity)!;
  links.add({ element: "garden/gate", module: null, entity: "switch.gate" });
  links.add({ element: "room/tv", module: null, entity: "switch.gate" });
  links.add({ ...LAMP, entity: "switch.plug" });
  links.add({ ...LAMP, entity: "sensor.power" });
  expect(links.all().links.map((l) => [l.entity, l.ask])).toEqual([
    ["switch.plug", "never"],
    ["sensor.power", null],
    ["switch.gate", "always"],
    ["switch.gate", "always"],
  ]);
  let told = 0;
  links.onChange(() => told++);
  links.setAsk(link("switch.plug").id, "off");
  expect([asks("room/lamp"), told]).toEqual([["power"], 1]); // it is on
  // chosen from one of its objects, it holds for the others too, and for one linked later
  links.setAsk(link("switch.gate").id, "never");
  links.add({ ...SOCKET, entity: "switch.gate" });
  expect([asks("garden/gate"), asks("room/tv"), asks("room/socket-01#2")]).toEqual([[], [], []]);
  // a new name in Home Assistant is still the same device
  home.rename("switch.plug", "switch.renamed");
  await vi.waitFor(() => expect(link("switch.renamed")?.ask).toBe("off"));
  // what holds it inside asks too, and a choice of its own wins
  home.set("switch.group", "off", { entity_id: ["switch.renamed", "switch.gate"] });
  await vi.waitFor(() => links.add({ element: "garden/lamp", module: null, entity: "switch.group" }));
  expect(link("switch.group").ask).toBe("off");
  links.setAsk(link("switch.group").id, "never");
  expect(link("switch.group").ask).toBe("never");
  expect(() => links.setAsk(link("sensor.power").id, "always")).toThrow();
  expect(() => links.setAsk(999, "always")).toThrow();
  // another device in its place starts again from what is wired there
  links.add({ element: "garden/gate", module: null, entity: "light.other" });
  expect(link("light.other").ask).toBe("always");
  expect(
    db
      .select()
      .from(haLink)
      .all()
      .find((l) => l.entityId === "light.other")!.ask,
  ).toBeNull();
});

test("links belong to the app: a new model keeps them, a removed element hides them", async () => {
  const { links, live, dataDir, db } = await setup();
  links.add({ ...LAMP, entity: "light.dimmer" });
  links.setArea("room", "other");
  db.$client.close();
  const { db: later } = await load(dataDir, writeModel(tempDir(), houseWithDevices("0000000000000002")));
  expect(later.select().from(haLink).all()).toHaveLength(1);
  expect(later.$client.prepare("select ha_area_id from space").pluck().get()).toBe("other");
  expect(live).toBeTruthy();
});

test("a removed element disappears from the live devices", async () => {
  const { links, live, db } = await setup();
  links.add({ ...LAMP, entity: "light.dimmer" });
  db.update(element).set({ removedAt: new Date(), removedBy: "app" }).where(eq(element.id, "room/lamp")).run();
  expect(live.now().devices).toEqual({});
  expect(db.select().from(plateModule).all().length).toBeGreaterThan(0);
});
