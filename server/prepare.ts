import type { Db } from "./db/database.ts";
import { backup, isEmpty, migrate, openDatabase, pendingMigrations } from "./db/database.ts";

/** Brings the database up to date before the first request: copy, then migrations, all or nothing. */
export async function prepare(dataDir: string, migrations?: string): Promise<{ db: Db; backup: string | null }> {
  const db = openDatabase(dataDir);
  let copy: string | null = null;
  try {
    if (pendingMigrations(db, migrations).length) {
      if (!isEmpty(db)) copy = await backup(db, dataDir, "before-update", stamp());
      migrate(db, migrations);
    }
    return { db, backup: copy };
  } catch (error) {
    db.$client.close();
    throw copy
      ? new Error(`The update failed: ${(error as Error).message}. The data as they were before it are in ${copy}`, {
          cause: error,
        })
      : error;
  }
}
export const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");
