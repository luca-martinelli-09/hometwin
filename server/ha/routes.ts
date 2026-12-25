import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Action, Target } from "../../shared/devices.ts";
import { ASKING } from "../../shared/devices.ts";
import { fail, ok, RequestError } from "../reply.ts";
import type { HomeAssistant, Service } from "./client.ts";
import { HomeError } from "./client.ts";
import { describeEntity, domainOf, serviceFor } from "./deviceState.ts";
import type { HaLinks } from "./links.ts";

const plugged = z.string().min(1).max(255).optional();
const target = z.object({ element: z.string(), module: z.int().min(0).nullable(), plugged });
const queryTarget = z.object({ element: z.string(), module: z.coerce.number().int().min(0).nullable().default(null) });
const action = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["power", "mute"]), value: z.boolean() }),
  z.object({ kind: z.enum(["brightness", "kelvin", "position", "target", "volume"]), value: z.number() }),
  z.object({ kind: z.enum(["color", "mode", "source"]), value: z.string() }),
  z.object({ kind: z.enum(["open", "close", "stop", "lock", "unlock", "play", "pause", "previous", "next"]) }),
]);
const command = z.intersection(
  action,
  z.object({ targets: z.array(target).min(1).max(500), confirmed: z.boolean().default(false) }),
);
const chosenArea = z.union([
  z.object({ space: z.string(), area: z.string().nullable() }),
  z.object({ level: z.int(), floor: z.string().nullable() }),
]);

export function homeRoutes(app: FastifyInstance, home: HomeAssistant, links: HaLinks) {
  /** Several objects at once: those that cannot do it are skipped, unless they all are. */
  app.post("/api/command", async (request) => {
    const { targets, confirmed, ...wanted } = command.parse(request.body);
    const plans = targets.map((t) => plan(t, wanted)),
      ready = plans.filter((p) => "service" in p);
    if (!ready.length) throw (plans[0] as { problem: Error }).problem;
    if (!confirmed && ready.some((p) => p.asks)) throw new RequestError("error.confirm", 428);
    const groups = Map.groupBy(ready, (p) => p.service.domain);
    await Promise.all([...groups.values()].map((g) => home.call(g[0]!.service, [...new Set(g.map((p) => p.entity))])));
    return ok(null);
  });
  function plan(t: Target, wanted: Action): { service: Service; entity: string; asks: boolean } | { problem: Error } {
    if (home.connection !== "online") return { problem: new HomeError("offline", "Home Assistant is not connected") };
    const link = links.control(t);
    if (!link) return { problem: new RequestError("error.notLinked") };
    const entity = home.state(link.entity),
      state = describeEntity(entity, link.ask);
    if (!entity || !state.available) return { problem: new RequestError("error.unreachable") };
    const service = serviceFor(entity, wanted);
    if (!service) return { problem: new RequestError("error.cannot") };
    return { service, entity: link.entity, asks: state.confirm.includes(wanted.kind) };
  }

  app.get("/api/camera", async (request, reply) => {
    const link = links.control(queryTarget.parse(request.query));
    if (!link || domainOf(link.entity) !== "camera") return reply.code(404).send(fail("error.notFound"));
    const { type, body, since } = await home.picture(link.entity);
    return reply
      .headers({ "content-type": type, "cache-control": "no-store", "last-modified": since.toUTCString() })
      .send(body);
  });

  app.get("/api/links", async () => ok(links.all()));
  app.get("/api/entities", async (request) => {
    const { q, role, ...t } = queryTarget
      .extend({ q: z.string().max(100).default(""), role: z.enum(["reading", "plugged"]).optional() })
      .parse(request.query);
    return ok(links.search(t, q, role));
  });
  app.post("/api/links", async (request) => {
    links.add(
      target
        .omit({ plugged: true })
        .extend({ entity: z.string(), role: z.literal("plugged").optional() })
        .parse(request.body),
    );
    return ok(links.all());
  });
  const linkId = z.object({ id: z.coerce.number().int() });
  app.put("/api/links/:id", async (request) => {
    links.setAsk(linkId.parse(request.params).id, z.object({ ask: z.enum(ASKING) }).parse(request.body).ask);
    return ok(links.all());
  });
  app.delete("/api/links/:id", async (request) => {
    links.remove(linkId.parse(request.params).id);
    return ok(links.all());
  });
  app.put("/api/areas", async (request) => {
    const chosen = chosenArea.parse(request.body);
    if ("space" in chosen) links.setArea(chosen.space, chosen.area);
    else links.setFloor(chosen.level, chosen.floor);
    return ok(links.all());
  });
}
