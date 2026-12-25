import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { eq, lt } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { session } from "../db/schema.ts";
import type { Identity, User } from "./identity.ts";
import { IdentityError } from "./identity.ts";

export interface SessionOptions {
  /** False while Home Assistant is known to be away: it is not even asked. */
  isReachable?: () => boolean;
  checkEvery?: number;
  retryEvery?: number;
}
/** Whoever is asking. */
export interface Viewer {
  /** Of the session: never the secret itself. */
  id: string;
  user: string;
  name: string;
  admin: boolean;
}
/** isSafe: the browser gave its word that it comes from this address and https. */
export interface Secret {
  secret: string;
  isSafe: boolean;
}
export const isHttps = (origin: string) => origin.startsWith("https:");
const UNUSED = 90 * 24 * 3_600_000; // by then Home Assistant has forgotten it too

const idOf = (secret: string) => createHash("sha256").update(secret).digest("base64url"),
  // the key is only in the cookie: the database, or a copy of it, does not open anything
  keyOf = (secret: string) => Buffer.from(hkdfSync("sha256", secret, "", "casa refresh token", 32));
function seal(token: string, secret: string) {
  const nonce = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", keyOf(secret), nonce),
    body = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}
function unseal(sealed: Buffer, secret: string) {
  try {
    const decipher = createDecipheriv("aes-256-gcm", keyOf(secret), sealed.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(sealed.subarray(12, 28));
    return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString("utf8");
  } catch (error) {
    throw new IdentityError("refused", "The token of the session cannot be read", error);
  }
}

export type Sessions = ReturnType<typeof createSessions>;

/** Who is signed in. Home Assistant decides: it is asked again every few minutes of use. */
export function createSessions(
  db: Db,
  identity: Identity,
  { isReachable = () => true, checkEvery = 10 * 60_000, retryEvery = 60_000 }: SessionOptions = {},
) {
  const listeners = new Set<(id: string) => void>(),
    checks = new Map<string, Promise<void>>(),
    /** The last check of each account. */
    turns = new Map<string, Promise<void>>(),
    /** Those Home Assistant could not be asked about, and when to try again. */
    unanswered = new Map<string, number>();
  const read = (id: string) => db.select().from(session).where(eq(session.id, id)).get();

  function remove(id: string) {
    db.delete(session).where(eq(session.id, id)).run();
    unanswered.delete(id);
    for (const listener of listeners) listener(id);
  }

  type Row = NonNullable<ReturnType<typeof read>>;
  /** Those of one account one at a time: refused all together, they would look like an attack to Home Assistant. */
  function inTurn(row: Row, secret: string) {
    const mine = (turns.get(row.userId) ?? Promise.resolve())
      .then(() => check(row, secret))
      .finally(() => {
        checks.delete(row.id);
        if (turns.get(row.userId) === mine) turns.delete(row.userId);
      });
    turns.set(row.userId, mine);
    return mine;
  }
  async function check({ id, app, token }: Row, secret: string) {
    try {
      if (!isReachable()) throw new IdentityError("unreachable", "Home Assistant is away");
      const user = await identity.check({ app, token: unseal(token, secret) });
      unanswered.delete(id);
      db.update(session)
        .set({ ...rowOf(user), checkedAt: new Date() })
        .where(eq(session.id, id))
        .run();
    } catch (error) {
      // only Home Assistant puts somebody out, not a full disk
      if (error instanceof IdentityError && error.reason === "refused") remove(id);
      else unanswered.set(id, Date.now() + retryEvery);
    }
  }
  const rowOf = ({ id, name, admin }: User) => ({ userId: id, name, admin });

  /** null: whoever it was has to sign in. isSafe: how the cookie came, that has to be how it was given. */
  async function find({ secret, isSafe }: Secret): Promise<Viewer | null> {
    const id = idOf(secret),
      row = read(id);
    if (!row || isHttps(row.app) !== isSafe) return null;
    const now = Date.now(),
      retryAt = unanswered.get(id);
    if (Math.abs(now - row.checkedAt.getTime()) >= checkEvery && now >= (retryAt ?? 0)) {
      if (!checks.has(id)) checks.set(id, inTurn(row, secret));
      // out of reach a moment ago: nobody waits for it again
      if (retryAt === undefined || now - retryAt > retryEvery) await checks.get(id);
    }
    const known = read(id);
    return known ? { id, user: known.userId, name: known.name, admin: known.admin } : null;
  }

  return {
    find,
    /** Gives the secret for the cookie. */
    open(user: User, token: string, app: string) {
      const secret = randomBytes(32).toString("base64url"),
        now = new Date();
      db.delete(session)
        .where(lt(session.checkedAt, new Date(now.getTime() - UNUSED)))
        .run();
      db.insert(session)
        .values({ id: idOf(secret), ...rowOf(user), app, token: seal(token, secret), checkedAt: now })
        .run();
      return secret;
    },
    end({ secret }: Secret) {
      const id = idOf(secret),
        row = read(id);
      if (!row) return;
      remove(id);
      void identity.revoke(unseal(row.token, secret)); // here it is already over: nobody waits for Home Assistant
    },
    onEnd(listener: (id: string) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
