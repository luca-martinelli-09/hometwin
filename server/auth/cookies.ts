import type { FastifyReply, FastifyRequest } from "fastify";
import type { Secret } from "./sessions.ts";

const DAY = 24 * 3_600;
/** On the way to Home Assistant and back; it has to come along from there, so Lax. */
export const WAY = { name: "casa-login", site: "Lax", age: 10 * 60 } as const;
/** As long as browsers allow: when it ends is decided by Home Assistant. */
export const SESSION = { name: "casa-session", site: "Strict", age: 400 * DAY } as const;
type Cookie = typeof WAY | typeof SESSION;

export const THIS_COMPUTER = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** On https, with this prefix, the browser takes it only from this very address. Without, the port: cookies do not tell them apart. */
const nameOf = (request: FastifyRequest, { name }: Cookie, isSafe: boolean) =>
  isSafe ? `__Host-${name}` : `${name}-${/:(\d+)$/.exec(request.headers.host ?? "")?.[1] ?? 80}`;

export function readCookie(request: FastifyRequest, cookie: Cookie): Secret | null {
  const all = new Map(
    (request.headers.cookie ?? "").split(";").map((c): [string, string] => {
      const [key = "", ...value] = c.trim().split("=");
      return [key, value.join("=")];
    }),
  );
  // outside this computer a cookie without the prefix may come from a neighbouring address: it could be somebody else's session
  for (const isSafe of THIS_COMPUTER.test(request.headers.host ?? "") ? [true, false] : [true]) {
    const secret = all.get(nameOf(request, cookie, isSafe));
    if (secret) return { secret, isSafe };
  }
  return null;
}
export const readSession = (request: FastifyRequest) => readCookie(request, SESSION);

export function writeCookie(
  request: FastifyRequest,
  reply: FastifyReply,
  cookie: Cookie,
  { secret, isSafe }: Secret,
  age: number = cookie.age,
) {
  reply.header(
    "set-cookie",
    `${nameOf(request, cookie, isSafe)}=${secret}; Path=/; Max-Age=${age}; HttpOnly; SameSite=${cookie.site}${isSafe ? "; Secure" : ""}`,
  );
}
/** Both, whichever it was. */
export function clearCookie(request: FastifyRequest, reply: FastifyReply, cookie: Cookie) {
  for (const isSafe of [true, false]) writeCookie(request, reply, cookie, { secret: "", isSafe }, 0);
}
