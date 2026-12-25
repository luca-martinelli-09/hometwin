import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import * as schema from "./schema.ts";

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };
export const MIGRATIONS = fileURLToPath(new URL("./migrations", import.meta.url));
const KEEP = 14;

export function openDatabase(dataDir: string): Db {
  const copies = join(dataDir, "backups");
  mkdirSync(copies, { recursive: true });
  for (const dir of [dataDir, copies])
    for (const f of readdirSync(dir)) if (/\.part(-wal|-shm|-journal)?$/.test(f)) rmSync(join(dir, f)); // cut short by a crash
  const client = new Database(join(dataDir, "casa.db"));
  client.pragma("journal_mode = WAL");
  client.pragma("foreign_keys = ON");
  return drizzle({ client, schema });
}

export const hasTable = (db: Db, name: string) =>
  !!db.$client.prepare("select 1 from sqlite_master where type = 'table' and name = ?").get(name);
export const isEmpty = (db: Db) => !hasTable(db, "model_import");

/** Migrations not yet applied. Throws when the database comes from a newer version of the app. */
export function pendingMigrations(db: Db, folder = MIGRATIONS) {
  const files = readMigrationFiles({ migrationsFolder: folder });
  const applied = hasTable(db, "__drizzle_migrations")
    ? (db.$client.prepare("select created_at from __drizzle_migrations").pluck().all() as (number | string)[]).map(
        Number,
      )
    : [];
  const last = Math.max(0, ...applied);
  if (last > Math.max(...files.map((f) => f.folderMillis)))
    throw new Error(
      "The database was written by a newer version of the app: start that version, or restore a copy from /data/backups.",
    );
  return files.filter((f) => f.folderMillis > last);
}

/** Same table and order as drizzle's own migrator, but the reference check runs before the commit: a bad migration leaves nothing behind. */
export function migrate(db: Db, folder = MIGRATIONS) {
  const { $client: client } = db;
  client.pragma("foreign_keys = OFF"); // SQLite ignores this inside a transaction, and rebuilding a table needs it
  try {
    client
      .transaction(() => {
        const files = pendingMigrations(db, folder);
        client.exec(
          "create table if not exists __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)",
        );
        for (const file of files) {
          for (const statement of file.sql) client.exec(statement);
          client
            .prepare("insert into __drizzle_migrations (hash, created_at) values (?, ?)")
            .run(file.hash, file.folderMillis);
        }
        const broken = client.pragma("foreign_key_check") as { table: string }[];
        if (broken.length)
          throw new Error(`Migration leaves ${broken.length} broken references, first in "${broken[0]!.table}"`);
      })
      .immediate();
  } finally {
    client.pragma("foreign_keys = ON");
  }
}

/** Who is signed in changes at every use, and is nobody's business: a copy is about the house. */
function forgetSessions(file: string) {
  const copy = new Database(file);
  try {
    copy.pragma("journal_mode = DELETE"); // no other files beside it
    if (copy.prepare("select 1 from sqlite_master where name = 'session'").get()) copy.exec("delete from session");
    copy.exec("vacuum");
  } finally {
    copy.close();
  }
}

/**
 * Consistent copy of the live database in backups/<kind>-<label>.db; keeps the last 14 of each kind.
 * When nothing changed since the last one it returns that: a server that keeps restarting must not push the good copies out.
 */
export async function backup(db: Db, dataDir: string, kind: "daily" | "before-update", label: string) {
  const dir = join(dataDir, "backups"),
    file = join(dir, `${kind}-${label}.db`),
    part = `${file}.part`;
  const copies = () =>
    readdirSync(dir)
      .filter((f) => f.startsWith(`${kind}-`) && f.endsWith(".db"))
      .sort();
  rmSync(part, { force: true });
  await db.$client.backup(part);
  forgetSessions(part);
  const last = copies().at(-1);
  if (last && readFileSync(join(dir, last)).equals(readFileSync(part))) {
    rmSync(part);
    return join(dir, last);
  }
  renameSync(part, file); // never leaves half a copy under a good name
  for (const f of copies().slice(0, -KEEP)) rmSync(join(dir, f));
  return file;
}

export async function dailyBackup(db: Db, dataDir: string, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  if (!existsSync(join(dataDir, "backups", `daily-${day}.db`))) await backup(db, dataDir, "daily", day);
}
