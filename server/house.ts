import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { House } from "../shared/api.ts";
import type { Db } from "./db/database.ts";
import { element, level, plateModule, productType, space } from "./db/schema.ts";
import { arrangementOf, revisionOf, sheets } from "./edits.ts";
import { LINKABLE } from "./ha/links.ts";
import { lastImport } from "./importModel.ts";

export function readHouse(db: Db): Omit<House, "edition" | "fires"> {
  const model = lastImport(db)!;
  const plates = Map.groupBy(
    db.select().from(plateModule).orderBy(asc(plateModule.position)).all(),
    (m) => m.elementId,
  );
  const written = sheets(db);
  return {
    revision: revisionOf(db),
    modelVersion: model.version,
    name: model.name,
    location: { lat: model.lat, lon: model.lon, yAxisAzimuth: model.yAxisAzimuth },
    levels: db.select().from(level).orderBy(asc(level.id)).all(),
    spaces: db
      .select({
        id: space.id,
        level: space.levelId,
        storey: space.storey,
        name: space.name,
        z: space.z,
        height: space.height,
        area: space.area,
        outline: space.outline,
      })
      .from(space)
      .where(isNull(space.removedAt))
      .orderBy(asc(space.position))
      .all(),
    lights: db
      .select({
        id: element.id,
        space: element.spaceId,
        name: element.name,
        lumen: element.lumen,
        kelvin: element.kelvin,
        color: element.color,
        tunable: element.tunable,
      })
      .from(element)
      .where(and(isNull(element.removedAt), isNotNull(element.lumen)))
      .orderBy(asc(element.position))
      .all()
      .map((l) => ({ ...l, lumen: l.lumen!, tunable: l.tunable! })),
    devices: db
      .select({
        id: element.id,
        space: element.spaceId,
        name: element.name,
        ifcClass: productType.ifcClass,
        ifcType: productType.ifcType,
      })
      .from(element)
      .innerJoin(productType, eq(productType.id, element.productTypeId))
      .where(and(isNull(element.removedAt), isNull(element.lumen), inArray(productType.ifcClass, LINKABLE)))
      .orderBy(asc(element.position))
      .all()
      .map((e) => ({
        ...e,
        sockets: (plates.get(e.id) ?? []).filter((m) => m.kind === "socket").map((m) => m.position),
      }))
      .filter((e) => !plates.has(e.id) || e.sockets.length > 0),
    arrangement: arrangementOf(db),
    sheets: db
      .select({
        id: element.id,
        space: element.spaceId,
        name: element.name,
        note: element.note,
        ifcClass: productType.ifcClass,
        ifcType: productType.ifcType,
      })
      .from(element)
      .innerJoin(productType, eq(productType.id, element.productTypeId))
      .where(and(isNull(element.removedAt), inArray(element.id, [...written.keys()])))
      .orderBy(asc(element.position))
      .all()
      .map((e) => ({ ...e, sheet: written.get(e.id)! })),
  };
}
