import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { and, eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import type { Db } from "../server/db/database.ts";
import { element, keyControl, modelImport, placement, plateModule, space, wall } from "../server/db/schema.ts";
import { housePackage } from "../shared/housePackage.ts";
import { ifcGuid } from "../shared/ifcGuid.ts";
import type { LevelFile } from "../web/view/levelMesh.ts";
import { load, smallHouse, tempDir, writeModel } from "./fixtures.ts";

const V2 = "0000000000000002",
  V3 = "0000000000000003";
async function start() {
  const data = tempDir(),
    model = tempDir();
  const next = async (...args: Parameters<typeof smallHouse>) => load(data, writeModel(model, smallHouse(...args)));
  return { data, load: next };
}
const get = (db: Db, id: string) => db.select().from(element).where(eq(element.id, id)).get()!;
const places = (db: Db, id: string) => db.select().from(placement).where(eq(placement.elementId, id)).all();

describe("IFC GlobalId", () => {
  test("is 22 characters, stable and different for each code", () => {
    expect(ifcGuid("study/switch-03")).toMatch(/^[0-3][0-9A-Za-z_$]{21}$/);
    expect(ifcGuid("study/switch-03")).toBe(ifcGuid("study/switch-03"));
    expect(ifcGuid("study/switch-03")).not.toBe(ifcGuid("study/switch-02"));
  });
});

describe("package checks", () => {
  test.each([
    [
      "another format",
      (h: any) => {
        h.format = 2;
      },
      /format/,
    ],
    [
      "a key that controls something that is not a lamp",
      (h: any) => {
        h.elements[4].modules[0].controls = ["room/table"];
      },
      /controlled lights/,
    ],
    [
      "a wall that does not exist",
      (h: any) => {
        h.elements[4].placement.wall = "room/attic";
      },
      /placement walls/,
    ],
    [
      "repeated ids",
      (h: any) => {
        h.elements.push(h.elements[0]);
      },
      /repeated ids/,
    ],
    [
      "the same lamp twice on a key",
      (h: any) => {
        h.elements[4].modules[0].controls = ["room/lamp", "room/lamp"];
      },
      /twice/,
    ],
    [
      "things standing on each other in a circle",
      (h: any) => {
        h.elements[2].supportedBy = "room/tv";
      },
      /circle/,
    ],
  ])("refuses %s", async (_, change, reason) => {
    await expect(load(tempDir(), writeModel(tempDir(), smallHouse(change)))).rejects.toThrow(reason);
  });
});

describe("import", () => {
  test("stores elements, positions, plate modules and controls", async () => {
    const { db, imported, backup } = await (await start()).load();
    expect(imported!.added).toHaveLength(5);
    expect(backup).toBeNull();
    expect(get(db, "room/tv")).toMatchObject({
      supportedBy: "room/table",
      width: 90,
      origin: "model",
      guid: ifcGuid("room/tv"),
    });
    expect(places(db, "room/switch-01")).toEqual([
      expect.objectContaining({ wallId: "room/south", s: 50, z: 105, offset: 0, x: null }),
    ]);
    const modules = db.select().from(plateModule).where(eq(plateModule.elementId, "room/switch-01")).all();
    expect(modules.map((m) => [m.kind, m.keyKind, m.confirmed])).toEqual([
      ["key", "switch", true],
      ["blank", null, null],
      ["key", "button", false],
    ]);
    expect(
      db
        .select()
        .from(keyControl)
        .where(eq(keyControl.moduleId, modules[2]!.id))
        .all()
        .map((c) => c.lightId)
        .sort(),
    ).toEqual(["garden/lamp", "room/lamp"]);
  });

  test("the same model is imported once and makes no copies", async () => {
    const { load } = await start();
    (await load()).db.$client.close();
    const again = await load();
    expect(again).toMatchObject({ imported: null, backup: null });
    expect(again.db.select().from(modelImport).all()).toHaveLength(1);
  });

  test("a new model keeps names, notes and keys changed by hand, and updates the rest", async () => {
    const { load } = await start(),
      { db } = await load();
    db.update(element).set({ name: "Luce mia", note: "comprata nel 2020" }).where(eq(element.id, "room/lamp")).run();
    db.delete(plateModule)
      .where(and(eq(plateModule.elementId, "room/switch-01"), eq(plateModule.position, 2)))
      .run();
    db.$client.close();
    const next = await load((h) => {
      h.elements[0]!.light!.lumen = 1200;
      h.elements[0]!.name = "Nome nuovo";
      h.elements[2]!.placement = { kind: "free", x: 150, y: 100, z: 0, rotation: 90 };
    }, V2);
    expect(next.backup).toMatch(/^before-update/);
    expect(get(next.db, "room/lamp")).toMatchObject({ name: "Luce mia", note: "comprata nel 2020", lumen: 1200 });
    expect(next.db.select().from(plateModule).all()).toHaveLength(2);
    expect(places(next.db, "room/table")).toEqual([expect.objectContaining({ x: 150, rotation: 90 })]);
  });

  test("an element that disappears is marked as removed and comes back with its data", async () => {
    const { load } = await start(),
      { db } = await load();
    db.update(element).set({ name: "Tele" }).where(eq(element.id, "room/tv")).run();
    db.$client.close();
    const without = await load((h) => {
      h.elements.splice(3, 1);
    }, V2);
    expect(without.imported!.removed).toEqual(["room/tv"]);
    expect(get(without.db, "room/tv")).toMatchObject({ removedBy: "model", name: "Tele" });
    without.db.$client.close();
    const back = await load(undefined, V3);
    expect(back.imported!.restored).toEqual(["room/tv"]);
    expect(get(back.db, "room/tv")).toMatchObject({
      removedAt: null,
      removedBy: null,
      name: "Tele",
      supportedBy: "room/table",
    });
  });

  test("what the owner removed or added stays that way", async () => {
    const { load } = await start(),
      { db } = await load();
    db.update(element).set({ removedAt: new Date(), removedBy: "app" }).where(eq(element.id, "room/tv")).run();
    db.insert(element)
      .values({
        id: "room/switch-02",
        guid: ifcGuid("room/switch-02"),
        productTypeId: "plate",
        spaceId: "room",
        name: "Mio",
        note: "",
        source: "owner",
        origin: "app",
        position: 99,
      })
      .run();
    db.$client.close();
    const next = await load(undefined, V2);
    expect(next.imported).toMatchObject({ removed: [], restored: [] });
    expect(get(next.db, "room/tv").removedBy).toBe("app");
    expect(get(next.db, "room/switch-02").removedAt).toBeNull();
  });

  test("a house new to the app starts with what was removed and hidden where it comes from", async () => {
    const { load } = await start(),
      { db } = await load((h) => {
        h.elements[2]!.absent = "hidden";
        h.elements[3]!.absent = "removed";
      });
    expect(get(db, "room/table")).toMatchObject({ hidden: true, removedAt: null });
    expect(get(db, "room/tv")).toMatchObject({ hidden: false, removedBy: "app" });
    db.$client.close();
    const next = await load(undefined, V2); // from then on it is the app that decides
    expect(get(next.db, "room/table").hidden).toBe(true);
    expect(get(next.db, "room/tv").removedBy).toBe("app");
  });

  test("positions changed in the app win, settle when the model has them, and stay when the wall is gone", async () => {
    const { load } = await start(),
      { db } = await load();
    const mine = { origin: "app" as const };
    db.insert(placement)
      .values([
        { ...mine, elementId: "room/table", x: 300, y: 200, z: 0, rotation: 0 },
        { ...mine, elementId: "room/switch-01", wallId: "room/west", s: 10, z: 105, offset: 0 },
      ])
      .run();
    db.$client.close();
    const kept = await load(undefined, V2);
    expect(places(kept.db, "room/table")).toHaveLength(2);
    kept.db.$client.close();
    const next = await load((h) => {
      h.elements[2]!.placement = { kind: "free", x: 300.01, y: 200, z: 0, rotation: 0 };
      h.spaces[0]!.walls[3] = { ...h.spaces[0]!.walls[3]!, id: "room/west-new", name: "west-new" };
    }, V3);
    expect(next.imported).toMatchObject({ settled: ["room/table"], unplaced: ["room/switch-01"] });
    expect(places(next.db, "room/table")).toHaveLength(1);
    expect(places(next.db, "room/switch-01")).toHaveLength(2);
    expect(next.db.select().from(wall).where(eq(wall.id, "room/west")).get()!.removedAt).not.toBeNull();
  });

  test("what was added in the app on a wall that disappears keeps its measures", async () => {
    const { load } = await start(),
      { db } = await load();
    db.insert(element)
      .values({
        id: "room/switch-02",
        guid: ifcGuid("room/switch-02"),
        productTypeId: "plate",
        spaceId: "room",
        name: "Mio",
        note: "",
        source: "owner",
        origin: "app",
        position: 99,
      })
      .run();
    db.insert(placement)
      .values({ origin: "app", elementId: "room/switch-02", wallId: "room/west", s: 10, z: 105, offset: 0 })
      .run();
    db.$client.close();
    const gone = await load((h) => {
      h.spaces[0]!.walls[3] = { ...h.spaces[0]!.walls[3]!, id: "room/west-new", name: "west-new" };
    }, V2);
    expect(gone.imported!.unplaced).toEqual(["room/switch-02"]);
    expect(places(gone.db, "room/switch-02")).toEqual([expect.objectContaining({ wallId: "room/west", s: 10 })]);
    gone.db.$client.close();
    const back = await load(undefined, V3);
    expect(back.imported!.unplaced).toEqual([]);
    expect(back.db.select().from(wall).where(eq(wall.id, "room/west")).get()!.removedAt).toBeNull();
  });

  test("says when a wall that holds something placed in the app is now elsewhere", async () => {
    const { load } = await start(),
      { db } = await load();
    db.insert(placement)
      .values({ origin: "app", elementId: "room/switch-01", wallId: "room/west", s: 10, z: 105, offset: 0 })
      .run();
    db.$client.close();
    const next = await load((h) => {
      const w = h.spaces[0]!.walls;
      [w[1]!.id, w[3]!.id] = [w[3]!.id, w[1]!.id];
    }, V2);
    expect(next.imported!.shifted).toEqual(["room/switch-01"]);
  });

  test("a failure halfway changes nothing", async () => {
    const { load } = await start(),
      { db } = await load();
    db.$client.exec("create trigger stop before insert on model_import begin select raise(abort, 'disk full'); end");
    db.$client.close();
    await expect(
      load((h) => {
        h.spaces[0]!.name = "Altro";
        h.elements.splice(3, 1);
      }, V2),
    ).rejects.toThrow(/disk full/);
    const same = await load();
    expect(same.imported).toBeNull();
    expect(same.db.select().from(space).get()!.name).toBe("Stanza");
    expect(get(same.db, "room/tv").removedAt).toBeNull();
  });
});

describe("the real house", () => {
  test.runIf(existsSync("model/model.house"))("arrives whole in the database", async () => {
    const file = join(tempDir(), "model.house");
    copyFileSync("model/model.house", file);
    const source = new Database(file),
      raw = source.prepare("select data from model_file where name = 'house.json'").pluck().get() as Buffer;
    source.close();
    const model = housePackage.parse(JSON.parse(raw.toString())),
      { db } = await load(tempDir(), file);
    const keys = model.elements.flatMap((e) => e.modules.filter((m) => m.kind === "key"));
    expect(db.select().from(element).all()).toHaveLength(model.elements.length);
    expect(db.select().from(space).all()).toHaveLength(model.spaces.length);
    expect(db.select().from(wall).all()).toHaveLength(model.spaces.flatMap((s) => s.walls).length);
    expect(db.select().from(placement).all()).toHaveLength(model.elements.filter((e) => e.placement).length);
    expect(db.select().from(plateModule).where(eq(plateModule.kind, "key")).all()).toHaveLength(keys.length);
    expect(db.select().from(keyControl).all()).toHaveLength(keys.flatMap((k) => k.controls).length);
  });
  test.runIf(existsSync("model/model.house"))("its clocks have hands that the page can turn", () => {
    const source = new Database("model/model.house", { readonly: true }),
      read = source.prepare("select data from model_file where name = ?").pluck(),
      files = [1, 2, 3].map((n) => JSON.parse((read.get(`level-${n}.json`) as Buffer).toString()) as LevelFile);
    source.close();
    const hands = files.flatMap(({ hands = [], pieces }) => hands.map((h) => ({ ...h, ranges: pieces[h.element] })));
    // one dial in the kitchen, one over the fireplace, and the two of the station clock
    const count = (id: string) => hands.filter((h) => h.element === id).map((h) => h.moves);
    expect(count("kitchen/clock").sort()).toEqual(["hour", "minute"]);
    expect(count("den/fireplace-clock").sort()).toEqual(["hour", "minute"]);
    expect(count("den/clock").sort()).toEqual(["hour", "hour", "minute", "minute"]);
    for (const { ranges, vertices, axis } of hands) {
      expect(ranges).toContainEqual(vertices);
      expect(Math.hypot(...axis)).toBeCloseTo(1);
    }
  });
});
