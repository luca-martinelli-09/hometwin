import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import Database from "better-sqlite3";
import { onTestFinished } from "vitest";
import { lastImport } from "../server/importModel.ts";
import { prepare } from "../server/prepare.ts";
import { createTransfer } from "../server/transfer.ts";
import type { HousePackage } from "../shared/housePackage.ts";

export function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "casa-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
/** The file the generator makes: null leaves a part out. */
export function writeModel(dir: string, model: unknown, change: Record<string, Buffer | null> = {}) {
  const file = join(dir, "model.house"),
    parts: Record<string, Buffer | null> = { "house.json": Buffer.from(JSON.stringify(model)) };
  for (const n of [0, 1, 2, 3]) {
    parts[`level-${n}.json`] = Buffer.from(`{"vertices":${n}}`);
    parts[`level-${n}.bin.gz`] = gzipSync(`light ${n}`);
  }
  rmSync(file, { force: true });
  const db = new Database(file);
  db.exec("create table model_file (name text primary key, data blob not null)");
  for (const [name, data] of Object.entries({ ...parts, ...change }))
    if (data) db.prepare("insert into model_file values (?, ?)").run(name, data);
  db.close();
  return file;
}
/** Starts the app's data and imports a file, as from the page. */
export async function load(dataDir: string, file: string, migrations?: string) {
  const copies = () => readdirSync(join(dataDir, "backups")),
    { db } = await prepare(dataDir, migrations),
    before = lastImport(db)?.id,
    had = copies();
  await createTransfer(db, dataDir).importFile(file);
  const now = lastImport(db)!;
  return {
    db,
    imported: now.id === before ? null : now.summary,
    backup: copies().find((f) => !had.includes(f)) ?? null,
  };
}
/** One room with a lamp, a table with a TV on it, a two-key plate and a lamp in the garden. */
export function smallHouse(change: (h: HousePackage) => void = () => {}, version = "0000000000000001"): HousePackage {
  const corners = [
    [0, 0],
    [400, 0],
    [400, 300],
    [0, 300],
  ] as [number, number][];
  const base = { note: "", source: "estimated" as const, supportedBy: null, modules: [] };
  const h: HousePackage = {
    version,
    format: 1,
    name: "Casa di prova",
    location: { lat: 41.9, lon: 12.5, yAxisAzimuth: 0 },
    levels: [3, 2, 1, 0].map((id) => ({ id, name: `Livello ${id}`, z: id * 100 })),
    spaces: [
      {
        id: "room",
        level: 3,
        storey: "first-floor",
        name: "Stanza",
        z: 155,
        height: 270,
        area: 12,
        source: "measured",
        note: "",
        outline: corners,
        walls: ["south", "east", "north", "west"].map((name, i) => ({
          id: `room/${name}`,
          name,
          x0: corners[(i + 1) % 4]![0],
          y0: corners[(i + 1) % 4]![1],
          x1: corners[i]![0],
          y1: corners[i]![1],
          curved: false,
        })),
      },
    ],
    products: [
      { id: "ceiling-lamp", name: "Plafoniera", ifcClass: "IfcLightFixture", ifcType: "POINTSOURCE", movable: false },
      { id: "table", name: "Tavolo", ifcClass: "IfcFurniture", ifcType: "TABLE", movable: true },
      { id: "plate", name: "Interruttore", ifcClass: "IfcSwitchingDevice", ifcType: "TOGGLESWITCH", movable: true },
    ],
    elements: [
      {
        ...base,
        id: "room/lamp",
        product: "ceiling-lamp",
        space: "room",
        name: "Plafoniera",
        size: [30, 30, 10],
        placement: { kind: "free", x: 200, y: 150, z: 260, rotation: 0 },
        light: { lumen: 800, kelvin: 3000, color: null, tunable: false },
      },
      {
        ...base,
        id: "garden/lamp",
        product: "ceiling-lamp",
        space: null,
        name: "Faretto",
        size: [10, 10, 10],
        placement: { kind: "free", x: -200, y: 0, z: 200, rotation: 0 },
        light: { lumen: 500, kelvin: 4000, color: null, tunable: false },
      },
      {
        ...base,
        id: "room/table",
        product: "table",
        space: "room",
        name: "Tavolo",
        size: [120, 80, 75],
        placement: { kind: "free", x: 100, y: 100, z: 0, rotation: 0 },
      },
      {
        ...base,
        id: "room/tv",
        product: "table",
        space: "room",
        name: "Televisore",
        size: [90, 20, 60],
        placement: { kind: "free", x: 100, y: 100, z: 75, rotation: 0 },
        supportedBy: "room/table",
      },
      {
        ...base,
        id: "room/switch-01",
        product: "plate",
        space: "room",
        name: "Interruttore doppio",
        size: [12, 1, 8],
        placement: { kind: "wall", wall: "room/south", s: 50, z: 105, offset: 0 },
        modules: [
          { kind: "key", name: "", keyKind: "switch", function: "", confirmed: true, controls: ["room/lamp"] },
          { kind: "blank" },
          {
            kind: "key",
            name: "",
            keyKind: "button",
            function: "",
            confirmed: false,
            controls: ["room/lamp", "garden/lamp"],
          },
        ],
      },
    ],
  };
  change(h);
  return h;
}

/** The small house, with a double socket and a garage door. */
export const houseWithDevices = (version?: string) =>
  smallHouse((h) => {
    h.products.push(
      { id: "outlet", name: "Presa", ifcClass: "IfcOutlet", ifcType: "POWEROUTLET", movable: true },
      { id: "tv", name: "Televisore", ifcClass: "IfcAudioVisualAppliance", ifcType: "DISPLAY", movable: true },
      { id: "garage-door", name: "Portone", ifcClass: "IfcDoor", ifcType: "GATE", movable: false },
    );
    h.elements.find((e) => e.id === "room/tv")!.product = "tv";
    const plain = { note: "", source: "estimated" as const, supportedBy: null, size: null, placement: null };
    h.elements.push(
      {
        ...plain,
        id: "room/socket-01",
        product: "outlet",
        space: "room",
        name: "Presa doppia",
        modules: [{ kind: "socket" }, { kind: "blank" }, { kind: "socket" }],
      },
      { ...plain, id: "garden/gate", product: "garage-door", space: null, name: "Cancello", modules: [] },
    );
  }, version);
