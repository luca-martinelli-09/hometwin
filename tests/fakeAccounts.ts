import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

/** The accounts of the fake Home Assistant: its sign-in page and its tokens, with the answers of core 2026.12. */
export interface FakeAccount {
  name: string;
  admin?: boolean;
  /** false: turned off, or it can sign in only from the network of the house. */
  active?: boolean;
}
interface Grant {
  account: string;
  client: string;
}

const MINUTES_30 = 1800;
const escaped = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function fakeAccounts(accounts: Record<string, FakeAccount>) {
  const codes = new Map<string, Grant & { challenge: string }>(),
    refresh = new Map<string, Grant>(),
    access = new Map<string, { account: string; refresh: string }>();
  const auth = {
    accounts,
    /** Refresh tokens that still work. */
    refresh,
    /** Every request to the addresses of the login. */
    asked: [] as string[],
    /** Refused, and counted to ban who is trying, until a good sign-in from the same address. */
    failures: 0,
    /** The most it ever got to. */
    worst: 0,
    /** How long it thinks before it answers. */
    delay: 0,
    /** It answers, but not with an answer of its own: something in front, or a ban. */
    broken: null as number | null,
    provider: "homeassistant",
    /** What the sign-in page does when somebody signs in. */
    code(account: string, client: string, challenge = "") {
      const code = randomUUID().replaceAll("-", "");
      codes.set(code, { account, client, challenge });
      return code;
    },
    /** Signed out from the profile in Home Assistant. */
    forget(account: string) {
      for (const [token, grant] of refresh) if (grant.account === account) refresh.delete(token);
    },
    userOf(accessToken: string) {
      const grant = access.get(accessToken);
      return grant && refresh.has(grant.refresh) && accounts[grant.account]?.active !== false ? grant.account : null;
    },
  };

  function token(form: URLSearchParams): [number, object] {
    const client = form.get("client_id"),
      give = (grant: Grant, refreshToken: string) => {
        const accessToken = randomUUID();
        access.set(accessToken, { account: grant.account, refresh: refreshToken });
        return { access_token: accessToken, token_type: "Bearer", expires_in: MINUTES_30 };
      },
      denied: [number, object] = [403, { error: "access_denied", error_description: "User is not active" }];
    if (form.get("grant_type") === "authorization_code") {
      const code = form.get("code") ?? "",
        grant = codes.get(code);
      codes.delete(code);
      if (!grant || grant.client !== client)
        return [400, { error: "invalid_request", error_description: "Invalid code" }];
      const verifier = createHash("sha256")
        .update(form.get("code_verifier") ?? "")
        .digest("base64url");
      if (grant.challenge && verifier !== grant.challenge) return [400, { error: "invalid_grant" }];
      if (!accounts[grant.account] || accounts[grant.account]?.active === false) return denied;
      const refreshToken = randomUUID();
      refresh.set(refreshToken, { account: grant.account, client: grant.client });
      return [200, { ...give(grant, refreshToken), refresh_token: refreshToken, ha_auth_provider: auth.provider }];
    }
    if (form.get("grant_type") === "refresh_token") {
      const refreshToken = form.get("refresh_token") ?? "",
        grant = refresh.get(refreshToken);
      if (!grant) return [400, { error: "invalid_grant" }];
      if (grant.client !== client) return [400, { error: "invalid_request" }];
      if (!accounts[grant.account] || accounts[grant.account]?.active === false) return denied;
      return [200, give(grant, refreshToken)];
    }
    return [400, { error: "unsupported_grant_type" }];
  }

  /** True when the address was one of the login. */
  async function answer(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://home");
    if (!url.pathname.startsWith("/auth/")) return false;
    auth.asked.push(url.pathname);
    if (auth.broken) {
      response.writeHead(auth.broken).end(JSON.stringify({ error: "not_from_here" }));
      return true;
    }
    if (url.pathname === "/auth/authorize") {
      const { client_id = "", redirect_uri = "", state = "", code_challenge } = Object.fromEntries(url.searchParams);
      if (new URL(redirect_uri).origin !== new URL(client_id).origin) {
        response.writeHead(400).end("Invalid redirect URI");
        return true;
      }
      const links = Object.entries(accounts).map(([id, { name }]) => {
        const back = new URL(redirect_uri);
        back.search = new URLSearchParams({ code: auth.code(id, client_id, code_challenge), state }).toString();
        return `<p><a href="${escaped(back.href)}">${escaped(name)}</a></p>`;
      });
      response
        .writeHead(200, { "content-type": "text/html; charset=utf-8" })
        .end(`<title>Finto Home Assistant</title><h1>Chi sei?</h1>${links.join("")}`);
      return true;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const form = new URLSearchParams(Buffer.concat(chunks).toString());
    if (url.pathname === "/auth/revoke") {
      refresh.delete(form.get("token") ?? "");
      response.writeHead(200).end();
      return true;
    }
    const [status, body] = url.pathname === "/auth/token" ? token(form) : [404, {}];
    if (status >= 400) auth.worst = Math.max(auth.worst, ++auth.failures);
    if (auth.delay) await new Promise((done) => setTimeout(done, auth.delay));
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    return true;
  }
  return Object.assign(auth, { answer });
}
