import { and, asc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Asking, EntityMatch, Link, LinkRole, Links, Target } from "../../shared/devices.ts";
import { opensHouse } from "../../shared/devices.ts";
import type { Db } from "../db/database.ts";
import { element, haLink, level, plateModule, productType, shortcut, space } from "../db/schema.ts";
import { RequestError } from "../reply.ts";
import type { Entity, HomeAssistant } from "./client.ts";
import { describeEntity, domainOf, isEntrance, isReading, membersOf, obeys } from "./deviceState.ts";

/** Which entities fit an element, by IFC class, or by class and type. */
const SUITED: Record<string, string[]> = {
  IfcLightFixture: ["light", "switch"],
  IfcOutlet: ["switch", "light"],
  IfcSwitchingDevice: ["switch", "light"], // the sockets of a mixed plate
  IfcDoor: ["cover", "lock", "switch", "binary_sensor"],
  IfcWindow: ["binary_sensor", "cover"],
  IfcShadingDevice: ["cover"],
  "IfcAudioVisualAppliance CAMERA": ["camera"],
  IfcAudioVisualAppliance: ["media_player", "switch"],
  IfcUnitaryControlElement: ["climate"],
  IfcSpaceHeater: ["climate", "switch"],
  IfcBoiler: ["climate", "switch", "sensor"],
  IfcCommunicationsAppliance: ["binary_sensor", "sensor", "switch"],
};
/** What can be linked besides the lamps; wall plates only when they have a socket. */
export const LINKABLE = [
  ...Object.keys(SUITED).filter((c) => !c.includes(" ") && c !== "IfcLightFixture"),
  "IfcElectricAppliance",
  "IfcElectricFlowStorageDevice",
  "IfcElectricDistributionBoard",
];
/** What was written down about an entity, when it has another name now, or another id; otherwise nothing. */
export function follower(all: Entity[]) {
  const byRegistry = new Map(all.flatMap((e) => (e.registryId ? [[e.registryId, e] as const] : []))),
    byEntity = new Map(all.map((e) => [e.id, e]));
  return <T extends { entityId: string; registryId: string | null }>(row: T): T[] => {
    const now = byRegistry.get(row.registryId ?? "") ?? byEntity.get(row.entityId);
    return !now?.registryId || (now.id === row.entityId && now.registryId === row.registryId)
      ? []
      : [{ ...row, entityId: now.id, registryId: now.registryId }];
  };
}

/** What asks first because of the object, until somebody chooses. */
const ASK: Record<string, Asking> = {
  "IfcElectricAppliance ELECTRICCOOKER": "on", // an oven must not start by a wrong touch
  "IfcCommunicationsAppliance COMPUTER": "off", // Home Assistant may be running on it, and it could not turn it on again
  "IfcCommunicationsAppliance ROUTER": "off",
};
export function askBefore(row: { ifcClass: string; ifcType: string; entity: string }): Asking | undefined {
  const isCover = domainOf(row.entity) === "cover";
  // a cover on a window is its shutter; on a door, closing it surprises nobody. Of a relay nobody knows which way it goes
  if (opensHouse(row)) return !isCover ? "always" : row.ifcClass === "IfcWindow" ? undefined : "on";
  return ASK[`${row.ifcClass} ${row.ifcType}`];
}
const APPLIANCE = ["switch", "sensor", "binary_sensor"];
export const suitedDomains = (ifcClass: string, ifcType: string) =>
  SUITED[`${ifcClass} ${ifcType}`] ?? SUITED[ifcClass] ?? APPLIANCE;

/** Which measures fit an element, by IFC class; anything may have a meter. */
const METER = ["power", "energy", "current", "voltage"];
const MEASURES: Record<string, string[]> = {
  IfcLightFixture: ["illuminance", "motion", "occupancy"],
  IfcDoor: ["door", "garage_door", "opening", "lock"],
  IfcWindow: ["window", "opening"],
  IfcSpaceHeater: ["temperature", "humidity"],
  IfcUnitaryControlElement: ["temperature", "humidity"],
  IfcBoiler: ["temperature", "pressure", "gas"],
  IfcCommunicationsAppliance: ["connectivity", "data_rate", "signal_strength"],
};
/** What can be plugged into a power strip. */
const PLUGGED = ["switch", "light", "media_player", "fan", "climate", "humidifier"];

/** What a person writes to look for a kind of device, in every language; the domain is already in its id. */
const KIND: Record<string, string> = {
  light: "luce lampada",
  switch: "presa relè interruttore socket outlet plug relay",
  cover: "tapparella portone cancello copertura shutter blind",
  climate: "termostato clima thermostat",
  lock: "serratura",
  camera: "telecamera",
  media_player: "televisore tv cassa audio television speaker",
  sensor: "sensore",
  binary_sensor: "sensore contatto",
  fan: "ventilatore",
};
/** They are not devices of the house. */
const LEFT_OUT = new Set(
  "automation script scene zone person device_tracker sun tag todo update event tts stt conversation assist_satellite ai_task wake_word notify persistent_notification calendar schedule timer counter image button input_button input_text input_datetime input_number input_select number select text".split(
    " ",
  ),
);
const MATCHES = 60;

export const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, "it");

export type HaLinks = ReturnType<typeof createLinks>;

export function createLinks(db: Db, home: HomeAssistant) {
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };

  /** What a command to it moves: itself and, for a group or a scene, everything inside at any depth. */
  const moved = (entity: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(entity)) return seen;
    seen.add(entity);
    for (const e of membersOf(home.state(entity))) moved(e, seen);
    return seen;
  };
  /** Links of the elements still in the house. */
  const linked = () =>
    db
      .select({
        id: haLink.id,
        element: haLink.elementId,
        module: plateModule.position,
        entity: haLink.entityId,
        registryId: haLink.registryId,
        role: haLink.role,
        chosen: haLink.ask,
        ifcClass: productType.ifcClass,
        ifcType: productType.ifcType,
        elementName: element.name,
      })
      .from(haLink)
      .innerJoin(element, eq(element.id, haLink.elementId))
      .innerJoin(productType, eq(productType.id, element.productTypeId))
      .leftJoin(plateModule, eq(plateModule.id, haLink.moduleId))
      .where(isNull(element.removedAt))
      .orderBy(asc(element.position), asc(plateModule.position), asc(haLink.role), asc(haLink.id))
      .all();
  /** What an entity asks before it moves, whatever it is linked to: what was chosen for it, or what is wired to it. */
  function asker(found: ReturnType<typeof linked>) {
    // the relay of the gate asks first from the intercom too, and so does a group with the garage door inside
    const asks = new Map<string, Asking[]>(),
      chosen = new Map(found.flatMap((r) => (r.chosen ? [[r.entity, r.chosen] as const] : [])));
    for (const row of found) {
      const ask = askBefore(row);
      if (ask) for (const e of moved(row.entity)) asks.set(e, [...(asks.get(e) ?? []), ask]);
    }
    return (entity: string): Asking => {
      const all = new Set(
        [...moved(entity)]
          .flatMap((e): Asking[] => {
            const own = chosen.get(e);
            if (own) return [own];
            return isEntrance(home.state(e)) || domainOf(e) === "lock" ? ["on"] : (asks.get(e) ?? []);
          })
          .filter((a) => a !== "never"),
      );
      return chosen.get(entity) ?? (all.size > 1 ? "always" : ([...all][0] ?? "never"));
    };
  }
  /** With what is needed to describe them. */
  function rows() {
    const found = linked(),
      ask = asker(found);
    return found.map((row) => ({ ...row, ask: ask(row.entity) }));
  }

  /** What a command to a target moves. */
  const control = ({ element, module, plugged }: Target) =>
    rows().find(
      (r) =>
        r.element === element &&
        r.module === module &&
        (plugged ? r.role === "plugged" && r.entity === plugged : r.role === "control"),
    );

  /** Chosen by hand, or the one with the same name. */
  const matched = (chosen: string | null, name: string, options: { id: string; name: string }[]) =>
    chosen === null
      ? (options.find((o) => plain(o.name) === plain(name))?.id ?? null)
      : (options.find((o) => o.id === chosen)?.id ?? null);
  const spaceAreas = () =>
    db
      .select({ id: space.id, name: space.name, chosen: space.haAreaId })
      .from(space)
      .where(isNull(space.removedAt))
      .all()
      .map((s) => [s.id, matched(s.chosen, s.name, home.areas)] as const);
  const levelFloors = () =>
    db
      .select()
      .from(level)
      .all()
      .map((l) => [l.id, matched(l.haFloorId, l.name, home.floors)] as const);

  const placeOf = ({ area, device }: Entity) =>
    [home.areas.find((a) => a.id === area)?.name, device].filter(Boolean).join(", ");

  /** The element, and the socket when one is given. */
  function find({ element: id, module }: Target) {
    const e = db
      .select({
        id: element.id,
        spaceId: element.spaceId,
        ifcClass: productType.ifcClass,
        ifcType: productType.ifcType,
        level: space.levelId,
      })
      .from(element)
      .innerJoin(productType, eq(productType.id, element.productTypeId))
      .leftJoin(space, eq(space.id, element.spaceId))
      .where(and(eq(element.id, id), isNull(element.removedAt)))
      .get();
    if (!e) throw new RequestError("error.elementGone");
    if (module === null) {
      if (e.ifcClass === "IfcSwitchingDevice") throw new RequestError("error.keysNotLinked");
      return { ...e, moduleId: null };
    }
    const socket = db
      .select({ id: plateModule.id })
      .from(plateModule)
      .where(and(eq(plateModule.elementId, id), eq(plateModule.position, module), eq(plateModule.kind, "socket")))
      .get();
    if (!socket) throw new RequestError("error.socketGone");
    return { ...e, moduleId: socket.id };
  }

  /** A sensor is always a reading; anything else is what commands, unless it goes beside it in a power strip. */
  function add({ entity, role: wanted, ...target }: Target & { entity: string; role?: LinkRole }) {
    const { id, moduleId, ifcClass } = find(target),
      known = home.entities().find((e) => e.id === entity);
    if (!known) throw new RequestError("error.entityGone");
    const role = isReading(entity) ? "reading" : wanted === "plugged" ? "plugged" : "control",
      here = and(eq(haLink.elementId, id), moduleId === null ? isNull(haLink.moduleId) : eq(haLink.moduleId, moduleId));
    if (role === "plugged" && ifcClass !== "IfcOutlet" && moduleId === null) throw new RequestError("error.notSocket");
    db.transaction((tx) => {
      if (role === "control")
        tx.delete(haLink)
          .where(and(here, or(eq(haLink.role, "control"), eq(haLink.entityId, entity))))
          .run();
      const ask = tx.select().from(haLink).where(eq(haLink.entityId, entity)).get()?.ask;
      tx.insert(haLink)
        .values({ elementId: id, moduleId, entityId: entity, registryId: known.registryId, role, ask })
        .onConflictDoNothing() // it is already there
        .run();
    });
    changed();
  }

  function remove(id: number) {
    db.delete(haLink).where(eq(haLink.id, id)).run();
    changed();
  }

  /** Chosen for the device: it holds wherever it is linked. */
  function setAsk(id: number, ask: Asking) {
    const link = db.select().from(haLink).where(eq(haLink.id, id)).get();
    if (!link || !obeys(link.entityId)) throw new RequestError("error.notLinked");
    db.update(haLink).set({ ask }).where(eq(haLink.entityId, link.entityId)).run();
    changed();
  }

  /** Entities renamed in Home Assistant keep their link, and their quick access; one made again with the same name takes them over. */
  function followRenames() {
    const follow = follower(home.entities()),
      moved = db.select().from(haLink).all().flatMap(follow),
      // the scenes look for theirs by themselves
      shortcuts = db
        .select({
          position: shortcut.position,
          entityId: sql<string>`${shortcut.entityId}`,
          registryId: shortcut.registryId,
        })
        .from(shortcut)
        .where(and(eq(shortcut.kind, "element"), isNotNull(shortcut.entityId)))
        .all()
        .flatMap(follow);
    if (!moved.length && !shortcuts.length) return;
    // all out, then all in: two names may have been swapped, or two links may have become the same
    db.transaction((tx) => {
      for (const { id } of moved) tx.delete(haLink).where(eq(haLink.id, id)).run();
      for (const link of moved) tx.insert(haLink).values(link).onConflictDoNothing().run();
      for (const { position, ...now } of shortcuts)
        tx.update(shortcut).set(now).where(eq(shortcut.position, position)).run();
    });
  }

  function all(): Links {
    const entities = new Map(home.entities().map((e) => [e.id, e]));
    return {
      links: rows().map(({ id, element, module, entity, role, ask }): Link => {
        const e = entities.get(entity);
        return {
          ...{ id, element, module, entity, role, name: e?.name ?? null, place: e ? placeOf(e) : "" },
          ask: obeys(entity) ? ask : null,
        };
      }),
      areas: home.areas.map(({ id, name }) => ({ id, name })).sort(byName),
      floors: home.floors.toSorted(byName),
      spaceAreas: Object.fromEntries(spaceAreas()),
      levelFloors: Object.fromEntries(levelFloors()),
    };
  }

  /** Suited ones of the same area first, then of the same floor, then the rest. With a role, only what can have it. */
  function search(target: Target, text: string, role?: LinkRole): EntityMatch[] {
    const { ifcClass, ifcType, spaceId, level: levelId } = find(target),
      domains = new Set(role === "plugged" ? PLUGGED : suitedDomains(ifcClass, ifcType)),
      measures = new Set([...METER, ...(MEASURES[ifcClass] ?? [])]),
      suits = (id: string) =>
        role === "reading"
          ? measures.has(home.state(id)?.attributes.device_class as string)
          : domains.has(domainOf(id)),
      area = new Map(spaceAreas()).get(spaceId ?? ""),
      floor = new Map(levelFloors()).get(levelId ?? 0),
      floorOf = new Map(home.areas.map((a) => [a.id, a.floor])),
      words = plain(text).split(/\s+/),
      links = rows(),
      all = home.entities(),
      // the meter of a smart plug belongs to the same device
      linkedHere = role === "reading" ? control(target)?.entity : undefined,
      device = all.find((e) => e.id === linkedHere)?.deviceId;
    return all
      .filter((e) => !e.hidden && e.category !== "config" && !LEFT_OUT.has(domainOf(e.id)))
      .filter((e) => !role || (role === "reading") === isReading(e.id))
      .map((e) => {
        const domain = domainOf(e.id),
          place = placeOf(e),
          near = e.area && e.area === area ? 2 : e.area && floor && floorOf.get(e.area) === floor ? 1 : 0;
        return {
          ...e,
          place,
          suited: suits(e.id),
          rank: (suits(e.id) ? 8 : 0) + near * 2 - (e.category ? 4 : 0) + (device && device === e.deviceId ? 5 : 0),
          words: plain(`${e.name} ${e.id} ${place} ${KIND[domain] ?? ""}`),
        };
      })
      .filter((e) => words.every((w) => e.words.includes(w)))
      .sort((a, b) => b.rank - a.rank || byName(a, b))
      .slice(0, MATCHES)
      .map(({ id, name, place, suited }) => ({
        entity: id,
        name,
        place,
        text: describeEntity(home.state(id)).text,
        suited,
        linkedTo: links.filter((l) => l.entity === id).map((l) => l.elementName),
      }));
  }

  return {
    rows,
    find,
    asks: (entity: string) => asker(linked())(entity),
    all,
    search,
    add,
    remove,
    setAsk,
    followRenames,
    control,
    /** The room an area of Home Assistant is matched with. */
    spaceOf: (area: string) => spaceAreas().find(([, a]) => a === area)?.[0] ?? null,
    setArea(id: string, area: string | null) {
      db.update(space)
        .set({ haAreaId: area ?? "" })
        .where(eq(space.id, id))
        .run();
    },
    setFloor(id: number, floor: string | null) {
      db.update(level)
        .set({ haFloorId: floor ?? "" })
        .where(eq(level.id, id))
        .run();
    },
    onChange(listener: () => void) {
      listeners.add(listener);
    },
  };
}
