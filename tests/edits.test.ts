import { beforeEach, describe, expect, test } from "vitest";
import type { Db } from "../server/db/database.ts";
import { createEdits, editRequest } from "../server/edits.ts";
import { readHouse } from "../server/house.ts";
import { importModel } from "../server/importModel.ts";
import type { Edit, PlateModule } from "../shared/edits.ts";
import { blankModule, OWN_FIELDS, SHEET, waiting } from "../shared/edits.ts";
import type { HousePackage } from "../shared/housePackage.ts";
import { houseWithDevices, load, tempDir, writeModel } from "./fixtures.ts";

const house = (version?: string, change: (h: HousePackage) => void = () => {}): HousePackage => {
  const h = houseWithDevices(version),
    socket = h.elements.find((e) => e.id === "room/socket-01")!;
  socket.size = [11.5, 1.5, 7.5];
  socket.placement = { kind: "wall", wall: "room/east", s: 20, z: 30, offset: 0 };
  change(h);
  return h;
};
let db: Db, edits: ReturnType<typeof createEdits>;
beforeEach(async () => {
  const dir = tempDir();
  ({ db } = await load(dir, writeModel(dir, house())));
  edits = createEdits(db);
});
const item = (id: string) => edits.read().items.find((i) => i.id === id)!,
  apply = (edit: Edit) => edits.apply(editRequest.parse(edit)),
  last = () => edits.read().changes[0]!,
  link = (element: string, place: number | null, entity: string) =>
    db.$client
      .prepare(
        "insert into ha_link (element_id, module_id, entity_id, role) values (?, (select id from plate_module where element_id = ? and position = ?), ?, 'control')",
      )
      .run(element, element, place, entity),
  links = () =>
    db.$client
      .prepare(
        "select l.element_id as element, m.position as place, l.entity_id as entity from ha_link l left join plate_module m on m.id = l.module_id order by m.position, l.id",
      )
      .all(),
  quickAccesses = () =>
    db.$client
      .prepare("select m.position as place from shortcut s left join plate_module m on m.id = s.module_id")
      .all(),
  sockets = (...kinds: PlateModule["kind"][]) => kinds.map(blankModule);

test("name, note and sheet are kept, and undone", () => {
  const sheet = [
    { ...SHEET.brand, value: "Vimar" },
    { group: OWN_FIELDS, name: "Garanzia", value: "2 anni" },
  ];
  apply({ kind: "describe", element: "room/lamp", name: " Lampadario ", sheet });
  apply({ kind: "describe", element: "room/lamp", note: "Attacco E27" });
  expect(item("room/lamp")).toMatchObject({ name: "Lampadario", note: "Attacco E27", sheet });
  expect(readHouse(db).lights[0]!.name).toBe("Lampadario");
  expect(readHouse(db).sheets).toMatchObject([{ id: "room/lamp", name: "Lampadario", note: "Attacco E27", sheet }]);
  const [note, name] = edits.read().changes;
  expect([note!.state, name!.state]).toEqual(["done", "covered"]);
  expect(() => edits.undo(name!.id)).toThrow("error.changeCovered");
  edits.undo(note!.id);
  edits.undo(name!.id);
  expect(item("room/lamp")).toMatchObject({ name: "Plafoniera", note: "", sheet: [] });
  expect(readHouse(db).sheets).toEqual([]);
  expect(edits.read().changes.map((c) => c.state)).toEqual(["undone", "undone"]);
  expect(() => edits.undo(name!.id)).toThrow("error.changeCovered");
});

test("hiding a fixed object does not take away the fixed one that touches its top", () => {
  importModel(
    db,
    house("0000000000000002", (h) => {
      const lamp = h.elements.find((e) => e.id === "room/lamp")!;
      // the floor of the stairs above the lamp, and a vase that somebody put on the lamp's box
      h.elements.push(
        {
          ...lamp,
          id: "room/landing",
          name: "Pianerottolo",
          placement: { ...lamp.placement!, z: 270 },
          light: undefined,
        },
        {
          ...lamp,
          id: "room/vase",
          product: "table",
          name: "Vaso",
          placement: { ...lamp.placement!, z: 270 },
          light: undefined,
        },
      );
    }),
  );
  apply({ kind: "hide", element: "room/lamp" });
  expect(readHouse(db).arrangement.hidden).toEqual(["room/lamp", "room/vase"]);
});

test("saving the same again is not a change", () => {
  const { revision } = edits.read();
  apply({ kind: "describe", element: "room/lamp", name: "Plafoniera" });
  expect(edits.read()).toMatchObject({ revision, changes: [] });
});

test("what is hidden stays in the house with its links, and what stands on it is hidden with it", async () => {
  link("room/tv", null, "media_player.tv");
  apply({ kind: "hide", element: "room/table" });
  expect([item("room/table").hidden, item("room/tv").hidden]).toEqual([true, false]);
  const { arrangement, devices } = readHouse(db);
  expect(arrangement).toEqual({
    moved: [],
    gone: [],
    hidden: ["room/table", "room/tv"],
    plates: [],
    relight: ["room/table", "room/tv"],
  });
  expect(waiting(arrangement).size).toBe(2); // their shadows are still in the model
  expect(devices.map((d) => d.id)).toContain("room/tv");
  expect(links()).toHaveLength(1);
  // a new model does not show it again
  importModel(db, house("0000000000000002"));
  expect(item("room/table").hidden).toBe(true);
  expect(last()).toMatchObject({ kind: "hide", element: "room/table", state: "done" });
  edits.undo(last().id);
  expect(readHouse(db).arrangement.hidden).toEqual([]);
  apply({ kind: "hide", element: "room/table" });
  apply({ kind: "show", element: "room/table" });
  expect(item("room/table").hidden).toBe(false);
  expect(edits.read().changes.map((c) => c.kind)).toEqual(["show", "hide", "hide"]);
  const { revision } = edits.read();
  apply({ kind: "show", element: "room/table" });
  expect(edits.read().revision).toBe(revision);
});

describe("moving", () => {
  const to = { kind: "free" as const, x: 250, y: 150, z: 0, rotation: 90 };
  test("what stands on it follows, and both go back together", () => {
    apply({ kind: "move", element: "room/table", placement: to });
    expect(item("room/table").placement).toEqual(to);
    const { arrangement } = readHouse(db);
    expect(arrangement.moved.find((m) => m.id === "room/tv")!.to).toMatchObject({ x: 250, y: 150, z: 230 });
    expect(arrangement.moved.map((m) => m.id).sort()).toEqual(["room/table", "room/tv"]);
    expect(arrangement.moved.find((m) => m.id === "room/table")).toMatchObject({
      from: { x: 100, y: 100, z: 155, rotation: 0 },
      to: { x: 250, y: 150, z: 155, rotation: 90 },
    });
    expect(waiting(arrangement).size).toBe(2);
    edits.undo(last().id);
    expect(readHouse(db).arrangement.moved).toEqual([]);
    expect(item("room/tv").placement).toEqual(item("room/tv").home);
  });
  test("what was taken off it stays where it is", () => {
    apply({ kind: "move", element: "room/tv", placement: { ...to, x: 350, z: 0 } });
    apply({ kind: "move", element: "room/table", placement: to });
    expect(item("room/tv").placement).toMatchObject({ x: 350 });
  });
  test("what was put on it in the app follows too, and goes down when it is removed", () => {
    apply({ kind: "move", element: "room/tv", placement: { ...to, x: 350, z: 0 } });
    apply({ kind: "move", element: "room/tv", placement: { ...to, x: 110, y: 110, z: 75 } });
    db.$client.prepare("update element set supported_by = null where id = 'room/tv'").run();
    apply({ kind: "move", element: "room/table", placement: { ...to, rotation: 0 } });
    expect(readHouse(db).arrangement.moved.find((m) => m.id === "room/tv")!.to).toMatchObject({ x: 260, y: 160 });
    apply({ kind: "remove", element: "room/table" });
    expect(item("room/tv").placement).toMatchObject({ z: 0 });
  });
  test("back where the model has it, with what stands on it", () => {
    apply({ kind: "move", element: "room/table", placement: to });
    apply({ kind: "move", element: "room/table", placement: null });
    expect(readHouse(db).arrangement.moved).toEqual([]);
  });
  test("fixed things, unknown walls and things that are gone are refused", () => {
    expect(() => apply({ kind: "move", element: "room/lamp", placement: to })).toThrow("error.notMovable");
    expect(() => apply({ kind: "remove", element: "room/lamp" })).toThrow("error.notMovable");
    const wall = { kind: "wall" as const, wall: "room/nowhere", s: 0, z: 0, offset: 0 };
    expect(() => apply({ kind: "move", element: "room/table", placement: wall })).toThrow("error.wallGone");
    expect(() => apply({ kind: "move", element: "room/none", placement: to })).toThrow("error.elementGone");
    expect(() => apply({ kind: "move", element: "room/table", placement: { ...to, x: 1e9 } })).toThrow();
    expect(edits.read().changes).toEqual([]);
  });
});

describe("plates", () => {
  test("a key gets a name, a kind and its lamps, without being drawn again", () => {
    const modules = item("room/switch-01").modules.with(0, {
      ...blankModule("key"),
      name: "Tavolo",
      keyKind: "button",
      lights: ["garden/lamp", "room/lamp"],
    });
    apply({ kind: "plate", element: "room/switch-01", modules });
    expect(item("room/switch-01").modules[0]).toMatchObject({ name: "Tavolo", keyKind: "button" });
    expect(item("room/switch-01").modules[0]!.lights.sort()).toEqual(["garden/lamp", "room/lamp"]);
    expect(readHouse(db).arrangement.plates).toEqual([]);
    edits.undo(last().id);
    expect(item("room/switch-01").modules[0]).toMatchObject({ name: "", keyKind: "switch", lights: ["room/lamp"] });
  });
  test("a lamp that is not one, or a plate that is not one, is refused", () => {
    const modules = [{ ...blankModule("key"), lights: ["room/table"] }];
    expect(() => apply({ kind: "plate", element: "room/switch-01", modules })).toThrow("error.elementGone");
    expect(() => apply({ kind: "plate", element: "room/table", modules: sockets("socket") })).toThrow("error.notPlate");
    expect(() => apply({ kind: "plate", element: "room/switch-01", modules: [] })).toThrow();
    expect(() =>
      apply({ kind: "plate", element: "room/switch-01", modules: sockets(...Array(8).fill("blank")) }),
    ).toThrow();
  });
  test("with other modules it is drawn by the page, in its new size", () => {
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("socket", "socket", "socket", "tv") });
    const { plates, gone } = readHouse(db).arrangement;
    expect(gone).toEqual(["room/socket-01"]);
    expect(plates).toMatchObject([
      { id: "room/socket-01", space: "room", kinds: ["socket", "socket", "socket", "tv"], size: [13.9, 1.6, 8] },
    ]);
    expect(readHouse(db).devices.find((d) => d.id === "room/socket-01")!.sockets).toEqual([0, 1, 2]);
  });
  test("the link stays with the only socket left, and comes back with the one that went away", () => {
    link("room/socket-01", 0, "switch.left");
    link("room/socket-01", 2, "switch.right");
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("blank", "blank", "socket") });
    expect(links()).toEqual([{ element: "room/socket-01", place: null, entity: "switch.right" }]);
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("blank", "socket", "socket") });
    expect(links()).toEqual([{ element: "room/socket-01", place: 2, entity: "switch.right" }]); // not the new one
    edits.undo(edits.read().changes[0]!.id);
    edits.undo(edits.read().changes[1]!.id);
    expect(links()).toEqual([
      { element: "room/socket-01", place: 0, entity: "switch.left" },
      { element: "room/socket-01", place: 2, entity: "switch.right" },
    ]);
  });
  test("a second socket takes nothing from the first, and undoing brings the links and the quick accesses back", () => {
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("blank", "socket", "blank") });
    link("room/socket-01", null, "switch.tv");
    db.$client
      .prepare("insert into shortcut (position, kind, element_id) values (0, 'element', 'room/socket-01')")
      .run();
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("socket", "socket", "blank") });
    expect(links()).toEqual([{ element: "room/socket-01", place: 1, entity: "switch.tv" }]);
    expect(quickAccesses()).toEqual([{ place: 1 }]);
    edits.undo(last().id);
    expect(links()).toEqual([{ element: "room/socket-01", place: null, entity: "switch.tv" }]);
    expect(quickAccesses()).toEqual([{ place: null }]);
  });
  test("undoing a plate keeps the links made since on the sockets that stay", () => {
    link("room/socket-01", 0, "switch.left");
    link("room/socket-01", 2, "switch.right");
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("tv", "blank", "socket") });
    db.$client.prepare("update ha_link set entity_id = 'switch.new'").run();
    edits.undo(last().id);
    expect(links()).toEqual([
      { element: "room/socket-01", place: 0, entity: "switch.left" },
      { element: "room/socket-01", place: 2, entity: "switch.new" },
    ]);
  });
  test("a link made after a change is not lost by undoing something else", () => {
    apply({ kind: "describe", element: "room/socket-01", name: "Presa TV" });
    link("room/socket-01", 0, "switch.left");
    edits.undo(last().id);
    expect(links()).toHaveLength(1);
  });
  test("a plate with a key becomes a switch, one without sockets cannot be linked", () => {
    const ids = () => readHouse(db).devices.map((d) => d.id);
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("key", "blank", "socket") });
    expect(item("room/socket-01").ifcClass).toBe("IfcSwitchingDevice");
    expect(ids()).toContain("room/socket-01");
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("blank") });
    expect(item("room/socket-01").ifcClass).toBe("IfcJunctionBox");
    expect(ids()).not.toContain("room/socket-01");
  });
});

describe("adding and removing", () => {
  const placement = { kind: "wall" as const, wall: "room/north", s: 100, z: 30, offset: 0 };
  test("a new plate has its place, its link target and a name of its own", () => {
    const add: Edit = {
        kind: "add",
        space: "room",
        name: "Presa",
        placement,
        modules: sockets("blank", "socket", "blank"),
      },
      id = apply(add),
      second = apply(add);
    expect(second).not.toBe(id);
    expect(item(id)).toMatchObject({ added: true, home: null, placement, size: [11.5, 1.6, 8], ifcClass: "IfcOutlet" });
    const { arrangement, devices } = readHouse(db);
    expect(arrangement.plates.map((p) => p.id)).toEqual([id, second]);
    expect(arrangement.gone).toEqual([]);
    expect(devices.find((d) => d.id === id)).toMatchObject({ space: "room", sockets: [1] });
    edits.undo(last().id);
    expect(item(second).removed).toBe(true);
    expect(readHouse(db).arrangement.plates.map((p) => p.id)).toEqual([id]);
    expect(waiting(readHouse(db).arrangement).size).toBe(1);
    expect(apply(add)).not.toBe(second);
  });
  test("only on a wall of its room", () => {
    const add: Edit = { kind: "add", space: "room", name: "Presa", placement, modules: sockets("socket") };
    expect(() => apply({ ...add, space: "attic" })).toThrow("error.wallGone");
    expect(() => apply({ ...add, placement: { kind: "free", x: 1, y: 1, z: 0, rotation: 0 } })).toThrow();
  });
  test("what is removed leaves the house and can come back, by hand or undoing", () => {
    apply({ kind: "remove", element: "room/tv" });
    expect(item("room/tv").removed).toBe(true);
    expect(readHouse(db).arrangement.gone).toEqual(["room/tv"]);
    expect(readHouse(db).devices.map((d) => d.id)).not.toContain("room/tv");
    expect(() => apply({ kind: "describe", element: "room/tv", name: "x" })).toThrow("error.elementGone");
    apply({ kind: "restore", element: "room/tv" });
    expect(item("room/tv").removed).toBe(false);
    edits.undo(last().id);
    expect(item("room/tv").removed).toBe(true);
  });
  test("what stood on a piece of furniture that is removed goes down to the floor, and back with it", () => {
    apply({ kind: "remove", element: "room/table" });
    expect(item("room/tv")).toMatchObject({ removed: false, placement: { z: 0 } });
    expect(readHouse(db).arrangement.moved).toMatchObject([{ id: "room/tv", to: { x: 100, y: 100, z: 155 } }]);
    edits.undo(last().id);
    expect(item("room/table").removed).toBe(false);
    expect(item("room/tv").placement).toMatchObject({ z: 75 });
    expect(readHouse(db).arrangement).toEqual({ moved: [], gone: [], hidden: [], plates: [], relight: [] });
  });
});

describe("a new model", () => {
  let version = 1;
  const next = (change: (h: HousePackage) => void = () => {}) => {
    const h = house(String(++version).padStart(16, "0"));
    change(h);
    return importModel(db, h)!;
  };
  const find = (h: HousePackage, id: string) => h.elements.find((e) => e.id === id)!,
    renameWest = (h: HousePackage) => {
      Object.assign(h.spaces[0]!.walls[3]!, { id: "room/west-new", name: "west-new" });
    },
    west = { kind: "wall" as const, wall: "room/west", s: 50, z: 0, offset: 5 },
    placeOf = (id: string) => readHouse(db).arrangement.moved.find((m) => m.id === id)?.to;
  test("keeps what was changed in the app", () => {
    apply({ kind: "move", element: "room/table", placement: { kind: "free", x: 250, y: 150, z: 0, rotation: 0 } });
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("key") });
    apply({ kind: "describe", element: "room/table", sheet: [{ ...SHEET.brand, value: "Ikea" }] });
    apply({ kind: "remove", element: "room/switch-01" });
    next();
    expect(item("room/table")).toMatchObject({ placement: { x: 250 }, sheet: [{ value: "Ikea" }] });
    expect(item("room/socket-01")).toMatchObject({ ifcClass: "IfcSwitchingDevice", modules: [{ kind: "key" }] });
    expect(readHouse(db).arrangement.plates).toHaveLength(1);
    expect(item("room/switch-01").removed).toBe(true);
  });
  test("that already has the changes leaves nothing waiting, and what was absorbed is not undone", () => {
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("key") });
    apply({ kind: "move", element: "room/table", placement: { kind: "free", x: 250, y: 150, z: 0, rotation: 0 } });
    next((h) => {
      find(h, "room/socket-01").modules = [
        { kind: "key", name: "", keyKind: "switch", function: "", confirmed: true, controls: [] },
      ];
      find(h, "room/socket-01").product = "plate";
      for (const id of ["room/table", "room/tv"]) Object.assign(find(h, id).placement!, { x: 250, y: 150 });
    });
    expect(waiting(readHouse(db).arrangement).size).toBe(0);
    expect(last().state).toBe("covered");
  });
  test("that draws without a shadow what was removed or hidden: it waits no more, and can come back", () => {
    apply({ kind: "remove", element: "room/tv" });
    apply({ kind: "hide", element: "room/switch-01" });
    const pending = () => [...waiting(readHouse(db).arrangement)].sort(),
      shadowless = (h: HousePackage) => {
        find(h, "room/tv").absent = "removed";
        find(h, "room/switch-01").absent = "hidden";
      };
    expect(pending()).toEqual(["room/switch-01", "room/tv"]);
    next(shadowless);
    expect(pending()).toEqual([]);
    expect(readHouse(db).arrangement).toMatchObject({ gone: ["room/tv"], hidden: ["room/switch-01"] });
    edits.undo(edits.read().changes[1]!.id); // the television is back, but its shadow is not
    apply({ kind: "show", element: "room/switch-01" });
    expect(item("room/tv").removed).toBe(false);
    expect(pending()).toEqual(["room/switch-01", "room/tv"]);
    next();
    expect(pending()).toEqual([]);
  });
  test("made from an older export does not bring back what the owner has changed since", () => {
    const at = (x: number) => ({ kind: "free" as const, x, y: 150, z: 0, rotation: 0 }),
      plateWith = (h: HousePackage, ...kinds: ("socket" | "tv")[]) => {
        find(h, "room/socket-01").modules = kinds.map((kind) => ({ kind }));
      },
      tableAt = (x: number) => (h: HousePackage) => {
        for (const id of ["room/table", "room/tv"]) find(h, id).placement = { ...at(x), z: id === "room/tv" ? 75 : 0 };
      },
      x = () => (item("room/table").placement as { x: number }).x,
      drawn = () => item("room/socket-01").modules.map((m) => m.kind),
      pending = () => [...waiting(readHouse(db).arrangement)].sort(),
      first = { x: x(), drawn: drawn() },
      switchKeys = item("room/switch-01").modules;
    // exported, and undone while the light was being calculated
    apply({ kind: "move", element: "room/table", placement: at(250) });
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("socket", "tv") });
    apply({ kind: "plate", element: "room/switch-01", modules: sockets("tv") });
    for (const c of edits.read().changes) edits.undo(c.id);
    next((h) => {
      tableAt(250)(h);
      plateWith(h, "socket", "tv");
      find(h, "room/switch-01").modules = [{ kind: "tv" }];
    });
    expect({ x: x(), drawn: drawn() }).toEqual(first);
    expect(item("room/switch-01").modules).toEqual(switchKeys); // with their names and lamps
    expect(pending()).toEqual(["room/socket-01", "room/switch-01", "room/table", "room/tv"]); // and it is said
    next();
    expect(pending()).toEqual([]);
    expect({ x: x(), drawn: drawn() }).toEqual(first);
    // put back by hand is the same as undone
    apply({ kind: "move", element: "room/table", placement: at(250) });
    apply({ kind: "move", element: "room/table", placement: null });
    next(tableAt(250));
    expect(x()).toBe(first.x);
    next();
    // what the owner chose last is followed, also after a wrong file; a correction of the model too
    apply({ kind: "move", element: "room/table", placement: at(300) });
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("tv", "tv") });
    const chosen = (h: HousePackage) => {
      tableAt(300)(h);
      plateWith(h, "tv", "tv");
    };
    next(chosen);
    next();
    next(chosen);
    expect([x(), drawn(), pending()]).toEqual([300, ["tv", "tv"], []]);
    next((h) => {
      tableAt(333)(h);
      plateWith(h, "socket", "socket", "tv");
    });
    expect([x(), drawn(), pending()]).toEqual([333, ["socket", "socket", "tv"], []]);
  });
  test("made while the owner was undoing and doing again: what they did last stays", () => {
    const at = (x: number) => ({ kind: "free" as const, x, y: 150, z: 0, rotation: 0 }),
      tableAt = (x: number) => (h: HousePackage) => {
        for (const id of ["room/table", "room/tv"]) find(h, id).placement = { ...at(x), z: id === "room/tv" ? 75 : 0 };
      },
      withTv = (h: HousePackage) => {
        find(h, "room/socket-01").modules = [{ kind: "socket" }, { kind: "tv" }];
      },
      x = () => (item("room/table").placement as { x: number }).x,
      drawn = () => item("room/socket-01").modules.map((m) => m.kind),
      first = { x: x(), drawn: drawn() };
    apply({ kind: "move", element: "room/table", placement: at(250) });
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("socket", "tv") });
    // exported; the move is undone during the calculation, the plate after it
    edits.undo(edits.read().changes.find((c) => c.kind === "move")!.id);
    next((h) => {
      tableAt(250)(h);
      withTv(h);
    });
    edits.undo(edits.read().changes.find((c) => c.kind === "plate")!.id);
    expect({ x: x(), drawn: drawn() }).toEqual(first);
    // exported again, and both done again during the calculation
    apply({ kind: "move", element: "room/table", placement: null });
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("socket", "tv") });
    next();
    expect([x(), drawn()]).toEqual([250, ["socket", "tv"]]);
  });
  test("of the files from a backup is followed: the plates go back too", () => {
    const withTv = (h: HousePackage) => {
      find(h, "room/socket-01").modules = [{ kind: "socket" }, { kind: "tv" }];
    };
    const before = item("room/socket-01").modules;
    apply({ kind: "plate", element: "room/socket-01", modules: sockets("socket", "tv") });
    next(withTv);
    next();
    expect(item("room/socket-01").modules).toEqual(before);
  });
  test("that has absorbed a place leaves nothing to undo in it, also after a later move is undone", () => {
    const at = (x: number) => ({ kind: "free" as const, x, y: 150, z: 0, rotation: 0 });
    apply({ kind: "move", element: "room/table", placement: at(250) });
    apply({ kind: "move", element: "room/table", placement: at(300) });
    next((h) => {
      for (const id of ["room/table", "room/tv"]) Object.assign(find(h, id).placement!, { x: 250, y: 150 });
    });
    edits.undo(last().id);
    expect(item("room/table").placement).toMatchObject({ x: 250 });
    const [later, absorbed] = edits.read().changes;
    expect([later!.state, absorbed!.state]).toEqual(["undone", "covered"]);
    expect(() => edits.undo(absorbed!.id)).toThrow("error.changeCovered");
  });
  test("that has again what it had lost says whether the owner had removed it", () => {
    apply({ kind: "remove", element: "room/tv" });
    const without = (h: HousePackage) => {
      h.elements = h.elements.filter((e) => e.id !== "room/tv");
    };
    next(without);
    const back = next((h) => {
      find(h, "room/tv").absent = "removed";
    });
    expect(back.restored).toEqual([]);
    expect(item("room/tv").removed).toBe(true);
    expect(waiting(readHouse(db).arrangement).size).toBe(0);
  });
  test("without the wall something was put on: it stays where it is, and can still be moved and undone", () => {
    apply({ kind: "move", element: "room/table", placement: west });
    const [table, tv] = [placeOf("room/table"), placeOf("room/tv")];
    apply({ kind: "add", space: "room", name: "Nuova", placement: { ...west, s: 200 }, modules: sockets("socket") });
    expect(next(renameWest).unplaced).toEqual(["room/table", "room/tv", "room/added-plate-01"]);
    expect([placeOf("room/table"), placeOf("room/tv")]).toEqual([table, tv]);
    const known = new Set(edits.read().walls.map((w) => w.id));
    for (const id of ["room/table", "room/tv", "room/added-plate-01"]) {
      const { placement } = item(id);
      expect(placement).toMatchObject({ kind: "wall", wall: "room/west-new" });
      expect(placement!.kind === "wall" && known.has(placement!.wall)).toBe(true);
    }
    edits.undo(edits.read().changes[0]!.id);
    edits.undo(edits.read().changes[1]!.id);
    expect(readHouse(db).arrangement.moved).toEqual([]);
  });
  test("a place on a wall that is gone may come back by undoing", () => {
    apply({ kind: "move", element: "room/table", placement: west });
    const there = placeOf("room/table");
    apply({ kind: "move", element: "room/table", placement: { kind: "free", x: 250, y: 150, z: 0, rotation: 0 } });
    next(renameWest);
    edits.undo(last().id);
    expect(placeOf("room/table")).toEqual(there);
    expect(item("room/table").placement).toMatchObject({ wall: "room/west-new" });
  });
  test("a place is the same however it is measured: later corrections are seen", () => {
    apply({ kind: "move", element: "room/table", placement: west });
    const { x, y, rotation } = placeOf("room/table")!,
      moveBoth = (to: object) => (h: HousePackage) => {
        for (const id of ["room/table", "room/tv"]) Object.assign(find(h, id).placement!, to);
      };
    expect(next(moveBoth({ x, y, rotation })).settled).toEqual(["room/table", "room/tv"]);
    next(moveBoth({ x: x + 60, y, rotation }));
    expect(readHouse(db).arrangement.moved).toEqual([]);
    expect(item("room/table").placement).toMatchObject({ x: x + 60 });
  });
  test("what is new on a moved piece of furniture goes where the furniture is", () => {
    apply({ kind: "move", element: "room/table", placement: { kind: "free", x: 250, y: 150, z: 0, rotation: 90 } });
    next((h) => {
      const vase = { ...find(h, "room/tv"), name: "Vaso", size: [10, 10, 20] as [number, number, number] };
      h.elements.push(
        {
          ...vase,
          id: "room/flower",
          placement: { kind: "free", x: 110, y: 100, z: 95, rotation: 0 },
          supportedBy: "room/vase",
        },
        { ...vase, id: "room/vase", placement: { kind: "free", x: 110, y: 100, z: 75, rotation: 0 } },
      );
    });
    expect(placeOf("room/vase")).toMatchObject({ x: 250, y: 160, z: 230, rotation: 90 });
    expect(placeOf("room/flower")).toMatchObject({ x: 250, y: 160, z: 250, rotation: 90 });
  });
  test("a corrected plate appears, if nobody changed it here", () => {
    link("room/socket-01", 2, "switch.right");
    apply({
      kind: "plate",
      element: "room/switch-01",
      modules: [{ ...item("room/switch-01").modules[0]!, name: "Mio" }],
    });
    const three = (h: HousePackage) => {
      find(h, "room/socket-01").modules = [{ kind: "socket" }, { kind: "tv" }, { kind: "socket" }];
    };
    next((h) => {
      three(h);
      find(h, "room/switch-01").modules.push({ kind: "blank" });
    });
    expect(item("room/socket-01").modules.map((m) => m.kind)).toEqual(["socket", "tv", "socket"]);
    expect(links()).toEqual([{ element: "room/socket-01", place: 2, entity: "switch.right" }]);
    expect(readHouse(db).arrangement.plates.map((p) => p.id)).toEqual(["room/switch-01"]); // the owner's stays
    expect(item("room/switch-01").modules).toMatchObject([{ kind: "key", name: "Mio" }]);
    // one socket is left, and the link was on the other
    next((h) => {
      find(h, "room/socket-01").modules = [{ kind: "socket" }];
    });
    expect(links()).toHaveLength(1);
    expect(item("room/socket-01").modules).toHaveLength(3);
    db.$client.prepare("delete from ha_link").run();
    link("room/socket-01", 0, "switch.left");
    next(three); // the drawing and what is here agree again
    next((h) => {
      find(h, "room/socket-01").modules = [{ kind: "socket" }];
    });
    expect(links()).toEqual([{ element: "room/socket-01", place: null, entity: "switch.left" }]);
  });
  test("what was removed here and is gone from the model waits no more, and does not come back without a body", () => {
    apply({ kind: "remove", element: "room/tv" });
    const without = (h: HousePackage) => {
      h.elements = h.elements.filter((e) => e.id !== "room/tv");
    };
    expect(next(without).removed).toEqual([]);
    expect(waiting(readHouse(db).arrangement).size).toBe(0);
    expect(last().state).toBe("covered");
    expect(() => edits.undo(last().id)).toThrow("error.changeCovered");
    expect(() => apply({ kind: "restore", element: "room/tv" })).toThrow("error.elementGone");
  });
});
