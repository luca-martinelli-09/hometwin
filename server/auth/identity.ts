import type { Connection as Socket } from "home-assistant-js-websocket";
import { createConnection, createLongLivedTokenAuth, ERR_INVALID_AUTH, getUser } from "home-assistant-js-websocket";
import { z } from "zod";

/** Asks Home Assistant who somebody is. The password is written only on its own page. */
interface Options {
  /** As this server reaches it, and as the browser does. */
  url: string;
  publicUrl: string;
  /** The one of the app itself. */
  token: string;
  timeout?: number;
}
export interface User {
  id: string;
  name: string;
  admin: boolean;
}
/** The address the browser sees the app at: for Home Assistant it is also its name. */
interface FromApp {
  app: string;
}
export interface Identity {
  signInUrl(way: FromApp & { state: string; challenge: string }): string;
  /** The code of the way back becomes a token, that lasts until somebody takes it away in Home Assistant. */
  exchange(way: FromApp & { code: string; verifier: string }): Promise<{ user: User; token: string }>;
  /** Whether the account is still there, and what it may do now. */
  check(way: FromApp & { token: string }): Promise<User>;
  revoke(token: string): Promise<void>;
}
export class IdentityError extends Error {
  /** refused: it said no. unreachable: it said nothing, or something else. */
  reason: "refused" | "unreachable";
  constructor(reason: IdentityError["reason"], message: string, cause?: unknown) {
    super(message, { cause });
    this.reason = reason;
  }
}

const granted = z.object({
    access_token: z.string(),
    refresh_token: z.string().optional(),
    ha_auth_provider: z.string().optional(),
  }),
  denied = z.object({ error: z.string() }),
  current = z.object({ id: z.string(), name: z.string().nullish(), is_admin: z.boolean() });
/** An account that is gone or turned off. A plain 403 is a proxy, or a ban of this address: nobody has to leave for that. */
const GONE = ["invalid_grant", "access_denied"],
  WRONG_CODE = [...GONE, "invalid_request"];
/** It lets in whoever is on the network of the house, and here everybody seems to be: they all come through this server. */
const BY_ADDRESS = "trusted_networks";

export function connectIdentity({ url, publicUrl, token: ownToken, timeout = 5_000 }: Options): Identity {
  /** One at a time, so that wrong codes never add up. */
  let last: Promise<unknown> = Promise.resolve(),
    isOwnTokenGood = true;

  const post = (path: string, form: Record<string, string>) =>
    fetch(`${url}${path}`, {
      method: "POST",
      body: new URLSearchParams(form),
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });

  /** A line opened only for a moment. */
  async function withLine<T>(accessToken: string, act: (socket: Socket) => Promise<T>): Promise<T> {
    const attempt = createConnection({ auth: createLongLivedTokenAuth(url, accessToken), setupRetry: 0 });
    let deadline: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      deadline = setTimeout(() => reject(new Error("no answer")), timeout);
    });
    try {
      return await Promise.race([attempt.then(act), late]);
    } finally {
      clearTimeout(deadline);
      attempt.then(
        (s) => s.close(),
        () => {},
      );
    }
  }

  /** Home Assistant counts what it refuses, for ever, and may then ban this server: the house would stop. A good sign-in clears the count. */
  async function clearCount() {
    if (!isOwnTokenGood) return;
    await withLine(ownToken, async () => {}).catch((reason) => {
      if (reason === ERR_INVALID_AUTH) isOwnTokenGood = false; // trying it again would only add to the count
    });
  }

  async function tokenFor(form: Record<string, string>, refusals: string[]) {
    let status: number, body: unknown;
    try {
      const r = await post("/auth/token", form);
      status = r.status;
      body = await r.json();
    } catch (error) {
      throw new IdentityError("unreachable", "Home Assistant does not answer", error);
    }
    const yes = granted.safeParse(body);
    if (status === 200 && yes.success) return yes.data;
    await clearCount();
    const no = denied.safeParse(body);
    if (no.success && refusals.includes(no.data.error))
      throw new IdentityError("refused", `Home Assistant refuses: ${no.data.error}`);
    throw new IdentityError("unreachable", `Home Assistant answers ${status}`);
  }

  /** Home Assistant tells it only by socket. */
  async function userOf(accessToken: string): Promise<User> {
    try {
      const { id, name, is_admin } = current.parse(await withLine(accessToken, getUser));
      return { id, name: name || "", admin: is_admin };
    } catch (error) {
      throw new IdentityError("unreachable", "Home Assistant does not say who it is", error);
    }
  }

  async function revoke(token: string) {
    try {
      await (await post("/auth/revoke", { token })).body?.cancel();
    } catch {
      // it stays in the profile in Home Assistant, but its key is gone with the session
    }
  }

  async function exchange({ app, code, verifier }: Parameters<Identity["exchange"]>[0]) {
    const form = { grant_type: "authorization_code", client_id: app, code, code_verifier: verifier },
      { access_token, refresh_token: token, ha_auth_provider } = await tokenFor(form, WRONG_CODE);
    if (!token) throw new IdentityError("unreachable", "Home Assistant gives no token");
    try {
      if (ha_auth_provider === BY_ADDRESS) throw new IdentityError("refused", "Signed in without a password");
      return { user: await userOf(access_token), token };
    } catch (error) {
      await revoke(token);
      throw error;
    }
  }

  return {
    signInUrl: ({ app, state, challenge }) =>
      `${publicUrl}/auth/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: app,
        redirect_uri: `${app}/login/callback`,
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
      })}`,
    exchange(way) {
      const mine = last.then(() => exchange(way));
      last = mine.catch(() => {});
      return mine;
    },
    async check({ app, token }) {
      const form = { grant_type: "refresh_token", client_id: app, refresh_token: token };
      return userOf((await tokenFor(form, GONE)).access_token);
    },
    revoke,
  };
}
