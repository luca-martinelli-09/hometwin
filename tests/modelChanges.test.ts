import { join } from "node:path";
import Database from "better-sqlite3";
import { beforeEach, expect, test } from "vitest";
import type { Db } from "../server/db/database.ts";
import { createEdits, editRequest } from "../server/edits.ts";
import { readHouse } from "../server/house.ts";
import { importModel } from "../server/importModel.ts";
import { modelChanges } from "../server/modelChanges.ts";
import { createTransfer } from "../server/transfer.ts";
import type { Edit, PlateModule } from "../shared/edits.ts";
import { blankModule, waiting } from "../shared/edits.ts";
import type { HousePackage } from "../shared/housePackage.ts";
import { houseWithDevices, load, tempDir, writeModel } from "./fixtures.ts";

const V2 = "0000000000000002";
function house(version?: string, change: (h: HousePackage) => void = () => {}) {
  const h = houseWithDevices(version),
    socket = h.elements.find((e) => e.id === "room/socket-01")!;
  socket.size = [11.5, 1.5, 7.5];
  socket.placement = { kind: "wall", wall: "room/east", s: 20, z: 30, offset: 0 };
  change(h);
  return h;
}
let db: Db, dir: string;
beforeEach(async () => {
  dir = tempDir();
  ({ db } = await load(dir, writeModel(dir, house())));
});
const apply = (edit: Edit) => createEdits(db).apply(editRequest.parse(edit)),
  sockets = (...kinds: PlateModule["kind"][]) => kinds.map(blankModule),
  south = { kind: "wall" as const, wall: "room/south", s: 200, z: 30, offset: 0 };

test("nothing to say when the house is as the model has it", () => {
  expect(modelChanges(db)).toEqual({ format: 1, model: "0000000000000001", moved: [], absent: {}, plates: [] });
});

test("tells where things are, with what stands on them", () => {
  apply({ kind: "move", element: "room/table", placement: { kind: "free", x: 250, y: 150, z: 0, rotation: 0 } });
  expect(modelChanges(db).moved).toEqual([
    { id: "room/table", placement: { kind: "free", x: 250, y: 150, z: 0, rotation: 0 } },
    { id: "room/tv", placement: { kind: "wall", wall: "room/north", s: 205, z: 75, offset: 140 } },
  ]);
});

test("tells what was taken away and what is hidden, with what stands on it", () => {
  apply({ kind: "hide", element: "room/table" });
  apply({ kind: "remove", element: "room/switch-01" });
  expect(modelChanges(db).absent).toEqual({
    "room/table": "hidden",
    "room/tv": "hidden",
    "room/switch-01": "removed",
  });
});

test("what was moved and then taken away is remembered where it was left", () => {
  apply({ kind: "move", element: "room/tv", placement: { ...south, z: 0 } });
  apply({ kind: "remove", element: "room/tv" });
  expect(modelChanges(db)).toMatchObject({
    moved: [{ id: "room/tv", placement: { wall: "room/south", s: 200 } }],
    absent: { "room/tv": "removed" },
  });
});

test("tells the plates that the model has not, with their keys", () => {
  const key = { ...blankModule("key"), name: "Tavolo", lights: ["room/lamp"] };
  apply({ kind: "add", space: "room", name: "Presa nuova", placement: south, modules: sockets("socket") });
  apply({ kind: "add", space: "room", name: "Sbagliata", placement: south, modules: sockets("socket") });
  apply({ kind: "remove", element: "room/added-plate-02" });
  apply({ kind: "plate", element: "room/socket-01", modules: [...sockets("socket", "blank", "tv"), key] });
  expect(modelChanges(db)).toMatchObject({
    moved: [],
    absent: {},
    plates: [
      {
        id: "room/socket-01",
        space: "room",
        size: [13.9, 1.6, 8],
        placement: { wall: "room/east", s: 20 },
        modules: [{ kind: "socket" }, { kind: "blank" }, { kind: "tv" }, { kind: "key", lights: ["room/lamp"] }],
      },
      { id: "room/added-plate-01", name: "Presa nuova", size: [8, 1.6, 8], placement: south },
    ],
  });
});

test("a plate changed and then taken away is told as it was left", () => {
  apply({ kind: "plate", element: "room/socket-01", modules: sockets("socket") });
  apply({ kind: "remove", element: "room/socket-01" });
  expect(modelChanges(db)).toMatchObject({
    absent: { "room/socket-01": "removed" },
    plates: [{ id: "room/socket-01", modules: [{ kind: "socket" }] }],
  });
});

test("a place on a wall that is gone is measured from those that are there", () => {
  apply({
    kind: "move",
    element: "room/table",
    placement: { kind: "wall", wall: "room/west", s: 50, z: 0, offset: 5 },
  });
  const renamed = house(V2, (h) => {
    Object.assign(h.spaces[0]!.walls[3]!, { id: "room/west-new", name: "west-new" });
  });
  importModel(db, renamed);
  expect(modelChanges(db).moved[0]!.placement).toMatchObject({ wall: "room/west-new" });
});

test("what the model lost is left out", () => {
  apply({ kind: "move", element: "room/tv", placement: { ...south, z: 0 } });
  importModel(
    db,
    house(V2, (h) => {
      h.elements = h.elements.filter((e) => e.id !== "room/tv");
    }),
  );
  expect(modelChanges(db)).toMatchObject({ moved: [], absent: {} });
});

test("it travels in the exported file", () => {
  apply({ kind: "hide", element: "room/tv" });
  const file = join(dir, "export.house");
  createTransfer(db, dir).exportTo(file);
  const copy = new Database(file, { readonly: true });
  const row = copy.prepare("select data from model_file where name = 'changes.json'").pluck().get() as Buffer;
  copy.close();
  expect(JSON.parse(row.toString())).toEqual(modelChanges(db));
});

test("once the model has it all, nothing waits and everything else is still there", () => {
  apply({ kind: "add", space: "room", name: "Presa nuova", placement: south, modules: sockets("socket") });
  apply({ kind: "move", element: "room/table", placement: { kind: "free", x: 250, y: 150, z: 0, rotation: 0 } });
  apply({ kind: "hide", element: "room/tv" });
  apply({ kind: "remove", element: "room/switch-01" });
  db.$client.exec(
    "insert into ha_link (element_id, entity_id, role) values ('room/added-plate-01', 'switch.new', 'control'), ('room/tv', 'media_player.tv', 'control'); insert into shortcut (position, kind, element_id) values (0, 'element', 'room/added-plate-01')",
  );
  const links = () => db.$client.prepare("select * from ha_link order by id").all(),
    accesses = () => db.$client.prepare("select * from shortcut").all(),
    before = [links(), accesses()],
    { moved, absent, plates } = modelChanges(db);
  expect(waiting(readHouse(db).arrangement).size).toBe(4);
  importModel(
    db,
    house(V2, (h) => {
      for (const m of moved) h.elements.find((e) => e.id === m.id)!.placement = m.placement;
      for (const [id, why] of Object.entries(absent)) h.elements.find((e) => e.id === id)!.absent = why;
      for (const p of plates)
        h.elements.push({
          id: p.id,
          product: "outlet",
          space: p.space,
          name: p.name,
          note: "",
          source: "owner",
          size: p.size,
          placement: p.placement,
          supportedBy: null,
          modules: [{ kind: "socket" }],
        });
    }),
  );
  expect(waiting(readHouse(db).arrangement).size).toBe(0);
  expect([links(), accesses()]).toEqual(before);
  expect(readHouse(db).arrangement).toMatchObject({
    moved: [],
    plates: [],
    gone: ["room/switch-01"],
    hidden: ["room/tv"],
  });
  expect(modelChanges(db)).toMatchObject({ moved: [], plates: [], absent });
});
