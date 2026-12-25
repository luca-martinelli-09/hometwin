import { and, asc, count, desc, eq, inArray, isNotNull, isNull, max } from "drizzle-orm";
import { z } from "zod";
import type { Standing } from "../shared/arrange.ts";
import { followersOf, isOn } from "../shared/arrange.ts";
import type { Arrangement, Change, Edit, ElementState, Item, PlateModule, Wall, Workshop } from "../shared/edits.ts";
import { LARGEST_PLATE, MODULE_KINDS } from "../shared/edits.ts";
import { ifcGuid } from "../shared/ifcGuid.ts";
import { carried, poseOf, samePose, settle } from "../shared/placement.ts";
import type { Db } from "./db/database.ts";
import { change, element, haLink, plateModule, productType, property, wall } from "./db/schema.ts";
import type { Tx } from "./objects.ts";
import { followSockets, kindsOf, objects, setModules, setPlacement, socketsOf, straightWalls } from "./objects.ts";
import { RequestError } from "./reply.ts";

const cm = z.number().min(-10_000).max(10_000);
const text = (longest: number) => z.string().trim().max(longest);
const id = z.string().min(1).max(200);
const onWall = z.object({ kind: z.literal("wall"), wall: id, s: cm, z: cm, offset: cm });
const anywhere = z.discriminatedUnion("kind", [
  onWall,
  z.object({ kind: z.literal("free"), x: cm, y: cm, z: cm, rotation: cm }),
]);
const plate = z
  .array(
    z
      .object({
        kind: z.enum(MODULE_KINDS),
        name: text(60),
        keyKind: z.enum(["switch", "button"]).nullable(),
        function: text(200),
        confirmed: z.boolean().nullable(),
        lights: z.array(id).max(100),
      })
      .refine((m) => (m.kind === "key") === (m.keyKind !== null)),
  )
  .min(1)
  .max(LARGEST_PLATE);
export const editRequest = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("describe"),
    element: id,
    name: text(100).min(1).optional(),
    note: text(4000).optional(),
    sheet: z
      .array(z.object({ group: text(60).min(1), name: text(60), value: text(500) }))
      .max(40)
      .optional(),
  }),
  z.object({ kind: z.literal("plate"), element: id, modules: plate }),
  z.object({ kind: z.literal("move"), element: id, placement: anywhere.nullable() }),
  z.object({ kind: z.literal("add"), space: id, name: text(100).min(1), placement: onWall, modules: plate }),
  z.object({ kind: z.enum(["remove", "restore", "hide", "show"]), element: id }),
]);

/** Kinds of the plates that the app draws: the model may not have one alike. */
const ADDED = {
  switch: { id: "added-switch", name: "Interruttore", ifcClass: "IfcSwitchingDevice", ifcType: "TOGGLESWITCH" },
  outlet: { id: "added-outlet", name: "Presa", ifcClass: "IfcOutlet", ifcType: "POWEROUTLET" },
  blank: { id: "added-blank-plate", name: "Placca cieca", ifcClass: "IfcJunctionBox", ifcType: "NOTDEFINED" },
};
const typeOf = (modules: PlateModule[]) =>
  modules.some((m) => m.kind === "key")
    ? ADDED.switch
    : modules.some((m) => m.kind !== "blank")
      ? ADDED.outlet
      : ADDED.blank;
const HISTORY = 100;

const same = (a: ElementState, b: ElementState | undefined) => {
  const plain = (s?: ElementState) => JSON.stringify({ ...s, links: undefined });
  return plain(a) === plain(b);
};
export type Edits = ReturnType<typeof createEdits>;

/** It only grows, and it is the same for whoever opens the same house. */
export const revisionOf = (db: Tx) => {
  const n = db
    .select({ made: count(), undone: count(change.undoneAt) })
    .from(change)
    .get()!;
  return n.made + n.undone;
};

/** What is written on each object. */
export const sheets = (db: Tx) =>
  new Map(
    [...Map.groupBy(db.select().from(property).orderBy(asc(property.position)).all(), (p) => p.elementId)].map(
      ([owner, fields]) => [owner, fields.map(({ group, name, value }) => ({ group, name, value }))],
    ),
  );
const toState = (o: ReturnType<typeof objects>[number], sheet: ElementState["sheet"] = []): ElementState => ({
  productType: o.type.id,
  name: o.e.name,
  note: o.e.note,
  sheet,
  placement: o.ours,
  modules: o.modules,
  ...(o.e.hidden && { hidden: true as const }),
  removed: o.e.removedAt !== null,
});

const standingOf = (all: ReturnType<typeof objects>) =>
  all.flatMap(({ e, type, size, pose, modules }): Standing[] =>
    e.removedAt || !size || !pose
      ? []
      : [{ id: e.id, supportedBy: e.supportedBy, size, pose, movable: type.movable, modules }],
  );

/** What the page draws in another way than the model. */
export function arrangementOf(db: Db): Arrangement {
  const all = objects(db).filter((o) => o.e.removedBy !== "model"),
    here = all.filter((o) => !o.e.removedAt),
    standing = standingOf(here),
    hidden = new Set(
      here.flatMap(({ e }) => (e.hidden ? [e.id, ...followersOf(e.id, standing).map((f) => f.id)] : [])),
    );
  return {
    moved: here.flatMap(({ e, redrawn, homePose, pose }) =>
      !redrawn && homePose && pose && !samePose(homePose, pose) ? [{ id: e.id, from: homePose, to: pose }] : [],
    ),
    gone: all.filter((o) => o.e.origin === "model" && (o.e.removedAt || o.redrawn)).map((o) => o.e.id),
    hidden: [...hidden],
    relight: all
      .filter(({ e }) => e.origin === "model" && e.absent !== (e.removedAt !== null || hidden.has(e.id)))
      .map((o) => o.e.id),
    plates: here.flatMap(({ e, redrawn, pose, size, modules }) =>
      redrawn && pose && size ? [{ id: e.id, space: e.spaceId, pose, size, kinds: modules.map((m) => m.kind) }] : [],
    ),
  };
}

/** Everything the owner changes by hand. Each change is kept with what was there before. */
export function createEdits(db: Db) {
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };

  function linksOf(tx: Tx, elementId: string): ElementState["links"] {
    return tx
      .select({
        place: plateModule.position,
        entity: haLink.entityId,
        registryId: haLink.registryId,
        role: haLink.role,
      })
      .from(haLink)
      .leftJoin(plateModule, eq(plateModule.id, haLink.moduleId))
      .where(eq(haLink.elementId, elementId))
      .orderBy(asc(haLink.id))
      .all();
  }
  /** Nothing for what the model no longer has. */
  const stateOf = (tx: Tx, elementId: string): ElementState | undefined => {
    const [o] = objects(tx, elementId);
    return o && o.e.removedBy !== "model" ? toState(o, sheets(tx).get(elementId)) : undefined;
  };

  function setState(tx: Tx, elementId: string, now: ElementState, s: ElementState) {
    const [first] = socketsOf(tx, elementId);
    tx.update(element)
      .set({
        name: s.name,
        note: s.note,
        productTypeId: s.productType,
        hidden: s.hidden === true,
        ...(s.removed !== now.removed &&
          (s.removed ? { removedAt: new Date(), removedBy: "app" as const } : { removedAt: null, removedBy: null })),
      })
      .where(eq(element.id, elementId))
      .run();
    tx.delete(property).where(eq(property.elementId, elementId)).run();
    if (s.sheet.length)
      tx.insert(property)
        .values(s.sheet.map((f, position) => ({ ...f, elementId, position })))
        .run();
    setPlacement(tx, elementId, s.placement);
    if (JSON.stringify(s.modules) !== JSON.stringify(now.modules)) setModules(tx, elementId, s.modules);
    const { homePose, pose } = objects(tx, elementId)[0]!;
    if (homePose && pose && samePose(homePose, pose)) setPlacement(tx, elementId, null); // a new model has it there
    if (!s.links) return;
    followSockets(tx, elementId, present(tx, elementId).type.ifcClass, first?.id);
    const sockets = new Map(socketsOf(tx, elementId).map((m) => [m.position, m.id])),
      // the sockets that were there all along keep the links they have now
      stayed = (place: number | null) =>
        place === null ? now.modules.some((m) => m.kind === "socket") : now.modules[place]?.kind === "socket";
    for (const { place, entity, registryId, role } of s.links.filter((l) => !stayed(l.place)))
      tx.insert(haLink)
        .values({
          elementId,
          moduleId: place === null ? null : sockets.get(place)!,
          entityId: entity,
          registryId,
          role,
        })
        .onConflictDoNothing()
        .run();
  }

  function present(tx: Tx, elementId: string) {
    const [o] = objects(tx, elementId);
    if (!o || o.e.removedAt) throw new RequestError("error.elementGone");
    return o;
  }
  const canMove = ({ e, type }: ReturnType<typeof present>) => {
    if (!type.movable && e.origin !== "app") throw new RequestError("error.notMovable");
  };
  function checkLights(tx: Tx, modules: PlateModule[]) {
    const wanted = [...new Set(modules.flatMap((m) => m.lights))],
      found = tx
        .select({ id: element.id })
        .from(element)
        .where(and(inArray(element.id, wanted), isNotNull(element.lumen)))
        .all();
    if (found.length !== wanted.length) throw new RequestError("error.elementGone");
  }
  function checkWall(tx: Tx, wallId: string, spaceId: string | null) {
    const w = tx
      .select()
      .from(wall)
      .where(and(eq(wall.id, wallId), isNull(wall.removedAt)))
      .get();
    if (!w || w.spaceId !== spaceId) throw new RequestError("error.wallGone");
  }
  const addType = (tx: Tx, type: ReturnType<typeof typeOf>) =>
    tx
      .insert(productType)
      .values({ ...type, movable: true })
      .onConflictDoNothing()
      .run();
  function setType(tx: Tx, elementId: string, modules: PlateModule[]) {
    const type = typeOf(modules);
    addType(tx, type);
    tx.update(element).set({ productTypeId: type.id }).where(eq(element.id, elementId)).run();
    return type.ifcClass;
  }

  /** Something, and all that stands on it. */
  function withFollowers(tx: Tx, elementId: string): string[] {
    return [elementId, ...followersOf(elementId, standing(tx)).map((f) => f.id)];
  }
  const standing = (tx: Tx) => standingOf(objects(tx));
  function move(tx: Tx, ids: string[], to: ElementState["placement"]) {
    const [first, ...followers] = ids,
      base = present(tx, first!),
      walls = tx
        .select()
        .from(wall)
        .where(and(eq(wall.spaceId, base.e.spaceId ?? ""), isNull(wall.removedAt)))
        .all();
    if (!base.pose || !base.size) throw new RequestError("error.notMovable");
    const from = base.pose,
      target = to
        ? poseOf(
            to,
            base.size,
            base.floor,
            walls.find((w) => to.kind === "wall" && w.id === to.wall),
          )
        : base.homePose;
    if (!target) throw new RequestError("error.notMovable"); // added in the app: the model does not have it
    setPlacement(tx, first!, to && base.homePose && samePose(target, base.homePose) ? null : to);
    for (const follower of followers) {
      const f = present(tx, follower),
        pose = carried(f.pose!, from, target);
      setPlacement(
        tx,
        follower,
        f.homePose && samePose(pose, f.homePose)
          ? null
          : settle(pose, f.size!, f.floor, straightWalls(walls, f.e.spaceId)),
      );
    }
  }

  /** What stood on something that goes away stays in the house, where that was standing. */
  function putDown(tx: Tx, elementId: string, followers: string[]) {
    const all = standing(tx),
      base = all.find((s) => s.id === elementId),
      walls = tx.select().from(wall).all();
    if (!base) return;
    for (const { id, pose, size } of all.filter((s) => followers.includes(s.id) && isOn(s, base))) {
      const { e, floor } = present(tx, id),
        down = settle({ ...pose, z: base.pose.z }, size, floor, straightWalls(walls, e.spaceId));
      move(tx, withFollowers(tx, id), down);
    }
  }

  function add(tx: Tx, { space: spaceId, name, placement: p, modules }: Extract<Edit, { kind: "add" }>) {
    checkWall(tx, p.kind === "wall" ? p.wall : "", spaceId);
    checkLights(tx, modules);
    const taken = new Set(
      tx
        .select({ id: element.id })
        .from(element)
        .all()
        .map((e) => e.id),
    );
    let n = 1;
    const code = () => `${spaceId}/added-plate-${String(n).padStart(2, "0")}`;
    while (taken.has(code())) n++;
    const type = typeOf(modules);
    addType(tx, type);
    tx.insert(element)
      .values({
        id: code(),
        guid: ifcGuid(code()),
        productTypeId: type.id,
        spaceId,
        name,
        note: "",
        source: "owner",
        origin: "app",
        position:
          (tx
            .select({ last: max(element.position) })
            .from(element)
            .get()!.last ?? 0) + 1,
      })
      .run();
    setPlacement(tx, code(), p);
    setModules(tx, code(), modules);
    return code();
  }

  /** Returns the id of what was changed: a plate just added has a new one. */
  function apply(edit: Edit): string {
    const chosen = db.transaction(
      (tx) => {
        if (edit.kind === "add") {
          const made = add(tx, edit),
            after = stateOf(tx, made)!;
          record(tx, "add", made, { [made]: { ...after, removed: true } }, { [made]: after });
          return made;
        }
        const { element: chosen } = edit;
        if (edit.kind === "restore") {
          if (!stateOf(tx, chosen)?.removed) throw new RequestError("error.elementGone");
        } else present(tx, chosen);
        const ids = edit.kind === "move" || edit.kind === "remove" ? withFollowers(tx, chosen) : [chosen],
          // links go away with their sockets: only then they are part of the change
          sockets = edit.kind === "plate" && kindsOf(edit.modules) !== kindsOf(present(tx, chosen).modules),
          states = () =>
            Object.fromEntries(ids.map((i) => [i, { ...stateOf(tx, i)!, ...(sockets && { links: linksOf(tx, i) }) }])),
          before = states(),
          now = before[chosen]!;
        if (edit.kind === "describe") {
          const { name = now.name, note = now.note, sheet = now.sheet } = edit;
          setState(tx, chosen, now, { ...now, name, note, sheet });
        } else if (edit.kind === "plate") {
          if (!now.modules.length) throw new RequestError("error.notPlate");
          checkLights(tx, edit.modules);
          const [first] = socketsOf(tx, chosen);
          setModules(tx, chosen, edit.modules);
          const { ifcClass } = present(tx, chosen).type,
            kept = typeOf(edit.modules).ifcClass === ifcClass;
          if (sockets) followSockets(tx, chosen, kept ? ifcClass : setType(tx, chosen, edit.modules), first?.id);
        } else if (edit.kind === "move") {
          const o = present(tx, chosen);
          canMove(o);
          if (edit.placement?.kind === "wall") checkWall(tx, edit.placement.wall, o.e.spaceId);
          move(tx, ids, edit.placement);
        } else if (edit.kind === "hide" || edit.kind === "show") {
          setState(tx, chosen, now, { ...now, hidden: edit.kind === "hide" || undefined });
        } else {
          if (edit.kind === "remove") {
            canMove(present(tx, chosen));
            putDown(tx, chosen, ids);
          }
          setState(tx, chosen, now, { ...now, removed: edit.kind === "remove" });
        }
        const after = states();
        if (ids.some((i) => !same(after[i]!, before[i]))) record(tx, edit.kind, chosen, before, after);
        return chosen;
      },
      { behavior: "immediate" },
    );
    changed();
    return chosen;
  }
  function record(
    tx: Tx,
    kind: Edit["kind"],
    elementId: string,
    before: Record<string, ElementState>,
    after: Record<string, ElementState>,
  ) {
    tx.insert(change).values({ at: new Date(), kind, elementId, before, after }).run();
  }

  /** Everything it touched is still as it left it. */
  const stands = (after: Record<string, ElementState>, now: (id: string) => ElementState | undefined) =>
    Object.entries(after).every(([i, state]) => same(state, now(i)));
  function undo(changeId: number) {
    db.transaction(
      (tx) => {
        const c = tx.select().from(change).where(eq(change.id, changeId)).get();
        if (!c || c.undoneAt || !stands(c.after, (i) => stateOf(tx, i))) throw new RequestError("error.changeCovered");
        for (const [i, state] of Object.entries(c.before)) setState(tx, i, c.after[i]!, state);
        tx.update(change).set({ undoneAt: new Date() }).where(eq(change.id, changeId)).run();
      },
      { behavior: "immediate" },
    );
    changed();
  }

  function read(): Workshop {
    const sheetOf = sheets(db),
      all = objects(db),
      here = all.filter((o) => o.e.removedBy !== "model"),
      states = new Map(here.map((o) => [o.e.id, toState(o, sheetOf.get(o.e.id))]));
    return {
      revision: revisionOf(db),
      items: here.map(
        ({ e, type, modules, size, home, placement }): Item => ({
          id: e.id,
          space: e.spaceId,
          name: e.name,
          note: e.note,
          ifcClass: type.ifcClass,
          ifcType: type.ifcType,
          movable: type.movable,
          added: e.origin === "app",
          removed: e.removedAt !== null,
          hidden: e.hidden,
          size,
          placement,
          home,
          supportedBy: e.supportedBy,
          isLight: e.lumen !== null,
          modules,
          sheet: sheetOf.get(e.id) ?? [],
        }),
      ),
      walls: db
        .select()
        .from(wall)
        .where(isNull(wall.removedAt))
        .all()
        .map(({ id, spaceId, x0, y0, x1, y1, curved }): Wall => ({ id, space: spaceId, x0, y0, x1, y1, curved })),
      changes: db
        .select()
        .from(change)
        .orderBy(desc(change.id))
        .limit(HISTORY)
        .all()
        .map(
          (c): Change => ({
            id: c.id,
            at: c.at.getTime(),
            kind: c.kind,
            element: c.elementId,
            state: c.undoneAt ? "undone" : stands(c.after, (i) => states.get(i)) ? "done" : "covered",
          }),
        ),
    };
  }

  return {
    revision: () => revisionOf(db),
    read,
    apply,
    undo,
    onChange(listener: () => void) {
      listeners.add(listener);
    },
  };
}
