import type { PlateModule } from "../shared/edits.ts";
import type { Placement } from "../shared/housePackage.ts";
import type { Size } from "../shared/placement.ts";
import type { Db } from "./db/database.ts";
import { arrangementOf } from "./edits.ts";
import { lastImport } from "./importModel.ts";
import { objects } from "./objects.ts";

/** What generator/from_app.py brings into the data of the house: only what changes the drawing. Lengths in cm. */
export interface ModelChanges {
  format: 1;
  /** Version of the 3D model they were made on. */
  model: string;
  /** Put in the app where they are, and what stands on them. */
  moved: { id: string; placement: Placement }[];
  /** All that is not to be seen, also when the model knows already. */
  absent: Record<string, "removed" | "hidden">;
  /** Added in the app, or with other modules than the model has. */
  plates: {
    id: string;
    space: string | null;
    name: string;
    size: Size;
    placement: Placement;
    modules: PlateModule[];
  }[];
}

export function modelChanges(db: Db): ModelChanges {
  // a plate added and then removed is only in the app: the model never sees it
  const here = objects(db).filter(({ e }) => e.removedBy !== "model" && !(e.origin === "app" && e.removedAt)),
    removed = here.filter((o) => o.e.removedAt).map((o) => o.e.id);
  return {
    format: 1,
    model: lastImport(db)!.version,
    moved: here.flatMap(({ e, ours, placement }) =>
      ours && placement && e.origin === "model" ? [{ id: e.id, placement }] : [],
    ),
    absent: Object.fromEntries([
      ...arrangementOf(db).hidden.map((id) => [id, "hidden"] as const),
      ...removed.map((id) => [id, "removed"] as const),
    ]),
    plates: here.flatMap(({ e, redrawn, size, placement, modules }) =>
      redrawn && size && placement ? [{ id: e.id, space: e.spaceId, name: e.name, size, placement, modules }] : [],
    ),
  };
}
