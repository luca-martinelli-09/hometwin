import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import Database from "better-sqlite3";
import { expect, onTestFinished, test, vi } from "vitest";
import { buildApp } from "../server/app.ts";
import { prepare } from "../server/prepare.ts";
import { houseWithDevices, smallHouse, tempDir, writeModel } from "./fixtures.ts";
import { inItalian } from "./inItalian.ts";

const SAME = { "sec-fetch-site": "same-origin" },
  FILE = { ...SAME, "content-type": "application/octet-stream" };
const V1 = "0000000000000001",
  V2 = "0000000000000002";
const BROKEN = Buffer.from("X{}");

async function empty() {
  const dataDir = tempDir(),
    { db } = await prepare(dataDir),
    app = buildApp({ db, dataDir, webDir: tempDir() });
  onTestFinished(() => app.close());
  const send = async (file: string | Buffer, query = "") => {
    const r = await app.inject({
      method: "POST",
      url: `/api/import${query}`,
      headers: FILE,
      payload: typeof file === "string" ? readFileSync(file) : file,
    });
    return { status: r.statusCode, ...inItalian(r.json()) };
  };
  /** Without the edition, which is another one every time. */
  const house = async () => {
      const { data } = (await app.inject({ url: "/api/house", headers: SAME })).json();
      return data && { ...data, edition: undefined };
    },
    download = async () => (await app.inject({ url: "/api/export", headers: SAME })).rawPayload;
  return { app, db, dataDir, send, house, download };
}
const leftovers = (dir: string) => readdirSync(dir).filter((f) => f.includes(".part"));

test("a new app has no house until one is imported", async () => {
  const { app, dataDir, send, house } = await empty();
  expect(await house()).toBeNull();
  const nothing = await app.inject({ url: "/api/export", headers: SAME });
  expect([nothing.statusCode, inItalian(nothing.json()).error]).toEqual([409, "Non c'è ancora una casa da esportare."]);
  expect(await send(writeModel(tempDir(), smallHouse()))).toEqual({
    status: 200,
    success: true,
    data: { whole: false, added: 5, removed: [], restored: 0, shifted: [], settled: 0 },
  });
  expect((await house()).name).toBe("Casa di prova");
  expect((await app.inject({ url: "/model/0000000000000001/level-2.json", headers: SAME })).json()).toEqual({
    vertices: 2,
  });
  expect(leftovers(dataDir)).toEqual([]);
});

test("export and import: the same house in another app, in one self-contained file", async () => {
  const first = await empty();
  await first.send(writeModel(tempDir(), houseWithDevices()));
  first.db.$client.exec(
    "update element set name = 'Lampadario' where id = 'room/lamp'; insert into ha_link (element_id, entity_id, role) values ('room/lamp', 'light.a', 'control'); update space set ha_area_id = 'kitchen'",
  );
  const r = await first.app.inject({ url: "/api/export", headers: SAME });
  expect(r.headers).toMatchObject({
    "content-disposition": expect.stringMatching(/^attachment; filename="house-\d{4}-\d\d-\d\d\.house"$/),
    "content-length": String(r.rawPayload.length),
    "cache-control": "no-store",
  });
  expect(leftovers(first.dataDir)).toEqual([]);
  expect(r.rawPayload[18]).toBe(1); // no companion files needed to read it

  const second = await empty();
  expect(await second.send(r.rawPayload)).toMatchObject({ status: 200, data: { whole: true } });
  expect(await second.house()).toEqual(await first.house());
  const rows = (db: typeof first.db) =>
    ["element", "plate_module", "key_control", "placement", "ha_link", "space", "model_import"].map((t) =>
      db.$client.prepare(`select * from ${t}`).all(),
    );
  expect(rows(second.db)).toEqual(rows(first.db));
  expect((await second.house()).lights[0].name).toBe("Lampadario");
  // and it goes on living
  second.db.$client.exec("insert into ha_link (element_id, entity_id, role) values ('room/tv', 'x.y', 'control')");
});

test("a whole copy replaces what is there only when confirmed, and a copy of before stays", async () => {
  const { db, dataDir, send, house, download } = await empty();
  await send(writeModel(tempDir(), smallHouse()));
  const old = await download();
  db.$client.exec("update element set name = 'Nuovo nome' where id = 'room/lamp'");
  await send(writeModel(tempDir(), smallHouse(undefined, V2)));
  expect(await send(old)).toMatchObject({ status: 428, success: false });
  expect(await house()).toMatchObject({ modelVersion: V2, lights: [{ name: "Nuovo nome" }, {}] });
  const before = readdirSync(join(dataDir, "backups")).length;
  expect(await send(old, "?replace=true")).toMatchObject({ status: 200, data: { whole: true } });
  expect(await house()).toMatchObject({ modelVersion: "0000000000000001", lights: [{ name: "Plafoniera" }, {}] });
  expect(readdirSync(join(dataDir, "backups")).length).toBe(before + 1);
  expect(readdirSync(join(dataDir, "model"))).toEqual([V1, V2]); // the one of before stays, for the copy
});

test("the copy made before an import can be put back, even when the 3D model was another", async () => {
  const { app, db, dataDir, send, house } = await empty();
  await send(writeModel(tempDir(), smallHouse()));
  db.$client.exec("update element set name = 'Lampadario' where id = 'room/lamp'");
  await send(writeModel(tempDir(), smallHouse(undefined, V2)));
  const copy = join(dataDir, "backups", readdirSync(join(dataDir, "backups"))[0]!);
  expect(await send(copy)).toMatchObject({ status: 428 }); // the page always asks once without replacing
  expect(await send(copy, "?replace=true")).toMatchObject({ status: 200 });
  expect(await house()).toMatchObject({ modelVersion: V1, lights: [{ name: "Lampadario" }, {}] });
  expect((await app.inject({ url: `/model/${V1}/level-2.json`, headers: SAME })).statusCode).toBe(200);
});

test("a new 3D model changes only the model", async () => {
  const { db, send, house } = await empty();
  await send(writeModel(tempDir(), smallHouse()));
  db.$client.exec(
    "update element set name = 'Lampadario' where id = 'room/lamp'; insert into ha_link (element_id, entity_id, role) values ('room/lamp', 'light.a', 'control'), ('room/tv', 'media_player.b', 'control')",
  );
  const links = () => db.$client.prepare("select element_id, entity_id, role from ha_link order by id").all(),
    linked = links();
  expect(linked).toHaveLength(2);
  const next = smallHouse((h) => {
    h.elements = h.elements.filter((e) => e.id !== "room/tv");
  }, V2);
  expect(await send(writeModel(tempDir(), next))).toMatchObject({
    status: 200,
    data: { whole: false, added: 0, removed: ["Televisore"], restored: 0, shifted: [] },
  });
  expect(await house()).toMatchObject({ modelVersion: V2, lights: [{ name: "Lampadario" }, {}] });
  expect(await send(writeModel(tempDir(), smallHouse(undefined, "0000000000000003")))).toMatchObject({
    data: { added: 0, removed: [], restored: 1, shifted: [] },
  });
  expect(links()).toEqual(linked); // also those of what was away for a while
});

test("says how many changes the new 3D model has", async () => {
  const { app, send } = await empty();
  await send(writeModel(tempDir(), smallHouse()));
  for (const element of ["room/table", "room/switch-01"])
    await app.inject({ method: "POST", url: "/api/edits", headers: SAME, payload: { kind: "hide", element } });
  const next = smallHouse((h) => {
    h.elements.find((e) => e.id === "room/table")!.absent = "hidden";
  }, V2);
  expect(await send(writeModel(tempDir(), next))).toMatchObject({ status: 200, data: { settled: 1 } });
  const without = smallHouse((h) => {
    h.elements = h.elements.filter((e) => e.id !== "room/switch-01");
  }, "0000000000000003");
  expect(await send(writeModel(tempDir(), without))).toMatchObject({
    data: { settled: 0, removed: [expect.anything()] },
  });
});

test("the same 3D model again changes nothing and makes no copy", async () => {
  const { dataDir, send } = await empty(),
    file = writeModel(tempDir(), smallHouse());
  await send(file);
  expect(await send(file)).toMatchObject({ status: 200, data: { whole: false, added: 0, removed: [] } });
  expect(readdirSync(join(dataDir, "backups"))).toEqual([]);
});

test("the same 3D model again repairs a damaged one", async () => {
  const { app, dataDir, send } = await empty(),
    file = writeModel(tempDir(), smallHouse());
  await send(file);
  writeFileSync(join(dataDir, "model", V1, "level-3.bin.gz"), "");
  await send(file);
  const r = await app.inject({ url: `/model/${V1}/level-3.bin`, headers: SAME });
  expect(gunzipSync(r.rawPayload).toString()).toBe("light 3");
});

test("a file from an older version of the app is brought up to date", async () => {
  const first = await empty(),
    second = await empty();
  await first.send(writeModel(tempDir(), houseWithDevices()));
  const file = join(tempDir(), "old.house");
  writeFileSync(file, await first.download());
  const d = new Database(file);
  d.exec(
    "drop table hidden_person; drop table session; drop table account_device; drop table account; alter table element drop column absent; alter table element drop column hidden; drop table change; drop table property; alter table element drop column drawn; drop table shortcut; drop table ha_link; alter table level drop column ha_floor_id; alter table space drop column ha_area_id; delete from __drizzle_migrations where created_at in (select created_at from __drizzle_migrations order by created_at desc limit 9)",
  );
  d.close();
  expect(await second.send(file)).toMatchObject({ status: 200, data: { whole: true } });
  expect(await second.house()).toEqual(await first.house());
});

test("a daily copy, without the model inside, can be put back", async () => {
  const { db, dataDir, send, house } = await empty();
  await send(writeModel(tempDir(), smallHouse()));
  const copy = join(tempDir(), "daily.db");
  await db.$client.backup(copy);
  db.$client.exec("update element set name = 'Sbagliato'");
  expect(await send(copy, "?replace=true")).toMatchObject({ status: 200 });
  expect((await house()).lights[0].name).toBe("Plafoniera");
  for (const v of [V2, "0000000000000003"]) await send(writeModel(tempDir(), smallHouse(undefined, v)));
  expect(await send(copy, "?replace=true")).toMatchObject({
    status: 409,
    error: expect.stringContaining("non contiene il modello 3D"),
  });
  expect(readdirSync(join(dataDir, "model"))).toEqual([V2, "0000000000000003"]);
});

test("files that are not a house leave everything as it was", async () => {
  const { db, dataDir, send, house, download } = await empty();
  await send(writeModel(tempDir(), smallHouse()));
  const before = await house(),
    good = await download();
  const altered = (sql: string) => {
    const file = join(tempDir(), "altered.house");
    writeFileSync(file, good);
    const d = new Database(file);
    d.pragma("foreign_keys = off");
    d.exec(sql);
    d.close();
    return file;
  };
  const other = join(tempDir(), "other.db"),
    d = new Database(other);
  d.exec("create table photos (id integer)");
  d.close();
  for (const [why, file, reason] of [
    ["a text", Buffer.from("not a database, but long enough to look like something"), /non contiene una casa/],
    ["nothing", Buffer.alloc(0), /non contiene una casa|Manca il file/],
    ["another database", other, /non contiene una casa/],
    ["cut in half", good.subarray(0, good.length / 2), /danneggiato|non contiene una casa/],
    ["a missing level", writeModel(tempDir(), smallHouse(undefined, V2), { "level-2.bin.gz": null }), /level-2.bin.gz/],
    ["a damaged level", writeModel(tempDir(), smallHouse(undefined, V2), { "level-2.json": BROKEN }), /danneggiato/],
    ["a damaged light", writeModel(tempDir(), smallHouse(undefined, V2), { "level-2.bin.gz": BROKEN }), /danneggiato/],
    ["a damaged room", altered("update space set outline = 'X' || outline"), /danneggiato/],
    [
      "blobs out of nothing",
      altered(
        "drop table model_file; create table model_file (name text, data blob as (zeroblob(1000))); insert into model_file (name) values ('house.json')",
      ),
      /non contiene una casa/,
    ],
    [
      "a small file that grows",
      altered(
        "drop table model_file; create table model_file (name text); with recursive n(i) as (select 1 union all select i + 1 from n where i < 6000) insert into model_file select 'x' || i from n; insert into model_file values ('house.json'); alter table model_file add column data blob default (x'" +
          "00".repeat(100_000) +
          "')",
      ),
      /danneggiato/,
    ],
    ["another format", writeModel(tempDir(), { ...smallHouse(undefined, V2), format: 9 }), /non è valido/],
    ["broken references", altered("delete from element where id = 'room/lamp'"), null],
    ["a trigger", altered("create trigger t after insert on element begin delete from element; end"), /non contiene/],
    ["a newer app", altered("insert into __drizzle_migrations (hash, created_at) values ('x', 9e15)"), /più nuova/],
    ["a path as a version", altered("update model_import set version = '../../x'"), /modello 3D/],
  ] as [string, string | Buffer, RegExp | null][]) {
    const r = await send(file, "?replace=true");
    expect([why, r.success]).toEqual([why, false]);
    if (reason) expect(r.error, why).toMatch(reason);
    expect(await house(), why).toEqual(before);
    expect(leftovers(dataDir), why).toEqual([]);
    expect(readdirSync(join(dataDir, "model")), why).toEqual(["0000000000000001"]);
  }
  expect(db.$client.pragma("foreign_key_check")).toEqual([]);
});

test("whoever is watching hears about the new house", async () => {
  const { app, send } = await empty();
  await app.listen({ port: 0, host: "127.0.0.1" });
  const stop = new AbortController(),
    r = await fetch(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/events`, {
      headers: SAME,
      signal: stop.signal,
    });
  onTestFinished(() => stop.abort());
  let heard = "";
  (async () => {
    for await (const chunk of r.body!.pipeThrough(new TextDecoderStream())) heard += chunk;
  })().catch(() => {});
  const editions = () => [...heard.matchAll(/"edition":"([^"]+)"/g)].map((m) => m[1]);
  await vi.waitFor(() => expect(editions()).toHaveLength(1));
  await send(writeModel(tempDir(), smallHouse()));
  await vi.waitFor(() => expect(editions()).toHaveLength(2));
  expect(editions()[1]).not.toBe(editions()[0]);
  // whoever asks for the house now gets the same mark: no need to open it again
  expect((await app.inject({ url: "/api/house", headers: SAME })).json().data.edition).toBe(editions()[1]);
});
