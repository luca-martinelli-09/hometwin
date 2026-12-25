import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyReply, FastifyServerOptions } from "fastify";
import fastify, { LogController } from "fastify";
import { z } from "zod";
import { accountRoutes } from "./auth/accountRoutes.ts";
import { guard } from "./auth/guard.ts";
import type { Identity } from "./auth/identity.ts";
import { loginRoutes } from "./auth/routes.ts";
import type { SessionOptions } from "./auth/sessions.ts";
import { createSessions } from "./auth/sessions.ts";
import { dataRoutes } from "./dataRoutes.ts";
import type { Db } from "./db/database.ts";
import { editRoutes } from "./editRoutes.ts";
import { createEdits } from "./edits.ts";
import type { HomeAssistant } from "./ha/client.ts";
import { HomeError, NO_HOME } from "./ha/client.ts";
import { eventRoutes } from "./ha/eventRoutes.ts";
import { historyRoutes } from "./ha/history.ts";
import { createLinks } from "./ha/links.ts";
import { createLive } from "./ha/live.ts";
import { createPeople } from "./ha/people.ts";
import { homeRoutes } from "./ha/routes.ts";
import { videoRoutes } from "./ha/videoRoutes.ts";
import { readHouse } from "./house.ts";
import { fail, ok, RequestError } from "./reply.ts";
import { shortcutRoutes } from "./shortcutRoutes.ts";
import { createShortcuts } from "./shortcuts.ts";
import { createTransfer } from "./transfer.ts";

export interface AppOptions {
  db: Db;
  dataDir: string;
  webDir: string;
  home?: HomeAssistant;
  /** off: whoever reaches the app is let in, because somebody else keeps the door. Without it, only from this computer. */
  login?: (SessionOptions & { identity: Identity }) | "off";
  logger?: FastifyServerOptions["logger"];
}

const HEADERS = {
  // the weather that Home Assistant does not know comes straight from Open-Meteo; everything else from here
  "content-security-policy":
    "default-src 'self'; connect-src 'self' https://api.open-meteo.com; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};
function homeProblem({ reason, message, detail }: HomeError, { connection }: HomeAssistant) {
  if (reason === "rejected") return fail("error.homeRejected", { reason: detail ? { key: detail } : message });
  if (reason === "unsure") return fail("error.homeUnsure");
  if (connection === "off") return fail("error.homeOff");
  if (connection === "refused") return fail("error.homeRefused");
  return fail("error.homeOffline");
}
const FOREVER = "public, max-age=31536000, immutable";
/** The plan of the house stays in the browser that asked for it, never in a shared cache such as Cloudflare's. */
const MODEL_CACHE = "private, max-age=31536000, immutable";
const levelParams = z.object({
  version: z.string(),
  level: z.string().regex(/^[0-3]$/),
  type: z.enum(["json", "bin"]),
});

export function buildApp({ db, dataDir, webDir, home = NO_HOME, login, logger = false }: AppOptions) {
  const transfer = createTransfer(db, dataDir),
    links = createLinks(db, home),
    shortcuts = createShortcuts(db, home, links),
    edits = createEdits(db),
    live = createLive(home, links, shortcuts, edits),
    people = createPeople(db, home, links),
    gate = typeof login === "object" ? { ...login, sessions: createSessions(db, login.identity, login) } : null;
  const app = fastify({
    logger,
    exposeHeadRoutes: false, // a HEAD on the events would listen forever
    forceCloseConnections: true, // whoever is watching would keep the server open
    logController: new LogController({ disableRequestLogging: true }), // the health check alone would fill the log
    frameworkErrors: (_, __, reply) => (reply as FastifyReply).code(400).headers(HEADERS).send(fail("error.request")), // addresses that cannot be decoded skip the hooks
  });
  app.addHook("onRequest", async (request, reply) => {
    reply.headers(HEADERS);
    // the route, not the address: /%61pi would slip through
    const route = request.routeOptions.url ?? "";
    if (
      /^\/(api|model)\//.test(route) &&
      route !== "/api/health" &&
      request.headers["sec-fetch-site"] !== "same-origin"
    )
      return reply.code(403).send(fail("error.origin"));
  });
  guard(app, gate ? gate.sessions : login === "off" ? "off" : null);
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof z.ZodError) return reply.code(400).send(fail("error.request"));
    if (error instanceof RequestError) return reply.code(error.status).send(fail(error.key, error.values));
    if (error instanceof HomeError) {
      if (error.reason !== "offline") request.log.warn(error);
      // not 502, which fits better: Cloudflare would put its own page in place of the reason
      return reply.code(error.reason === "rejected" ? 409 : 503).send(homeProblem(error, home));
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    return reply.code(status).send(fail(status >= 500 ? "error.internal" : "error.request"));
  });
  app.setNotFoundHandler((_, reply) => reply.code(404).send(fail("error.notFound")));

  app.get("/api/health", async () => {
    db.$client.prepare("select 1").get();
    return ok(null);
  });
  app.get("/api/house", async (_, reply) => {
    reply.header("cache-control", "no-cache");
    return ok(transfer.modelVersion() ? { ...readHouse(db), edition: live.edition } : null); // null: nothing imported yet
  });

  loginRoutes(app, gate);
  accountRoutes(app, people, gate !== null);
  homeRoutes(app, home, links);
  eventRoutes(app, live, people, gate?.sessions ?? null);
  historyRoutes(app, home, links);
  videoRoutes(app, home, links);
  shortcutRoutes(app, home, shortcuts);
  editRoutes(app, edits);
  dataRoutes(app, dataDir, transfer, live.reload);

  app.register(fastifyStatic, { root: join(dataDir, "model"), serve: false });
  app.get("/model/:version/level-:level.:type", async (request, reply) => {
    const p = levelParams.safeParse(request.params);
    if (!p.success || p.data.version !== transfer.modelVersion()) return reply.callNotFound();
    const { version, level, type } = p.data;
    reply.header("cache-control", MODEL_CACHE);
    if (type === "json") return reply.sendFile(`${version}/level-${level}.json`, { cacheControl: false });
    return reply
      .header("content-encoding", "gzip")
      .type("application/octet-stream")
      .sendFile(`${version}/level-${level}.bin.gz`, { cacheControl: false, contentType: false });
  });

  if (existsSync(join(webDir, "index.html"))) {
    app.register(fastifyStatic, {
      root: webDir,
      decorateReply: false,
      cacheControl: false,
      setHeaders: (reply, path) => {
        reply.header("cache-control", path.includes("/assets/") ? FOREVER : "no-cache");
      },
    });
  }
  return app;
}
