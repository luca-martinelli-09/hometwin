import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { backup, dailyBackup, MIGRATIONS } from "../server/db/database.ts";
import { session } from "../server/db/schema.ts";
import { prepare } from "../server/prepare.ts";
import { load, smallHouse, tempDir, writeModel } from "./fixtures.ts";

/** A copy of the real migrations with one more. */
function withMigration(statements: string) {
  const dir = tempDir(),
    journal = join(dir, "meta/_journal.json");
  cpSync(MIGRATIONS, dir, { recursive: true });
  const j = JSON.parse(readFileSync(journal, "utf8")),
    idx = j.entries.length;
  j.entries.push({ idx, version: "6", when: Date.now() + 1e9, tag: "9999_test", breakpoints: true });
  writeFileSync(journal, JSON.stringify(j));
  writeFileSync(join(dir, "9999_test.sql"), statements);
  return dir;
}
const count = (db: Awaited<ReturnType<typeof load>>["db"], what: string) =>
  db.$client.prepare(`select count(*) from ${what}`).pluck().get();

test("a new migration keeps the data and makes a copy first", async () => {
  const data = tempDir(),
    model = writeModel(tempDir(), smallHouse());
  (await load(data, model)).db.$client.close();
  const next = await load(data, model, withMigration("alter table element add column brand text;"));
  expect(count(next.db, "element where brand is null")).toBe(5);
  expect(next.imported).toBeNull();
  expect(readdirSync(join(data, "backups"))).toEqual([expect.stringMatching(/^before-update/)]);
});

test.each([
  [
    "with an error",
    "alter table element add column brand text;\n--> statement-breakpoint\ninsert into nowhere values (1);",
    /no such table/,
  ],
  ["that breaks references", "delete from product_type;", /broken references/],
])("a migration %s changes nothing", async (_, statements, reason) => {
  const data = tempDir(),
    model = writeModel(tempDir(), smallHouse());
  (await load(data, model)).db.$client.close();
  await expect(load(data, model, withMigration(statements))).rejects.toThrow(reason);
  const { db } = await load(data, model);
  expect(count(db, "product_type")).toBe(3);
  expect(count(db, "pragma_table_info('element') where name = 'brand'")).toBe(0);
});

test("refuses data written by a newer version", async () => {
  const data = tempDir(),
    model = writeModel(tempDir(), smallHouse());
  (await load(data, model, withMigration("create table later (id integer);"))).db.$client.close();
  await expect(load(data, model)).rejects.toThrow(/newer version/);
});

test("keeps the last 14 copies of each kind", async () => {
  const data = tempDir(),
    { db } = await load(data, writeModel(tempDir(), smallHouse()));
  await dailyBackup(db, data);
  for (let i = 10; i < 30; i++) {
    db.$client.prepare("update element set note = ? where id = 'room/tv'").run(`${i}`);
    await backup(db, data, "before-update", `2026-01-${i}`);
  }
  const files = readdirSync(join(data, "backups"));
  expect(files.filter((f) => f.startsWith("before-update"))).toHaveLength(14);
  expect(files).toContain("before-update-2026-01-29.db");
  expect(files.filter((f) => f.startsWith("daily"))).toHaveLength(1);
});

test("somebody who only uses the app does not make another copy, and a copy signs nobody in", async () => {
  const data = tempDir(),
    { db } = await load(data, writeModel(tempDir(), smallHouse())),
    row = { id: "x", userId: "anna", name: "Anna", admin: true, app: "http://casa", token: Buffer.from("a secret") };
  db.insert(session)
    .values({ ...row, checkedAt: new Date(0) })
    .run();
  const day = (n: number) => dailyBackup(db, data, new Date(Date.UTC(2026, 0, n)));
  for (let n = 1; n <= 4; n++) {
    db.update(session)
      .set({ checkedAt: new Date(n * 1000) })
      .run();
    await day(n);
  }
  const dir = join(data, "backups");
  expect(readdirSync(dir)).toEqual(["daily-2026-01-01.db"]);
  expect(readFileSync(join(dir, "daily-2026-01-01.db")).includes("a secret")).toBe(false);
  expect(db.select().from(session).all()).toHaveLength(1); // still in
  db.$client.prepare("update element set note = 'new' where id = 'room/tv'").run();
  await day(5);
  expect(readdirSync(dir)).toEqual(["daily-2026-01-01.db", "daily-2026-01-05.db"]);
});

test("an update that keeps failing does not push the good copies out", async () => {
  const data = tempDir();
  (await load(data, writeModel(tempDir(), smallHouse()))).db.$client.close();
  const migrations = withMigration("alter table nowhere add column brand text;"),
    messages: string[] = [];
  for (let i = 0; i < 4; i++) await prepare(data, migrations).catch((e: Error) => messages.push(e.message));
  const copies = readdirSync(join(data, "backups"));
  expect(copies).toHaveLength(1);
  expect(messages).toHaveLength(4);
  for (const m of messages) expect(m).toContain(copies[0]);
});
