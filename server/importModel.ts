import { and, asc, desc, eq, isNull, notInArray } from "drizzle-orm";
import type { ElementState, PlateModule } from "../shared/edits.ts";
import { blankModule } from "../shared/edits.ts";
import type { HousePackage, Placement } from "../shared/housePackage.ts";
import { ifcGuid } from "../shared/ifcGuid.ts";
import type { WallLine } from "../shared/placement.ts";
import { carried, poseOf, samePose, settle, standsOn } from "../shared/placement.ts";
import type { Db } from "./db/database.ts";
import {
  change,
  element,
  haLink,
  level,
  modelImport,
  placement,
  plateModule,
  productType,
  shortcut,
  space,
  wall,
} from "./db/schema.ts";
import type { Tx } from "./objects.ts";
import { followSockets, kindsOf, objects, setModules, setPlacement, socketsOf, straightWalls } from "./objects.ts";

type PackageElement = HousePackage["elements"][number];

export interface ImportSummary {
  added: string[];
  removed: string[];
  restored: string[];
  /** Moved in the app, and the new model already has them there. */
  settled: string[];
  /** Placed in the app on a wall that no longer exists: still there, but measured from the walls of now. */
  unplaced: string[];
  /** Placed in the app on a wall that the new model has somewhere else. */
  shifted: string[];
}

export const lastImport = (db: Pick<Db, "select">) =>
  db.select().from(modelImport).orderBy(desc(modelImport.id)).limit(1).get();

const placementRow = (elementId: string, p: Placement) => ({
  elementId,
  origin: "model" as const,
  z: p.z,
  ...(p.kind === "wall" ? { wallId: p.wall, s: p.s, offset: p.offset } : { x: p.x, y: p.y, rotation: p.rotation }),
});
/** A corrected measure moves a wall by less than this, in cm; beyond it, the name went to another stretch. */
const SAME_WALL = 30;

const farthest = (a: WallLine, b: WallLine) =>
  Math.max(Math.hypot(a.x0 - b.x0, a.y0 - b.y0), Math.hypot(a.x1 - b.x1, a.y1 - b.y1));

const toModule = (m: PackageElement["modules"][number]): PlateModule =>
  m.kind === "key"
    ? {
        kind: m.kind,
        name: m.name,
        keyKind: m.keyKind,
        function: m.function,
        confirmed: m.confirmed,
        lights: m.controls,
      }
    : blankModule(m.kind);
const modulesOf = (tx: Tx, id: string) =>
  tx.select().from(plateModule).where(eq(plateModule.elementId, id)).orderBy(asc(plateModule.position)).all();
/** What the owner gave to an element and then took back or changed again: a model made from an older export has it still. */
function rejectedIn(tx: Tx) {
  const history = Map.groupBy(
    tx
      .select()
      .from(change)
      .orderBy(asc(change.id))
      .all()
      .flatMap((c) =>
        Object.keys(c.after).map((id) => ({ id, before: c.before[id]!, after: c.after[id]!, undone: c.undoneAt })),
      ),
    (c) => c.id,
  );
  return (id: string, key: (s: ElementState) => string) => {
    const turns = (history.get(id) ?? []).filter((c) => key(c.before) !== key(c.after)),
      last = turns.findLast((c) => !c.undone);
    return (
      turns
        // what an undo, or the import before, gave back; not what a plate was at first: an old model may have it so
        .flatMap((c) => (c.undone || c.before.placement ? [c.before, c.after] : [c.after]))
        .filter((s) => !last || key(s) !== key(last.after))
    );
  };
}
type Rejected = ReturnType<typeof rejectedIn>;
/** The plate stays as it is here: the owner changed what is in it, or the model has no socket where something is linked. */
function stays(tx: Tx, old: typeof element.$inferSelect, e: PackageElement, rejected: Rejected) {
  const modules = modulesOf(tx, old.id);
  if (!modules.length || kindsOf(modules) === kindsOf(e.modules)) return false;
  if (kindsOf(modules) !== old.drawn.join()) return true;
  const kinds = (s: ElementState) => kindsOf(s.modules);
  if (rejected(old.id, kinds).some((s) => kinds(s) === kindsOf(e.modules))) return true;
  const places = [haLink, shortcut].flatMap((table) =>
    tx
      .select({ place: plateModule.position })
      .from(table)
      .leftJoin(plateModule, eq(plateModule.id, table.moduleId))
      .where(eq(table.elementId, old.id))
      .all(),
  );
  return places.some(({ place }) =>
    place === null ? !e.modules.some((m) => m.kind === "socket") : e.modules[place]?.kind !== "socket",
  );
}
/** What is in the same place and of the same kind keeps its name, its lamps and its link. */
function correctPlate(tx: Tx, e: PackageElement) {
  const [now] = objects(tx, e.id),
    [first] = socketsOf(tx, e.id);
  if (!now?.modules.length || kindsOf(now.modules) === kindsOf(e.modules)) return;
  setModules(
    tx,
    e.id,
    e.modules.map((m, i) => (now.modules[i]?.kind === m.kind ? now.modules[i] : toModule(m))),
  );
  followSockets(tx, e.id, now.type.ifcClass, first?.id);
}
/** What is new on a piece of furniture that was moved in the app goes where the furniture is. */
function carryNew(tx: Tx, model: HousePackage, fresh: string[]) {
  const supports = new Map(model.elements.map((e) => [e.id, e.supportedBy])),
    height = (id: string): number => (supports.get(id) ? 1 + height(supports.get(id)!) : 0),
    walls = tx.select().from(wall).all();
  for (const id of fresh.filter((f) => supports.get(f)).sort((a, b) => height(a) - height(b))) {
    const thing = objects(tx, id)[0]!,
      base = objects(tx, supports.get(id)!)[0]!,
      { e, size, floor, pose } = thing;
    if (!base.ours || thing.ours || !pose || !base.pose || !base.homePose || !base.size) continue;
    if (!standsOn(pose, base.homePose, base.size)) continue;
    const there = carried(pose, base.homePose, base.pose);
    setPlacement(tx, id, settle(there, size!, floor, straightWalls(walls, e.spaceId)));
  }
}

/** Loads the package, all or nothing; null when it is already there. Never touches names, notes, keys and links of elements already known. */
export function importModel(db: Db, model: HousePackage, now = new Date()): ImportSummary | null {
  return db.transaction(
    (tx) => {
      if (lastImport(tx)?.version === model.version) return null;
      const known = new Map(
        tx
          .select()
          .from(element)
          .all()
          .map((e) => [e.id, e]),
      );
      const ids = new Set(model.elements.map((e) => e.id));
      const summary: ImportSummary = { added: [], removed: [], restored: [], settled: [], unplaced: [], shifted: [] };

      const wallsBefore = new Map(
          tx
            .select()
            .from(wall)
            .all()
            .map((w) => [w.id, w]),
        ),
        wallsNow = new Map(model.spaces.flatMap((s) => s.walls.map((w) => [w.id, w]))),
        homes = new Map(objects(tx).map((o) => [o.e.id, o])),
        rejected = rejectedIn(tx);

      for (const l of model.levels) tx.insert(level).values(l).onConflictDoUpdate({ target: level.id, set: l }).run();
      model.spaces.forEach(({ walls, level: levelId, ...s }, position) => {
        const row = { ...s, levelId, position, removedAt: null };
        tx.insert(space)
          .values({ ...row, guid: ifcGuid(s.id) })
          .onConflictDoUpdate({ target: space.id, set: row })
          .run();
        for (const w of walls) {
          const stretch = { ...w, spaceId: s.id, removedAt: null };
          tx.insert(wall).values(stretch).onConflictDoUpdate({ target: wall.id, set: stretch }).run();
        }
      });
      tx.update(space)
        .set({ removedAt: now })
        .where(
          and(
            notInArray(
              space.id,
              model.spaces.map((s) => s.id),
            ),
            isNull(space.removedAt),
          ),
        )
        .run();
      for (const p of model.products)
        tx.insert(productType).values(p).onConflictDoUpdate({ target: productType.id, set: p }).run();

      model.elements.forEach((e, position) => {
        const old = known.get(e.id),
          [width, depth, height] = e.size ?? [null, null, null];
        const fromModel = {
          productTypeId: e.product,
          spaceId: e.space,
          source: e.source,
          origin: "model" as const,
          width,
          depth,
          height,
          position,
          drawn: e.modules.map((m) => m.kind),
          absent: e.absent !== undefined,
          supportedBy: null,
          lumen: e.light?.lumen ?? null,
          kelvin: e.light?.kelvin ?? null,
          color: e.light?.color ?? null,
          tunable: e.light?.tunable ?? null,
          species: e.plant?.species ?? null,
          plantSeed: e.plant?.seed ?? null,
          plantTrunk: e.plant?.trunk ?? null,
        };
        if (!old) {
          tx.insert(element)
            .values({
              ...fromModel,
              id: e.id,
              guid: ifcGuid(e.id),
              name: e.name,
              note: e.note,
              hidden: e.absent === "hidden",
              ...(e.absent === "removed" && { removedAt: now, removedBy: "app" as const }),
            })
            .run();
          summary.added.push(e.id);
          return;
        }
        const back = old.removedBy === "model",
          here = e.absent !== "removed",
          // a plate changed in the app is another kind of thing until the model has it so
          ours = stays(tx, old, e, rejected);
        if (back && here) summary.restored.push(e.id);
        tx.update(element)
          .set({
            ...fromModel,
            ...(ours && { productTypeId: old.productTypeId }),
            ...(back && { removedAt: here ? null : now, removedBy: here ? null : ("app" as const) }),
          })
          .where(eq(element.id, e.id))
          .run();
      });
      for (const e of model.elements) {
        if (e.supportedBy) tx.update(element).set({ supportedBy: e.supportedBy }).where(eq(element.id, e.id)).run();
        const old = known.get(e.id);
        if (!old) setModules(tx, e.id, e.modules.map(toModule));
        else if (!stays(tx, old, e, rejected)) correctPlate(tx, e);
      }
      for (const [id, e] of known) {
        if (ids.has(id) || e.origin === "app" || e.removedBy === "model") continue;
        tx.update(element).set({ removedAt: now, removedBy: "model" }).where(eq(element.id, id)).run();
        if (!e.removedAt) summary.removed.push(id); // otherwise the owner already knows
      }

      tx.delete(placement).where(eq(placement.origin, "model")).run();
      for (const e of model.elements)
        if (e.placement) tx.insert(placement).values(placementRow(e.id, e.placement)).run();
      const allWalls = new Map([...wallsBefore, ...wallsNow]);
      for (const { e, homePose, size, floor } of objects(tx)) {
        const was = homes.get(e.id);
        if (!was?.home || !was.homePose || was.ours || !homePose || !size || samePose(homePose, was.homePose)) continue;
        const again = rejected(e.id, (s) => JSON.stringify(s.placement)).some(
          ({ placement: p }) =>
            p && samePose(homePose, poseOf(p, size, floor, p.kind === "wall" ? allWalls.get(p.wall) : undefined)),
        );
        if (again) setPlacement(tx, e.id, was.home);
      }
      const poses = new Map(objects(tx).map((o) => [o.e.id, o]));
      for (const mine of tx.select().from(placement).where(eq(placement.origin, "app")).all()) {
        const { homePose, pose } = poses.get(mine.elementId)!,
          before = mine.wallId && wallsBefore.get(mine.wallId),
          after = mine.wallId && wallsNow.get(mine.wallId);
        if (before && after && farthest(before, after) > SAME_WALL) summary.shifted.push(mine.elementId);
        if (homePose && pose && samePose(homePose, pose)) {
          setPlacement(tx, mine.elementId, null);
          summary.settled.push(mine.elementId);
        } else if (mine.wallId && !after) summary.unplaced.push(mine.elementId);
      }
      carryNew(tx, model, [...summary.added, ...summary.restored]);
      tx.update(wall)
        .set({ removedAt: now })
        .where(and(notInArray(wall.id, [...wallsNow.keys()]), isNull(wall.removedAt)))
        .run();

      tx.insert(modelImport)
        .values({ version: model.version, name: model.name, ...model.location, importedAt: now, summary })
        .run();
      return summary;
    },
    { behavior: "immediate" },
  );
}
