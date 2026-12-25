import { and, asc, eq, isNull } from "drizzle-orm";
import type { PlateModule } from "../shared/edits.ts";
import { plateSize } from "../shared/edits.ts";
import type { Placement } from "../shared/housePackage.ts";
import type { Pose, Size } from "../shared/placement.ts";
import { poseOf, settle } from "../shared/placement.ts";
import type { Db } from "./db/database.ts";
import {
  element,
  haLink,
  keyControl,
  placement,
  plateModule,
  productType,
  shortcut,
  space,
  wall,
} from "./db/schema.ts";

/** What stands in the house and where, for the editor and for a new model. */
export type Tx = Pick<Db, "select" | "insert" | "update" | "delete">;
type PlacementRow = typeof placement.$inferSelect;
const fromRow = (r: PlacementRow) =>
  r.wallId === null
    ? { kind: "free" as const, x: r.x!, y: r.y!, z: r.z, rotation: r.rotation! }
    : { kind: "wall" as const, wall: r.wallId, s: r.s!, z: r.z, offset: r.offset! };
export const kindsOf = (modules: { kind: string }[]) => modules.map((m) => m.kind).join();

/** Of a room, as they are now: what furniture is measured from. */
export const straightWalls = (walls: Iterable<typeof wall.$inferSelect>, room: string | null) =>
  [...walls].filter((w) => w.spaceId === room && !w.curved && !w.removedAt);
/** Every object with what surrounds it, or only one, from few queries. */
export function objects(db: Tx, only?: string) {
  const rows = db
      .select({ e: element, type: productType, floor: space.z })
      .from(element)
      .innerJoin(productType, eq(productType.id, element.productTypeId))
      .leftJoin(space, eq(space.id, element.spaceId))
      .where(only ? eq(element.id, only) : undefined)
      .orderBy(asc(element.position))
      .all(),
    walls = new Map(
      db
        .select()
        .from(wall)
        .all()
        .map((w) => [w.id, w]),
    ),
    places = Map.groupBy(
      db
        .select()
        .from(placement)
        .where(only ? eq(placement.elementId, only) : undefined)
        .all(),
      (p) => p.elementId,
    ),
    lights = Map.groupBy(db.select().from(keyControl).orderBy(asc(keyControl.lightId)).all(), (k) => k.moduleId),
    modules = Map.groupBy(
      db
        .select()
        .from(plateModule)
        .where(only ? eq(plateModule.elementId, only) : undefined)
        .orderBy(asc(plateModule.position))
        .all(),
      (m) => m.elementId,
    );
  return rows.map(({ e, type, floor }) => {
    const plateOf = (modules.get(e.id) ?? []).map(
        (m): PlateModule => ({
          kind: m.kind,
          name: m.name,
          keyKind: m.keyKind,
          function: m.function,
          confirmed: m.confirmed,
          lights: lights.get(m.id)?.map((l) => l.lightId) ?? [],
        }),
      ),
      redrawn = plateOf.length > 0 && kindsOf(plateOf) !== e.drawn.join(),
      size: Size | null = redrawn
        ? plateSize(plateOf.length)
        : e.width === null
          ? null
          : [e.width, e.depth!, e.height!],
      row = (origin: "model" | "app") => places.get(e.id)?.find((p) => p.origin === origin),
      poseAt = (r: PlacementRow | undefined): Pose | null =>
        r && size ? poseOf(fromRow(r), size, floor ?? 0, walls.get(r.wallId ?? "")) : null,
      theirs = row("model"),
      ours = row("app"),
      pose = poseAt(ours ?? theirs),
      on = walls.get(ours?.wallId ?? ""),
      // a new model may have no such wall in the room: the same place is measured again from those that are there
      adrift = on !== undefined && (on.removedAt !== null || on.spaceId !== e.spaceId);
    return {
      e,
      type,
      floor: floor ?? 0,
      modules: plateOf,
      redrawn,
      size,
      home: theirs ? fromRow(theirs) : null,
      /** Only when it was moved in the app. */
      ours: ours ? fromRow(ours) : null,
      /** Where it is, on the walls that are there now. */
      placement:
        adrift && pose && size
          ? settle(pose, size, floor ?? 0, straightWalls(walls.values(), e.spaceId))
          : ours || theirs
            ? fromRow((ours ?? theirs)!)
            : null,
      homePose: poseAt(theirs),
      pose,
    };
  });
}

export function setPlacement(tx: Tx, elementId: string, p: Placement | null) {
  tx.delete(placement)
    .where(and(eq(placement.elementId, elementId), eq(placement.origin, "app")))
    .run();
  if (!p) return;
  tx.insert(placement)
    .values({
      elementId,
      origin: "app",
      z: p.z,
      ...(p.kind === "wall" ? { wallId: p.wall, s: p.s, offset: p.offset } : { x: p.x, y: p.y, rotation: p.rotation }),
    })
    .run();
}
export function setModules(tx: Tx, elementId: string, modules: PlateModule[]) {
  const before = tx.select().from(plateModule).where(eq(plateModule.elementId, elementId)).all();
  for (const old of before)
    if (modules[old.position]?.kind !== old.kind) tx.delete(plateModule).where(eq(plateModule.id, old.id)).run();
  modules.forEach(({ lights, ...m }, position) => {
    // the same row while it is the same kind of thing: its link and its quick access stay
    const row = { ...m, elementId, position },
      { id: moduleId } = tx
        .insert(plateModule)
        .values(row)
        .onConflictDoUpdate({ target: [plateModule.elementId, plateModule.position], set: row })
        .returning({ id: plateModule.id })
        .get();
    tx.delete(keyControl).where(eq(keyControl.moduleId, moduleId)).run();
    if (lights.length)
      tx.insert(keyControl)
        .values([...new Set(lights)].map((lightId) => ({ moduleId, lightId })))
        .run();
  });
}
export const socketsOf = (tx: Tx, elementId: string) =>
  tx
    .select({ id: plateModule.id, position: plateModule.position })
    .from(plateModule)
    .where(and(eq(plateModule.elementId, elementId), eq(plateModule.kind, "socket")))
    .orderBy(asc(plateModule.position))
    .all();
/** An outlet with one socket is linked as a whole; otherwise each socket is on its own. first: the one that was there before. */
export function followSockets(tx: Tx, elementId: string, ifcClass: string, first: number | undefined) {
  const sockets = socketsOf(tx, elementId),
    whole = sockets.length === 1 && ifcClass !== "IfcSwitchingDevice";
  for (const table of [haLink, shortcut]) {
    const mine = eq(table.elementId, elementId);
    if (!sockets.length) tx.delete(table).where(mine).run();
    else if (whole) tx.update(table).set({ moduleId: null }).where(mine).run();
    else
      tx.update(table)
        .set({ moduleId: (sockets.find((s) => s.id === first) ?? sockets[0]!).id })
        .where(and(mine, isNull(table.moduleId)))
        .run();
  }
}
