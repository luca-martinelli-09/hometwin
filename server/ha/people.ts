import { and, eq, isNull, or } from "drizzle-orm";
import type { EntityMatch } from "../../shared/devices.ts";
import { SHEET } from "../../shared/edits.ts";
import type { Person, PersonDevice } from "../../shared/people.ts";
import type { Db } from "../db/database.ts";
import { account, accountDevice, element, hiddenPerson, property } from "../db/schema.ts";
import { RequestError } from "../reply.ts";
import type { Entity, HomeAssistant } from "./client.ts";
import type { EntityState } from "./deviceState.ts";
import { domainOf } from "./deviceState.ts";
import type { HaLinks } from "./links.ts";
import { follower, plain } from "./links.ts";

const MATCHES = 60;
const text = (value: unknown) => (typeof value === "string" && value ? value : null);
const isTracker = (entity: string) => domainOf(entity) === "device_tracker";
/** Seen by the network or by Bluetooth, not by its own GPS: it knows better who is in the house. */
const isLocal = (tracker: EntityState | undefined) => tracker?.attributes.source_type !== "gps";
/** In a small zone inside the one of the house, such as the garden, the state has the name of that one. */
const isHome = (e: EntityState | undefined) =>
  e?.state === "home" || [e?.attributes.in_zones].flat().includes("zone.home");
/** Bermuda writes where a phone is on the sensor that has the name of the area; its others say where a receiver is. */
const areaOf = (e: EntityState | undefined) =>
  e && e.state === e.attributes.area_name ? text(e.attributes.area_id) : null;

/** A person, before deciding who may see what. */
interface Found {
  id: string;
  /** What does not change with the name of the entity. */
  key: string;
  name: string;
  user: string | null;
  /** As everybody sees them in Home Assistant. */
  told: boolean | null;
  home: boolean | null;
  near: Person["near"];
  devices: PersonDevice[];
}
/** Whoever is looking: without an account, null. */
type Looking = { user: string; admin: boolean } | null;
export type People = ReturnType<typeof createPeople>;

/** Who is at home, and where. The coordinates never leave this file. */
export function createPeople(db: Db, home: HomeAssistant, links: HaLinks) {
  const listeners = new Set<() => void>();
  let watched: ReadonlySet<string> = new Set();
  const changed = () => {
    for (const listener of listeners) listener();
  };

  home.onChange((entities) => {
    if (!entities) followRenames();
    if (!entities || [...entities].some((e) => watched.has(e) || domainOf(e) === "person")) changed();
  });

  /** All out, then all in: the name of an old phone may already be the one of the new. */
  function followRenames() {
    const all = db.select().from(accountDevice).all(),
      follow = follower(home.entities());
    if (!all.some((row) => follow(row).length)) return;
    db.transaction((tx) => {
      tx.delete(accountDevice).run();
      for (const row of all)
        tx.insert(accountDevice)
          .values(follow(row)[0] ?? row)
          .onConflictDoNothing()
          .run();
    });
  }
  /** The trackers of the person in Home Assistant, and those chosen here. */
  function trackersOf(user: string | null, person: EntityState | undefined, all: Entity[]) {
    const theirs = [person?.attributes.device_trackers].flat().filter((t) => typeof t === "string"),
      added = user === null ? [] : db.select().from(accountDevice).where(eq(accountDevice.accountId, user)).all(),
      names = new Map(all.map((e) => [e.id, e.name]));
    return [
      ...theirs.map((entity) => ({ entity, added: false })),
      ...added
        .map(({ entityId, registryId }) => all.find((e) => registryId && e.registryId === registryId)?.id ?? entityId)
        .filter((entity) => !theirs.includes(entity))
        .map((entity) => ({ entity, added: true })),
    ].map((t): PersonDevice => ({ ...t, name: names.get(t.entity) ?? t.entity }));
  }

  const accessPoint = (name: string) =>
    db
      .select({ id: element.id })
      .from(property)
      .innerJoin(element, eq(element.id, property.elementId))
      .where(
        and(
          eq(property.group, SHEET.accessPoint.group),
          eq(property.name, SHEET.accessPoint.name),
          eq(property.value, name),
          isNull(element.removedAt),
        ),
      )
      .get()?.id;

  function find(): Found[] {
    if (home.connection !== "online") return [];
    const all = home.entities(),
      device = new Map(all.map((e) => [e.id, e.deviceId])),
      watching = new Set<string>();
    const found = all
      // one that Home Assistant only remembers has lost its own id, by which it was hidden
      .filter((e) => domainOf(e.id) === "person" && !home.state(e.id)?.attributes.restored)
      .map((e): Found => {
        const state = home.state(e.id)!,
          user = text(state.attributes.user_id),
          devices = trackersOf(user, state, all),
          trackers = devices.map((t) => t.entity),
          phones = new Set(trackers.map((t) => device.get(t)).filter(Boolean)),
          sensors = all.filter((s) => s.deviceId && phones.has(s.deviceId) && domainOf(s.id) === "sensor");
        for (const id of [e.id, ...trackers, ...sensors.map((s) => s.id)]) watching.add(id);
        const states = trackers.map((t) => home.state(t)),
          told = ["unknown", "unavailable"].includes(state.state) ? null : isHome(state),
          isIn = told || states.some((t) => isLocal(t) && isHome(t)),
          rooms = sensors.map((s) => areaOf(home.state(s.id))),
          space = rooms.map((area) => area && links.spaceOf(area)).find(Boolean),
          points = states.filter(isHome).map((t) => text(t?.attributes.connected_to)),
          point = points.map((name) => name && accessPoint(name)).find(Boolean);
        return {
          id: e.id,
          key: text(state.attributes.id) ?? e.id,
          name: e.name,
          user,
          told,
          home: isIn || told,
          devices,
          near: !isIn ? null : space ? { kind: "room", space } : point ? { kind: "wifi", element: point } : null,
        };
      });
    watched = watching;
    return found;
  }

  const sharing = () =>
    new Set(
      db
        .select({ id: account.id })
        .from(account)
        .where(eq(account.share, true))
        .all()
        .map((a) => a.id),
    );
  /** Without an account, nobody is oneself. What the app adds to Home Assistant is for the others only when it is shared. */
  function seenBy(viewer: Looking): Person[] {
    const shared = sharing(),
      hidden = new Set(
        db
          .select()
          .from(hiddenPerson)
          .all()
          .map((p) => p.id),
      );
    return find()
      .map(({ id, key, name, user, told, home: isIn, near, devices }): Person => {
        const me = user !== null && user === viewer?.user,
          open = me || (viewer !== null && user !== null && shared.has(user));
        return {
          id,
          name,
          me,
          hidden: hidden.has(key),
          home: open ? isIn : told,
          near: open ? near : null,
          devices: user !== null && (me || viewer?.admin) ? devices : null,
        };
      })
      .filter((p) => !p.hidden || p.me || !viewer || viewer.admin)
      .sort((a, b) => Number(b.me) - Number(a.me) || a.name.localeCompare(b.name, "it"));
  }

  /** What is on the network now first: a phone in the hand is on. */
  function search(wanted: string): EntityMatch[] {
    const taken = new Set(find().flatMap((p) => p.devices.map((d) => d.entity))),
      words = plain(wanted).split(/\s+/);
    return home
      .entities()
      .filter((e) => isTracker(e.id) && !taken.has(e.id))
      .map((e) => {
        const state = home.state(e.id),
          point = text(state?.attributes.connected_to) ?? "";
        return { e, state, point, words: plain(`${e.name} ${e.id} ${e.device ?? ""} ${point}`) };
      })
      .filter((m) => words.every((w) => m.words.includes(w)))
      .map(
        ({ e, state, point }): EntityMatch => ({
          entity: e.id,
          name: e.name,
          place: point,
          text: { key: isHome(state) ? "person.home" : "person.away" },
          suited: isLocal(state) && isHome(state),
          linkedTo: [],
        }),
      )
      .sort((a, b) => Number(b.suited) - Number(a.suited) || a.name.localeCompare(b.name, "it"))
      .slice(0, MATCHES);
  }
  /** A person by the id of their entity: only with an account there is something to add to. */
  function userOf(person: string) {
    if (home.connection !== "online") throw new RequestError("error.homeOffline");
    const user = find().find((p) => p.id === person)?.user;
    if (!user) throw new RequestError("error.personGone");
    return user;
  }

  return {
    seenBy,
    search,
    sharedBy: (user: string) => sharing().has(user),
    /** The names the routers and repeaters give to themselves. */
    accessPoints: () =>
      [
        ...new Set(
          home
            .entities()
            .filter((e) => isTracker(e.id))
            .flatMap((e) => text(home.state(e.id)?.attributes.connected_to) ?? []),
        ),
      ].sort((a, b) => a.localeCompare(b, "it")),
    addDevice(person: string, entity: string) {
      const user = userOf(person),
        known = home.entities().find((e) => e.id === entity && isTracker(entity)),
        owner = find().find((p) => p.devices.some((d) => d.entity === entity));
      if (!known) throw new RequestError("error.entityGone");
      if (owner?.user === user) return;
      if (owner) throw new RequestError("error.trackerTaken", 409, { name: owner.name });
      db.insert(accountDevice).values({ accountId: user, entityId: entity, registryId: known.registryId }).run();
      changed();
    },
    removeDevice(person: string, entity: string) {
      const registryId = home.entities().find((e) => e.id === entity)?.registryId,
        it = eq(accountDevice.entityId, entity);
      db.delete(accountDevice)
        .where(
          and(
            eq(accountDevice.accountId, userOf(person)),
            registryId ? or(it, eq(accountDevice.registryId, registryId)) : it,
          ),
        )
        .run();
      changed();
    },
    setHidden(person: string, hidden: boolean) {
      if (home.connection !== "online") throw new RequestError("error.homeOffline");
      const id = find().find((p) => p.id === person)?.key;
      if (!id) throw new RequestError("error.entityGone");
      if (hidden) db.insert(hiddenPerson).values({ id }).onConflictDoNothing().run();
      else db.delete(hiddenPerson).where(eq(hiddenPerson.id, id)).run();
      changed();
    },
    setShare(user: string, share: boolean) {
      db.insert(account).values({ id: user, share }).onConflictDoUpdate({ target: account.id, set: { share } }).run();
      changed();
    },
    /** Somebody may have moved, or decided something. */
    onChange(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
