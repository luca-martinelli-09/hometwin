import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Edits } from "./edits.ts";
import { editRequest } from "./edits.ts";
import { ok } from "./reply.ts";

/** Changes made by hand. What they change in the house reaches the pages with the events. */
export function editRoutes(app: FastifyInstance, edits: Edits) {
  app.get("/api/edits", async (_, reply) => {
    reply.header("cache-control", "no-store");
    return ok(edits.read());
  });
  app.post("/api/edits", async (request) => ok(edits.apply(editRequest.parse(request.body))));
  app.post("/api/edits/:id/undo", async (request) => {
    edits.undo(z.object({ id: z.coerce.number().int() }).parse(request.params).id);
    return ok(null);
  });
}
