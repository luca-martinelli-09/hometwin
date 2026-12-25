import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import Database from "better-sqlite3";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { z } from "zod";
import type { Imported } from "../shared/api.ts";
import { waiting } from "../shared/edits.ts";
import type { HousePackage } from "../shared/housePackage.ts";
import { housePackage } from "../shared/housePackage.ts";
import type { Db } from "./db/database.ts";
import { backup, hasTable, migrate, pendingMigrations } from "./db/database.ts";
import * as schema from "./db/schema.ts";
import { arrangementOf } from "./edits.ts";
import { readHouse } from "./house.ts";
import { importModel, lastImport } from "./importModel.ts";
import { modelChanges } from "./modelChanges.ts";
import { stamp } from "./prepare.ts";
import { RequestError } from "./reply.ts";

/**
 * A .house file is an SQLite database. The generator writes only the table model_file, with the 3D model;
 * an export has the whole database of the app beside it, and what the generator has to do to its house (changes.json).
 */
const LEVELS = [0, 1, 2, 3].map((n) => `level-${n}`),
  PARTS = ["house.json", ...LEVELS.flatMap((level) => [`${level}.json`, `${level}.bin.gz`])];
const NOT_OURS = "error.importNotOurs";
/** They belong to who uses this app, not to the house: in no export, and an import leaves them alone. */
const PERSONAL = ["session", "account", "account_device", "hidden_person"];
// the real ones: 37 MB and 29 MB; a tiny file can be written to become huge once read
const LARGEST_PART = 100_000_000,
  LARGEST_MODEL = 500_000_000;

export type Transfer = ReturnType<typeof createTransfer>;
interface Package {
  model: HousePackage;
  parts: Map<string, Buffer>;
}

export function createTransfer(db: Db, dataDir: string) {
  const models = join(dataDir, "model"),
    folder = (version: string) => join(models, version);
  let busy = false;
  mkdirSync(models, { recursive: true });

  /** null until a house is imported. */
  function modelVersion() {
    const version = lastImport(db)?.version;
    return version && existsSync(folder(version)) ? version : null;
  }

  /** None in the models made before the fires burned. */
  function fires(version: string) {
    return LEVELS.flatMap((level) => {
      const { effects = [] }: { effects?: { element: string; kind: string }[] } = JSON.parse(
        readFileSync(join(folder(version), `${level}.json`), "utf8"),
      );
      return effects.filter((e) => e.kind === "fire").map((e) => e.element);
    });
  }

  /** The file must be a copy of ours: it may be brought up to date, and it can be deleted afterwards. */
  async function importFile(file: string, replace = false): Promise<Imported> {
    if (busy) throw new RequestError("error.importBusy");
    busy = true;
    const known = lastImport(db),
      pending = waiting(arrangementOf(db)),
      had = readdirSync(models);
    try {
      const { whole, content } = inspect(file);
      if (whole && known && !replace) throw new RequestError("error.importWhole", 428);
      if (known && (whole || known.version !== content!.model.version))
        await backup(db, dataDir, "before-update", stamp());
      if (content) writeModel(content);
      const summary = whole ? restore(file) : importModel(db, content!.model),
        still = waiting(arrangementOf(db));
      const namesOf = (ids: string[] = []) =>
        db
          .select({ name: schema.element.name })
          .from(schema.element)
          .where(inArray(schema.element.id, ids))
          .all()
          .map((e) => e.name);
      return {
        whole,
        added: summary?.added.length ?? 0,
        removed: namesOf(summary?.removed),
        shifted: namesOf(summary?.shifted),
        restored: summary?.restored.length ?? 0,
        settled: whole ? 0 : [...pending].filter((id) => !still.has(id) && !summary?.removed.includes(id)).length,
      };
    } finally {
      // the model of before stays: the safety copy just made has no other
      const current = lastImport(db)?.version,
        keep = current === known?.version ? had : [current, known?.version];
      for (const f of readdirSync(models)) if (!keep.includes(f)) rmSync(folder(f), { recursive: true });
      busy = false;
    }
  }

  /** Reads and checks everything before anything is touched. */
  function inspect(file: string): { whole: boolean; content: Package | null } {
    const client = new Database(file);
    try {
      client.pragma("trusted_schema = off");
      const source: Db = drizzle({ client, schema });
      try {
        if (client.pragma("quick_check", { simple: true }) !== "ok") throw new RequestError("error.importDamaged");
      } catch (error) {
        throw error instanceof RequestError ? error : new RequestError(NOT_OURS);
      }
      // what we never write, and could run or grow while it is read; hidden > 1: a generated column
      const extra = client
        .prepare(
          "select 1 from sqlite_master where type in ('trigger', 'view') union all select 1 from sqlite_master m join pragma_table_xinfo(m.name) c where m.type = 'table' and c.hidden > 1",
        )
        .get();
      if (extra) throw new RequestError(NOT_OURS);
      const whole = hasTable(source, "model_import"),
        content = hasTable(source, "model_file") ? readPackage(client) : null;
      if (!whole && !content) throw new RequestError(NOT_OURS);
      if (whole) {
        let pending: unknown[];
        try {
          pending = pendingMigrations(source);
        } catch {
          throw new RequestError("error.importNewer");
        }
        if (pending.length) migrate(source);
        // a daily copy has no model inside: it is enough that the app still has it
        const version = lastImport(source)?.version;
        if (!version || !(content ? content.model.version === version : readdirSync(models).includes(version)))
          throw new RequestError("error.importNoModel");
      }
      return { whole, content };
    } finally {
      client.close();
    }
  }

  /** Also over the same version: it may be there to repair it. */
  function writeModel({ model, parts }: Package) {
    const dir = folder(model.version),
      part = `${dir}.part`;
    rmSync(part, { recursive: true, force: true });
    mkdirSync(part);
    for (const [name, data] of parts) writeFileSync(join(part, name), data, { flush: true });
    rmSync(dir, { recursive: true, force: true });
    renameSync(part, dir);
  }

  /** Copies the rows, not the file: the tables stay ours, and a file that does not hold together leaves nothing behind. */
  function restore(file: string) {
    const { $client: client } = db;
    client.prepare("attach ? as upload").run(file);
    try {
      client
        .transaction(() => {
          client.pragma("defer_foreign_keys = on");
          const tables = client
            .prepare(
              "select name from main.sqlite_master where type = 'table' and name not like 'sqlite~_%' escape '~'",
            )
            .pluck()
            .all()
            .filter((t) => t !== "__drizzle_migrations" && !PERSONAL.includes(t as string)) as string[];
          for (const t of tables) client.exec(`delete from main."${t}"`);
          for (const t of tables) {
            const columns = (client.pragma(`main.table_info("${t}")`) as { name: string }[]).map((c) => `"${c.name}"`);
            client.exec(`insert into main."${t}" (${columns}) select ${columns} from upload."${t}"`);
          }
          try {
            readHouse(db);
          } catch {
            throw new RequestError("error.importDamaged");
          }
        })
        .immediate();
    } finally {
      client.exec("detach upload");
    }
    return null;
  }

  /** Everything in one file, that this app or another one can import. No address or token of Home Assistant: they are not in the database. */
  function exportTo(file: string) {
    const version = modelVersion();
    if (!version) throw new RequestError("error.exportNothing");
    db.$client.prepare("vacuum main into ?").run(file);
    const copy = new Database(file);
    try {
      copy.pragma("secure_delete = on"); // otherwise the deleted rows can still be read in the file
      for (const t of PERSONAL) copy.exec(`delete from ${t}`);
      copy.exec("create table model_file (name text primary key, data blob not null)");
      const insert = copy.prepare("insert into model_file values (?, ?)");
      copy.transaction(() => {
        for (const name of PARTS) insert.run(name, readFileSync(join(folder(version), name)));
        insert.run("changes.json", Buffer.from(JSON.stringify(modelChanges(db))));
      })();
    } finally {
      copy.close();
    }
  }

  return { modelVersion, fires, importFile, exportTo };
}

function readPackage(client: Database.Database): Package {
  const size = client.prepare("select total(length(data)) from model_file").pluck().get() as number;
  if (size > LARGEST_MODEL) throw new RequestError("error.modelDamaged");
  const rows = client.prepare("select name, data from model_file").all() as { name: string; data: Buffer }[],
    parts = new Map(rows.filter((r) => PARTS.includes(r.name)).map((r) => [r.name, r.data])),
    absent = PARTS.filter((p) => !Buffer.isBuffer(parts.get(p)));
  if (absent.length) throw new RequestError("error.modelIncomplete", 409, { parts: absent.join(", ") });
  let raw: unknown;
  try {
    for (const [name, data] of parts)
      if (name.endsWith(".gz")) gunzipSync(data, { maxOutputLength: LARGEST_PART });
      else JSON.parse(data.toString());
    raw = JSON.parse(parts.get("house.json")!.toString());
  } catch {
    throw new RequestError("error.modelDamaged");
  }
  const parsed = housePackage.safeParse(raw);
  if (!parsed.success) throw new RequestError("error.modelInvalid", 409, { details: z.prettifyError(parsed.error) });
  return { model: parsed.data, parts };
}
