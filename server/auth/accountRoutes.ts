import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Self } from "../../shared/people.ts";
import type { People } from "../ha/people.ts";
import { ok, RequestError } from "../reply.ts";
import type { Viewer } from "./sessions.ts";

/** What somebody may see of themselves and of the others. */
export const selfOf = (people: People, viewer: Viewer | null): Self => ({
  account: viewer && { name: viewer.name, admin: viewer.admin, share: people.sharedBy(viewer.user) },
  people: people.seenBy(viewer),
});

export function accountRoutes(app: FastifyInstance, people: People, needsLogin: boolean) {
  const id = z.string().max(255),
    device = z.object({ person: id, entity: id });
  /** null: somebody has to sign in first. */
  app.get("/api/me", async (request, reply) => {
    reply.header("cache-control", "no-store");
    return ok(needsLogin && !request.viewer ? null : selfOf(people, request.viewer));
  });
  /** Only for oneself: nobody else decides it, not even an administrator. */
  app.put("/api/me", async (request) => {
    if (!request.viewer) throw new RequestError("error.loginOff");
    people.setShare(request.viewer.user, z.object({ share: z.boolean() }).parse(request.body).share);
    return ok(null);
  });

  app.get("/api/trackers", async (request) => {
    const { q } = z.object({ q: z.string().max(100).default("") }).parse(request.query);
    return ok(people.search(q));
  });
  app.put("/api/people/:person", async (request) => {
    const { person, hidden } = z
      .object({ person: id, hidden: z.boolean() })
      .parse({ ...(request.params as object), ...(request.body as object) });
    people.setHidden(person, hidden);
    return ok(null);
  });
  app.post("/api/people/:person/devices", async (request) => {
    const { person, entity } = device.parse({ ...(request.params as object), ...(request.body as object) });
    people.addDevice(person, entity);
    return ok(null);
  });
  app.delete("/api/people/:person/devices/:entity", async (request) => {
    const { person, entity } = device.parse(request.params);
    people.removeDevice(person, entity);
    return ok(null);
  });
  app.get("/api/access-points", async () => ok(people.accessPoints()));
}
