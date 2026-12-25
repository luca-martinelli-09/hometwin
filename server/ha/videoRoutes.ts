import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { fail } from "../reply.ts";
import type { HomeAssistant } from "./client.ts";
import { domainOf } from "./deviceState.ts";
import type { HaLinks } from "./links.ts";

/** The files of a live video (HLS): two lists that name the pieces, the opening piece, the pieces and their parts. */
const FILE = /^(.+)\/(-|\d+)\/(master_playlist\.m3u8|playlist\.m3u8|init\.mp4|segment\/\d+(?:\.\d+)?\.m4s)$/;
/** With these the player asks for a list that does not exist yet: the answer comes as soon as it does. */
const WAITING = z.object({
  _HLS_msn: z.string().regex(/^\d+$/).optional(),
  _HLS_part: z.string().regex(/^\d+$/).optional(),
  _HLS_skip: z.enum(["YES", "v2"]).optional(),
});

/** Passes the video of a linked camera to the page: /api/video/<element>/<socket or ->/<file>. The names inside the lists are relative. */
export function videoRoutes(app: FastifyInstance, home: HomeAssistant, links: HaLinks) {
  app.get("/api/video/*", async (request, reply) => {
    const [, element, module, file] = FILE.exec((request.params as { "*": string })["*"]) ?? [],
      link = element && links.control({ element, module: module === "-" ? null : Number(module) });
    if (!file || !link || domainOf(link.entity) !== "camera") return reply.code(404).send(fail("error.notFound"));
    const query = new URLSearchParams(WAITING.parse(request.query)).toString(),
      left = new AbortController();
    request.raw.once("close", () => left.abort()); // whoever closes the video does not leave the camera working
    const body = await home.video(link.entity, query ? `${file}?${query}` : file, left.signal);
    if (!body) return reply.code(404).send(fail("error.notFound"));
    return reply
      .headers({
        "content-type": file.endsWith("m3u8") ? "application/vnd.apple.mpegurl" : "video/mp4",
        "cache-control": "no-store",
      })
      .send(body);
  });
}
