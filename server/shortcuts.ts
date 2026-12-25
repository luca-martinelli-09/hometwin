import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Scene, Shortcut } from "../shared/shortcuts.ts";
import { SHORTCUT_ICONS, SHORTCUT_SHAPES } from "../shared/shortcuts.ts";
import type { Db } from "./db/database.ts";
import { element, plateModule, shortcut, space } from "./db/schema.ts";
import type { Entity, HomeAssistant } from "./ha/client.ts";
import { domainOf, membersOf } from "./ha/deviceState.ts";
import type { HaLinks } from "./ha/links.ts";
import { RequestError } from "./reply.ts";

const look = {
  name: z.string().trim().max(60).nullable(),
  icon: z.enum(SHORTCUT_ICONS).nullable(),
  shape: z.enum(SHORTCUT_SHAPES).nullable(),
};
export const shortcutList = z
  .array(
    z.discriminatedUnion("kind", [
      z.object({ ...look, kind: z.literal("space"), space: z.string() }),
      z.object({
        ...look,
        kind: z.literal("element"),
        element: z.string(),
        module: z.int().min(0).nullable(),
        plugged: z.string().min(1).max(255).optional(),
      }),
      z.object({ ...look, kind: z.literal("scene"), entity: z.string().startsWith("scene.").max(255) }),
    ]),
  )
  .max(60);
export type Shortcuts = ReturnType<typeof createShortcuts>;

export function createShortcuts(db: Db, home: HomeAssistant, links: HaLinks) {
  const listeners = new Set<() => void>();

  const describe = ({ id, name, area }: Entity): Scene => ({
    entity: id,
    name,
    place: home.areas.find((a) => a.id === area)?.name ?? "",
    available: home.connection === "online" && home.state(id)?.state !== "unavailable",
    // a scene that does not say what it moves may move anything
    asks: links.asks(id) !== "never" || !membersOf(home.state(id)).length,
  });
  const sceneEntities = () => home.entities().filter((e) => domainOf(e.id) === "scene");

  /** In the order chosen, without what is no longer in the house. */
  function all(): Shortcut[] {
    const known = sceneEntities(),
      strips = links.rows().filter((r) => r.role === "plugged");
    return db
      .select({
        row: shortcut,
        spaceGone: space.removedAt,
        elementGone: element.removedAt,
        module: plateModule.position,
      })
      .from(shortcut)
      .leftJoin(space, eq(space.id, shortcut.spaceId))
      .leftJoin(element, eq(element.id, shortcut.elementId))
      .leftJoin(plateModule, eq(plateModule.id, shortcut.moduleId))
      .orderBy(asc(shortcut.position))
      .all()
      .filter((s) => !s.spaceGone && !s.elementGone)
      .flatMap(({ row, module }): Shortcut[] => {
        const own = { name: row.name, icon: row.icon, shape: row.shape } as Pick<Shortcut, "name" | "icon" | "shape">;
        if (row.kind === "space") return [{ ...own, kind: "space", space: row.spaceId! }];
        if (row.kind === "element") {
          const there = { ...own, kind: "element" as const, element: row.elementId!, module };
          if (!row.entityId) return [there];
          const link = strips.find(
            (l) => l.element === row.elementId && l.module === module && l.entity === row.entityId,
          );
          return link ? [{ ...there, plugged: link.entity }] : [];
        }
        // renamed in Home Assistant, or made again with the same name
        const entity =
            known.find((e) => row.registryId && e.registryId === row.registryId) ??
            known.find((e) => e.id === row.entityId),
          scene = entity
            ? describe(entity)
            : { entity: row.entityId!, name: row.entityId!.slice(6), place: "", available: false, asks: false };
        return [{ ...own, kind: "scene", entity: scene.entity, scene }];
      });
  }

  /** The whole list at once: adding, moving, changing and removing are all this. */
  function replace(list: z.infer<typeof shortcutList>) {
    const known = sceneEntities(),
      before = db.select().from(shortcut).where(eq(shortcut.kind, "scene")).all();
    const rows = list.map((s, position): typeof shortcut.$inferInsert => {
      const row = { position, kind: s.kind, name: s.name || null, icon: s.icon, shape: s.shape };
      if (s.kind === "space") {
        const there = db
          .select()
          .from(space)
          .where(and(eq(space.id, s.space), isNull(space.removedAt)))
          .get();
        if (!there) throw new RequestError("error.elementGone");
        return { ...row, spaceId: s.space };
      }
      if (s.kind === "element") {
        const { id, moduleId } = links.find(s),
          device = s.plugged === undefined ? null : links.control(s);
        if (device === undefined) throw new RequestError("error.notLinked");
        return { ...row, elementId: id, moduleId, entityId: device?.entity, registryId: device?.registryId };
      }
      const entity = known.find((e) => e.id === s.entity),
        old = before.find((b) => b.entityId === s.entity);
      // while Home Assistant is away, the ones already chosen can still be moved
      if (!entity && !old) throw new RequestError("error.sceneGone");
      return { ...row, entityId: s.entity, registryId: entity?.registryId ?? old?.registryId ?? null };
    });
    db.transaction((tx) => {
      tx.delete(shortcut).run();
      for (const row of rows) tx.insert(shortcut).values(row).run();
    });
    for (const listener of listeners) listener();
  }

  return {
    all,
    replace,
    scenes: () =>
      sceneEntities()
        .map(describe)
        .toSorted((a, b) => a.name.localeCompare(b.name, "it")),
    onChange(listener: () => void) {
      listeners.add(listener);
    },
  };
}
