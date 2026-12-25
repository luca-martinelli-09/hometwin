import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, openSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ok, RequestError } from "./reply.ts";
import type { Transfer } from "./transfer.ts";

const LARGEST = 500_000_000;
const MIME = "application/octet-stream";

/** The house comes in and goes out as one file: the app itself knows nothing about it. */
export function dataRoutes(app: FastifyInstance, dataDir: string, transfer: Transfer, onImported: () => void) {
  const temporary = () => join(dataDir, `${randomUUID()}.part`);

  app.get("/api/export", async (_, reply) => {
    const file = temporary();
    try {
      transfer.exportTo(file);
      const size = statSync(file).size,
        fd = openSync(file, "r"),
        day = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
      return reply
        .headers({
          "content-type": MIME,
          "content-length": size,
          "content-disposition": `attachment; filename="house-${day}.house"`,
          "cache-control": "no-store",
        })
        .send(createReadStream(file, { fd }));
    } finally {
      rmSync(file, { force: true }); // what is open can still be read
    }
  });

  app.addContentTypeParser(MIME, (_, body, done) => done(null, body));
  app.post("/api/import", async (request) => {
    const { replace } = z.object({ replace: z.stringbool().default(false) }).parse(request.query),
      file = temporary();
    if (typeof (request.body as Readable | undefined)?.pipe !== "function")
      throw new RequestError("error.importMissing");
    let size = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _, next) {
        size += chunk.length;
        next(size > LARGEST ? new RequestError("error.importLarge") : null, chunk);
      },
    });
    try {
      await pipeline(request.body as Readable, limit, createWriteStream(file));
      const imported = await transfer.importFile(file, replace);
      onImported();
      return ok(imported);
    } finally {
      for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true });
    }
  });
}
