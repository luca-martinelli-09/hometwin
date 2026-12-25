import type { FastifyInstance, FastifyRequest } from "fastify";
import { fail } from "../reply.ts";
import { readSession, SESSION, THIS_COMPUTER, writeCookie } from "./cookies.ts";
import type { Sessions, Viewer } from "./sessions.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** null: nobody signed in, or nobody has to. */
    viewer: Viewer | null;
  }
}
const WITHOUT_ACCOUNT = new Set(["POST /api/login", "POST /api/logout"]);
/** Everybody who has an account. What is not here is only for administrators: a forgotten route stays closed. */
const FOR_ALL = new Set([
  "GET /api/health",
  "GET /api/house",
  "GET /api/events",
  "GET /model/:version/level-:level.:type",
  "GET /api/history",
  "GET /api/camera",
  "GET /api/video/*",
  "POST /api/command",
  "POST /api/scene",
  "GET /api/me",
  "PUT /api/me",
]);
/** Something in front brought the request here, and may have written its own address as the host. */
const wasBrought = ({ headers }: FastifyRequest) =>
  ["x-forwarded-for", "forwarded", "cf-connecting-ip"].some((name) => name in headers);

/** off: open to whoever reaches it, because it was asked for. null: nobody said how to sign in, and only this computer is let in. */
export function guard(app: FastifyInstance, sessions: Sessions | "off" | null) {
  app.decorateRequest("viewer", null);
  if (sessions === "off") return;
  app.addHook("onRequest", async (request, reply) => {
    // the route, not the address: /%61pi would slip through
    const route = request.routeOptions.url ?? "",
      name = `${request.method} ${route}`;
    if (!/^\/(api|model)\//.test(route) || WITHOUT_ACCOUNT.has(name)) return;
    // Docker asks how the server is; a page asks whether it is still signed in
    if (route === "/api/health" && request.headers["sec-fetch-site"] !== "same-origin") return;
    if (!sessions) {
      if (!THIS_COMPUTER.test(request.headers.host ?? "") || wasBrought(request))
        return reply.code(403).send(fail("error.noLogin"));
      return;
    }
    const session = readSession(request);
    request.viewer = session && (await sessions.find(session));
    if (!session || !request.viewer) {
      if (name === "GET /api/me") return; // it answers that somebody has to sign in
      return reply.code(401).send(fail("error.signIn"));
    }
    if (!request.viewer.admin && !FOR_ALL.has(name)) return reply.code(403).send(fail("error.adminOnly"));
    if (name === "GET /api/me") writeCookie(request, reply, SESSION, session); // whoever uses the app stays in
  });
}
