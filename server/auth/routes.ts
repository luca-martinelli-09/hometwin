import { createHash, randomBytes } from "node:crypto";
import { isIPv6 } from "node:net";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { ok, RequestError } from "../reply.ts";
import { clearCookie, readCookie, readSession, SESSION, WAY, writeCookie } from "./cookies.ts";
import type { Identity } from "./identity.ts";
import { IdentityError } from "./identity.ts";
import type { SessionOptions, Sessions } from "./sessions.ts";
import { isHttps } from "./sessions.ts";

const ATTEMPTS = 5,
  WITHIN = 10 * 60_000;
const random = () => randomBytes(32).toString("base64url");
/** What is remembered between leaving and coming back. */
const PLACE = z
    .string()
    .max(200)
    .regex(/^(#[\w./-]*)?$/),
  way = z.object({ app: z.string(), state: z.string(), verifier: z.string(), place: PLACE }),
  returned = z.object({ code: z.string().regex(/^[\w-]{1,200}$/), state: z.string() });
type Way = z.infer<typeof way>;
/** Why somebody is back without having signed in: the page has the words. */
type Trouble = "again" | "refused" | "wait" | "unreachable";

/** Signing in with an account of Home Assistant: OAuth 2 with PKCE. */
export function loginRoutes(
  app: FastifyInstance,
  login: (SessionOptions & { identity: Identity; sessions: Sessions }) | null,
) {
  const startAttempt = createAttempts();

  app.post("/api/login", async (request, reply) => {
    if (!login) throw new RequestError("error.loginOff");
    if (login.isReachable?.() === false) throw new RequestError("error.homeOffline");
    const { place } = z.object({ place: PLACE }).parse(request.body),
      going: Way = { app: originOf(request), state: random(), verifier: random(), place },
      secret = Buffer.from(JSON.stringify(going)).toString("base64url");
    writeCookie(request, reply, WAY, { secret, isSafe: isHttps(going.app) });
    const challenge = createHash("sha256").update(going.verifier).digest("base64url");
    return ok({ url: login.identity.signInUrl({ app: going.app, state: going.state, challenge }) });
  });

  /** From the page of Home Assistant: whatever happens, back to a page with words on it. */
  app.get("/login/callback", async (request, reply) => {
    const gone = readWay(request),
      back = returned.safeParse(request.query);
    clearCookie(request, reply, WAY); // a code works once: opening this address again must not ask for it
    reply.header("cache-control", "no-store");
    const giveUp = (why: Trouble) => reply.redirect(`/?login=${why}${gone?.place ?? ""}`, 303);
    if (!login || !gone || !back.success || back.data.state !== gone.state) return giveUp("again");
    const attempt = startAttempt(request);
    if (!attempt) return giveUp("wait");
    try {
      const { user, token } = await login.identity.exchange({
        app: gone.app,
        code: back.data.code,
        verifier: gone.verifier,
      });
      attempt.forget();
      writeCookie(request, reply, SESSION, {
        secret: login.sessions.open(user, token, gone.app),
        isSafe: isHttps(gone.app),
      });
      return reply.redirect(`/${gone.place}`, 303);
    } catch (error) {
      request.log.warn(error, "Sign-in failed");
      if (error instanceof IdentityError && error.reason === "refused") return giveUp("refused");
      attempt.forget();
      return giveUp("unreachable");
    }
  });

  app.post("/api/logout", async (request, reply) => {
    const session = readSession(request);
    clearCookie(request, reply, SESSION);
    reply.header("clear-site-data", '"cache"'); // the plan of the house, kept for a year
    if (session) login?.sessions.end(session);
    return ok(null);
  });
}

/** Whoever keeps sending wrong codes waits, and only them. An attempt counts from its start, so many together do not slip through. */
function createAttempts() {
  let all: { from: string; at: number }[] = [];
  return (request: FastifyRequest) => {
    const attempt = { from: lineOf(addressOf(request)), at: Date.now() };
    all = all.filter((a) => attempt.at - a.at < WITHIN);
    if (all.filter((a) => a.from === attempt.from).length >= ATTEMPTS) return null;
    all = [...all, attempt];
    return {
      forget() {
        all = all.filter((a) => a !== attempt);
      },
    };
  };
}
/** Behind something else everybody has its address: Cloudflare writes the real one, the others add it at the end. */
function addressOf({ headers, ip }: FastifyRequest) {
  const seen = headers["cf-connecting-ip"] ?? headers["x-forwarded-for"];
  return (
    String(seen ?? "")
      .split(",")
      .at(-1)!
      .trim() || ip
  );
}
/** One line has a whole /64 of IPv6 addresses: they count as one. */
function lineOf(address: string) {
  if (!isIPv6(address) || address.includes(".")) return address;
  const [start = [], end = []] = address.split("::").map((part) => part.split(":")),
    zeros = Array<string>(Math.max(0, 8 - start.length - end.length)).fill("0");
  return [...start, ...zeros, ...end]
    .slice(0, 4)
    .map((group) => Number.parseInt(group || "0", 16))
    .join(":");
}
/** The browser writes it, and no page can change it. */
function originOf(request: FastifyRequest) {
  const url = URL.parse(request.headers.origin ?? "");
  if (!url || !/^https?:$/.test(url.protocol)) throw new RequestError("error.origin", 403);
  return url.origin;
}
function readWay(request: FastifyRequest): Way | null {
  try {
    const cookie = readCookie(request, WAY),
      gone = way.parse(JSON.parse(Buffer.from(cookie?.secret ?? "", "base64url").toString()));
    return cookie?.isSafe === isHttps(gone.app) ? gone : null; // another site may have planted it
  } catch {
    return null;
  }
}
