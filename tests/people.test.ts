import { expect, onTestFinished, test, vi } from "vitest";
import { property } from "../server/db/schema.ts";
import { connectHome } from "../server/ha/client.ts";
import { createLinks } from "../server/ha/links.ts";
import { createPeople } from "../server/ha/people.ts";
import type { FakeEntity } from "./fakeHome.ts";
import { fakeHome } from "./fakeHome.ts";
import { houseWithDevices, load, tempDir, writeModel } from "./fixtures.ts";

const PHONE = "device_tracker.anna_phone",
  WIFI = "device_tracker.anna_wifi";
const entities = (): Record<string, FakeEntity> => ({
  "person.anna": {
    state: "home",
    attributes: { friendly_name: "Anna", user_id: "anna", device_trackers: [PHONE], latitude: 41.9, longitude: 12.5 },
  },
  "person.bruno": {
    state: "Ufficio",
    attributes: { friendly_name: "Bruno", user_id: "bruno", device_trackers: ["device_tracker.bruno_phone"] },
  },
  "person.carla": { state: "unknown", attributes: { friendly_name: "Carla", user_id: null, device_trackers: [] } },
  [PHONE]: { state: "home", device: "phone", attributes: { friendly_name: "Telefono di Anna", source_type: "gps" } },
  "device_tracker.bruno_phone": { state: "Ufficio", attributes: { source_type: "gps" } },
  [WIFI]: {
    state: "home",
    attributes: { friendly_name: "anna-phone", source_type: "router", connected_to: "Ripetitore" },
  },
  "device_tracker.printer": {
    state: "not_home",
    attributes: { friendly_name: "stampante", source_type: "router", connected_to: "" },
  },
  "sensor.anna_area": { state: "unknown", device: "phone", attributes: { area_id: null, area_name: null } },
  // where the receiver is, not the phone
  "sensor.anna_distance": { state: "2.1", device: "phone", attributes: { area_id: "stanza", area_name: "Stanza" } },
  "light.lamp": { state: "on" },
});

async function setup() {
  const fake = await fakeHome({
      entities: entities(),
      areas: { stanza: { name: "Stanza" }, soffitta: { name: "Soffitta" } },
      devices: { phone: { name: "Telefono" } },
    }),
    home = connectHome({ url: fake.url, token: fake.token, log: { info() {}, warn() {}, error() {} }, retryEvery: 30 });
  onTestFinished(async () => {
    home.close();
    await fake.close();
  });
  const { db } = await load(tempDir(), writeModel(tempDir(), houseWithDevices())),
    people = createPeople(db, home, createLinks(db, home));
  await vi.waitFor(() => expect(home.entities().find((e) => e.id === PHONE)?.deviceId).toBe("phone"));
  const seen = (id: string, viewer: string | null) =>
    people.seenBy(viewer === null ? null : as(viewer)).find((p) => p.id === `person.${id}`);
  return { fake, home, db, people, seen };
}
const as = (user: string, admin = false) => ({ user, admin });
const area = (id: string, name: string) => [name, { area_id: id, area_name: name }] as const;
/** The TV stands for a repeater. */
const isAccessPoint = (db: Awaited<ReturnType<typeof setup>>["db"], value = "Ripetitore") =>
  db.insert(property).values({ elementId: "room/tv", position: 0, group: "Casa", name: "AccessPoint", value }).run();

test("everybody sees who is at home, as in Home Assistant, whoever is looking comes first", async () => {
  const { people } = await setup();
  const unsaid = { near: null, devices: null, hidden: false };
  expect(people.seenBy(as("bruno"))).toEqual([
    {
      id: "person.bruno",
      name: "Bruno",
      me: true,
      home: false, // and not in which other place
      hidden: false,
      near: null,
      devices: [{ entity: "device_tracker.bruno_phone", name: "device_tracker.bruno_phone", added: false }],
    },
    { id: "person.anna", name: "Anna", me: false, home: true, ...unsaid },
    { id: "person.carla", name: "Carla", me: false, home: null, ...unsaid },
  ]);
  expect(JSON.stringify(people.seenBy(null))).not.toMatch(/41\.9|latitude/);
});

test("the phone's access point tells roughly where: only to oneself, until it is shared", async () => {
  const { db, people, seen } = await setup();
  isAccessPoint(db);
  expect(seen("anna", "anna")!.near).toBeNull();
  people.addDevice("person.anna", WIFI);
  expect(seen("anna", "anna")!.near).toEqual({ kind: "wifi", element: "room/tv" });
  expect(seen("anna", "bruno")!.near).toBeNull();
  expect(seen("anna", null)!.near).toBeNull();
  people.setShare("anna", true);
  expect(seen("anna", "bruno")!.near).toEqual({ kind: "wifi", element: "room/tv" });
  expect(seen("anna", null)!.near).toBeNull(); // the others are those who signed in
  expect(people.sharedBy("anna")).toBe(true);
  people.setShare("anna", false);
  expect(seen("anna", "bruno")!.near).toBeNull();
});

test("a Bluetooth area on the same device tells the room, and wins over the Wi-Fi", async () => {
  const { fake, home, db, people, seen } = await setup();
  isAccessPoint(db);
  people.addDevice("person.anna", WIFI);
  fake.set("sensor.anna_area", ...area("stanza", "Stanza"));
  await vi.waitFor(() => expect(home.state("sensor.anna_area")?.state).toBe("Stanza"));
  expect(seen("anna", "anna")!.near).toEqual({ kind: "room", space: "room" });
  // an area that is no room of the house: what is known is still the access point
  fake.set("sensor.anna_area", ...area("soffitta", "Soffitta"));
  await vi.waitFor(() => expect(seen("anna", "anna")!.near).toEqual({ kind: "wifi", element: "room/tv" }));
});

test("away, nobody is in a room any more", async () => {
  const { fake, home, db, people, seen } = await setup();
  isAccessPoint(db);
  people.addDevice("person.anna", WIFI);
  fake.set("sensor.anna_area", ...area("stanza", "Stanza")); // the last one heard
  fake.set("person.anna", "not_home", { friendly_name: "Anna", user_id: "anna", device_trackers: [PHONE] });
  // the phone still on the Wi-Fi knows better than its GPS
  await vi.waitFor(() => expect(home.state("person.anna")?.state).toBe("not_home"));
  expect(seen("anna", "anna")).toMatchObject({ home: true });
  expect(seen("anna", "bruno")).toMatchObject({ home: false, near: null }); // what the app adds is not for the others
  fake.set(WIFI, "not_home", { source_type: "router", connected_to: "" });
  await vi.waitFor(() => expect(seen("anna", "anna")).toMatchObject({ home: false, near: null }));
  // a zone inside the one of the house
  fake.set("person.anna", "Giardino", { user_id: "anna", in_zones: ["zone.garden", "zone.home"] });
  await vi.waitFor(() => expect(seen("anna", "bruno")).toMatchObject({ home: true }));
});

test("the devices of a person: those of Home Assistant, and those added here, also when renamed", async () => {
  const { fake, home, people, seen } = await setup(),
    mine = () => seen("anna", "anna")!.devices!;
  expect(mine()).toEqual([{ entity: PHONE, name: "Telefono di Anna", added: false }]);
  people.addDevice("person.anna", WIFI);
  people.addDevice("person.anna", WIFI);
  people.addDevice("person.anna", PHONE); // it is already there
  expect(mine().map((d) => [d.entity, d.added])).toEqual([
    [PHONE, false],
    [WIFI, true],
  ]);
  fake.rename(WIFI, "device_tracker.new_name");
  await vi.waitFor(() => expect(home.entities().some((e) => e.id === "device_tracker.new_name")).toBe(true));
  await vi.waitFor(() => expect(mine()[1]!.entity).toBe("device_tracker.new_name"));
  people.removeDevice("person.anna", "device_tracker.new_name");
  expect(mine()).toHaveLength(1);
  expect(() => people.addDevice("person.anna", "light.lamp")).toThrow("error.entityGone");
  expect(() => people.addDevice("person.anna", "device_tracker.nobody")).toThrow("error.entityGone");
  expect(() => people.addDevice("person.carla", WIFI)).toThrow("error.personGone"); // without an account
});

test("a new phone takes the name of the old one: each stays with its person", async () => {
  const { fake, home, people, seen } = await setup(),
    theirs = (who: string) =>
      seen(who, who)!
        .devices!.filter((d) => d.added)
        .map((d) => d.entity),
    known = (entity: string) => vi.waitFor(() => expect(home.entities().some((e) => e.id === entity)).toBe(true));
  people.addDevice("person.anna", WIFI);
  fake.rename(WIFI, "device_tracker.old_phone");
  await vi.waitFor(() => expect(theirs("anna")).toEqual(["device_tracker.old_phone"]));
  fake.rename("device_tracker.printer", WIFI); // the name is free again
  await known(WIFI);
  expect(theirs("anna")).toEqual(["device_tracker.old_phone"]);
  people.addDevice("person.anna", WIFI);
  expect(theirs("anna")).toEqual([WIFI, "device_tracker.old_phone"]);
  people.removeDevice("person.anna", WIFI);
  people.addDevice("person.bruno", WIFI);
  fake.remove("device_tracker.old_phone"); // thrown away: Anna does not follow the phone of Bruno
  await vi.waitFor(() => expect(home.entities().some((e) => e.id === "device_tracker.old_phone")).toBe(false));
  expect([theirs("anna"), theirs("bruno")]).toEqual([["device_tracker.old_phone"], [WIFI]]);
});

test("who is hidden is seen only by who can change it, and by themselves", async () => {
  const { fake, home, people, seen } = await setup(),
    ids = (viewer: { user: string; admin: boolean } | null) => people.seenBy(viewer).map((p) => [p.name, p.hidden]);
  people.setHidden("person.carla", true);
  people.setHidden("person.carla", true);
  expect(ids(as("bruno"))).toEqual([
    ["Bruno", false],
    ["Anna", false],
  ]);
  expect(ids(as("anna", true))).toContainEqual(["Carla", true]);
  expect(ids(null)).toContainEqual(["Carla", true]); // nobody has to sign in: everybody can change everything
  people.setHidden("person.bruno", true);
  expect(seen("bruno", "bruno")).toMatchObject({ me: true, hidden: true });
  expect(seen("bruno", "anna")).toBeUndefined();
  people.setHidden("person.carla", false);
  expect(ids(as("anna"))).toContainEqual(["Carla", false]);

  // renamed in Home Assistant, where the person keeps their own id
  fake.set("person.carla", "unknown", { friendly_name: "Carla", id: "carla", device_trackers: [] });
  await vi.waitFor(() => expect(home.state("person.carla")?.attributes.id).toBe("carla"));
  people.setHidden("person.carla", true);
  fake.rename("person.carla", "person.system");
  await vi.waitFor(() => expect(home.entities().some((e) => e.id === "person.system")).toBe(true));
  expect(ids(as("anna"))).toEqual([["Anna", false]]);
  // Home Assistant starts again and at first only remembers that there was somebody
  fake.set("person.system", "unavailable", { friendly_name: "System", restored: true });
  await vi.waitFor(() => expect(home.state("person.system")?.attributes.restored).toBe(true));
  expect(people.seenBy(as("anna", true)).map((p) => p.name)).not.toContain("System");
  let told = 0;
  const stop = people.onChange(() => told++);
  fake.set("person.system", "home", { friendly_name: "System", id: "carla", restored: false });
  await vi.waitFor(() => expect(told).toBeGreaterThan(0)); // whoever comes back is announced
  stop();
  expect(() => people.setHidden("person.nobody", true)).toThrow("error.entityGone");
  expect(() => people.setHidden(PHONE, true)).toThrow("error.entityGone");
});

test("while Home Assistant is away, that is what is said", async () => {
  const { fake, home, people } = await setup();
  await fake.close();
  await vi.waitFor(() => expect(home.connection).not.toBe("online"));
  expect(() => people.addDevice("person.anna", WIFI)).toThrow("error.homeOffline");
  expect(() => people.setHidden("person.anna", true)).toThrow("error.homeOffline");
});

test("a phone belongs to one person only, and only administrators see whose it is", async () => {
  const { db, people, seen } = await setup();
  isAccessPoint(db);
  people.addDevice("person.anna", WIFI);
  expect(() => people.addDevice("person.bruno", WIFI)).toThrow("error.trackerTaken Anna");
  expect(() => people.addDevice("person.bruno", PHONE)).toThrow("error.trackerTaken Anna");
  expect(seen("anna", "bruno")!.devices).toBeNull();
  const forAdmin = people.seenBy(as("bruno", true)).find((p) => p.name === "Anna")!;
  expect(forAdmin.devices).toHaveLength(2);
  expect(forAdmin.near).toBeNull(); // also for them it is a choice of Anna's
});

test("looking for a phone among everything on the network that is still nobody's", async () => {
  const { people } = await setup();
  expect(people.search("").map((m) => [m.entity, m.suited])).toEqual([
    [WIFI, true],
    ["device_tracker.printer", false],
  ]);
  expect(people.search("ANNA").map((m) => m.entity)).toEqual([WIFI]);
  expect(people.accessPoints()).toEqual(["Ripetitore"]);
});

test("only what can move somebody is worth telling", async () => {
  const { fake, home, people } = await setup();
  people.seenBy(null);
  let told = 0;
  const stop = people.onChange(() => told++);
  fake.set("light.lamp", "off");
  await vi.waitFor(() => expect(home.state("light.lamp")?.state).toBe("off"));
  expect(told).toBe(0);
  fake.set("sensor.anna_area", ...area("stanza", "Stanza"));
  await vi.waitFor(() => expect(told).toBe(1));
  stop();
  people.setShare("anna", true);
  expect(told).toBe(1);
});
