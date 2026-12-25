import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { HomeAssistant } from "./ha/client.ts";
import { ok, RequestError } from "./reply.ts";
import type { Shortcuts } from "./shortcuts.ts";
import { shortcutList } from "./shortcuts.ts";

/** Quick accesses. The list itself reaches the pages with the events. */
export function shortcutRoutes(app: FastifyInstance, home: HomeAssistant, shortcuts: Shortcuts) {
  app.put("/api/shortcuts", async (request) => {
    shortcuts.replace(shortcutList.parse(request.body));
    return ok(null);
  });
  app.get("/api/scenes", async () => ok(shortcuts.scenes()));
  /** Only a scene that was chosen for the house can be started. */
  app.post("/api/scene", async (request) => {
    const { entity, confirmed } = z
        .object({ entity: z.string(), confirmed: z.boolean().default(false) })
        .parse(request.body),
      scene = shortcuts.all().find((s) => s.scene?.entity === entity)?.scene;
    if (!scene) throw new RequestError("error.sceneGone");
    if (home.connection === "online" && !scene.available) throw new RequestError("error.unreachable");
    if (scene.asks && !confirmed) throw new RequestError("error.confirm", 428);
    await home.call({ domain: "scene", service: "turn_on", data: {} }, [entity]);
    return ok(null);
  });
}
