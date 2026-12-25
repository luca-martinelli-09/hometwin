import { PassThrough } from "node:stream";
import type { FastifyInstance } from "fastify";
import { selfOf } from "../auth/accountRoutes.ts";
import { readSession } from "../auth/cookies.ts";
import type { Sessions, Viewer } from "../auth/sessions.ts";
import type { HaLive } from "./live.ts";
import type { People } from "./people.ts";

const PING_EVERY = 25_000; // Cloudflare closes a line that is silent for 100 s
const TOO_FAR_BEHIND = 1_000_000;

/** What happens in the house, for as long as somebody watches. */
export function eventRoutes(app: FastifyInstance, live: HaLive, people: People, sessions: Sessions | null) {
  app.get("/api/events", (request, reply) => {
    const stream = new PassThrough(),
      secret = readSession(request);
    let viewer = request.viewer,
      told = "";
    const send = (event: string, data: unknown) => {
      // someone who no longer reads: the page connects again by itself
      if (stream.writableLength > TOO_FAR_BEHIND) stream.destroy();
      else stream.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    /** Everybody hears something different: only when it changes. */
    const tellPeople = () => {
      const self = selfOf(people, viewer),
        text = JSON.stringify(self);
      if (text !== told) send("people", self);
      told = text;
    };
    /** Whoever keeps watching is still using the session: it is checked as with any other request. */
    const checkAgain = async (now: Viewer) => {
      const found = secret && sessions ? await sessions.find(secret) : now;
      if (!found) return; // the end of the session closes the stream
      viewer = found;
      tellPeople();
    };
    const stops = [
        live.listen((kind, data) => {
          send(kind, data);
          if (kind === "snapshot") tellPeople(); // a room or an access point may be another one now
        }),
        people.onChange(tellPeople),
        sessions?.onEnd((id) => {
          if (id === viewer?.id) stream.destroy();
        }),
      ],
      ping = setInterval(() => {
        send("ping", 1);
        if (viewer) checkAgain(viewer).catch((error) => request.log.error(error, "The session cannot be checked"));
      }, PING_EVERY);
    stream.on("close", () => {
      for (const stop of stops) stop?.();
      clearInterval(ping);
    });
    stream.write("retry: 3000\n");
    send("snapshot", live.now());
    tellPeople();
    return reply
      .headers({ "content-type": "text/event-stream", "cache-control": "no-cache, no-transform" })
      .send(stream);
  });
}
