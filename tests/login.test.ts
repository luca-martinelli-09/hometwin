import type { AddressInfo } from "node:net";
import type { LightMyRequestResponse } from "fastify";
import { expect, onTestFinished, test, vi } from "vitest";
import { buildApp } from "../server/app.ts";
import { connectIdentity } from "../server/auth/identity.ts";
import { session } from "../server/db/schema.ts";
import { connectHome } from "../server/ha/client.ts";
import { SHEET } from "../shared/edits.ts";
import type { Self } from "../shared/people.ts";
import type { FakeEntity } from "./fakeHome.ts";
import { fakeHome } from "./fakeHome.ts";
import { houseWithDevices, load, tempDir, writeModel } from "./fixtures.ts";
import { inItalian } from "./inItalian.ts";

const APP = "http://localhost:8080",
  SAFE = "https://casa.example",
  SAME = { "sec-fetch-site": "same-origin" };
const quiet = { info() {}, warn() {}, error() {} };
const ENTITIES: Record<string, FakeEntity> = {
  "person.anna": {
    state: "home",
    attributes: { friendly_name: "Anna", user_id: "anna", device_trackers: ["device_tracker.phone"] },
  },
  "device_tracker.phone": { state: "home", attributes: { friendly_name: "Telefono", source_type: "gps" } },
  "device_tracker.wifi": { state: "home", attributes: { source_type: "router", connected_to: "Ripetitore" } },
  "switch.garden": { state: "off" },
};

/** A browser: it keeps the cookies and sends them back. */
function browser(app: ReturnType<typeof buildApp>, origin = APP) {
  const jar = new Map<string, string>(),
    cookies = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const keep = (r: LightMyRequestResponse) => {
    for (const c of r.cookies as { name: string; value: string; maxAge?: number }[])
      if (c.maxAge === 0) jar.delete(c.name);
      else jar.set(c.name, c.value);
    return r;
  };
  const host = new URL(origin).host;
  const ask = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) => {
    const headers = { ...SAME, host, origin, cookie: cookies() },
      r = keep(await app.inject({ method, url, headers, ...(payload && { payload }) }));
    return { status: r.statusCode, body: r.body.startsWith("{") ? inItalian(r.json()) : null, raw: r };
  };
  /** Comes back from the page of Home Assistant, that is another site. */
  const back = async (query: Record<string, string>, from = "203.0.113.1", by = "cf-connecting-ip") =>
    keep(
      await app.inject({
        url: "/login/callback",
        query,
        headers: { "sec-fetch-site": "cross-site", host, cookie: cookies(), [by]: from },
      }),
    );
  return { jar, ask, back, cookies };
}

async function setup(options: { checkEvery?: number; retryEvery?: number } = {}) {
  const fake = await fakeHome({
      entities: ENTITIES,
      accounts: { anna: { name: "Anna", admin: true }, bruno: { name: "Bruno" } },
    }),
    home = connectHome({ url: fake.url, token: fake.token, log: quiet, retryEvery: 30 }),
    dataDir = tempDir(),
    { db } = await load(dataDir, writeModel(tempDir(), houseWithDevices())),
    identity = connectIdentity({ ...fake, publicUrl: "https://home.example/ha", timeout: 500 }),
    app = buildApp({
      db,
      dataDir,
      webDir: tempDir(),
      home,
      login: { identity, isReachable: () => home.connection !== "connecting", ...options },
    });
  onTestFinished(async () => {
    await app.close();
    home.close();
    await fake.close();
  });
  await vi.waitFor(() => expect(home.connection).toBe("online"));
  /** The whole way, as one of the accounts. */
  const signIn = async (account: string, origin = APP, place = "#kitchen") => {
    const b = browser(app, origin),
      { body } = await b.ask("POST", "/api/login", { place }),
      url = new URL(body.data.url),
      q = Object.fromEntries(url.searchParams) as Record<string, string>,
      code = fake.auth.code(account, q.client_id!, q.code_challenge),
      r = await b.back({ code, state: q.state! });
    return { ...b, url, r };
  };
  return { fake, home, db, dataDir, app, signIn };
}
const problem = "Accedi con il tuo account di Home Assistant.";

test("without signing in, nothing of the house can be read or moved", async () => {
  const { app, fake } = await setup(),
    { ask } = browser(app);
  for (const [method, url] of [
    ["GET", "/api/house"],
    ["GET", "/api/events"],
    ["GET", "/api/export"],
    ["GET", "/api/camera?element=x"],
    ["GET", "/model/0000000000000001/level-0.json"],
    ["GET", "/%61pi/house"],
    ["POST", "/api/command"],
    ["POST", "/api/edits"],
    ["PUT", "/api/me"],
    ["GET", "/api/health"], // a page that finds out it is no longer signed in
  ] as const) {
    const { status, body } = await ask(method, url);
    expect([url, status, body.error]).toEqual([url, 401, problem]);
  }
  expect((await ask("GET", "/api/me")).body).toEqual({ success: true, data: null });
  expect((await app.inject("/api/health")).statusCode).toBe(200); // Docker
  expect(fake.auth.asked).toEqual([]);
});

test("signing in goes through the page of Home Assistant and comes back to the same room", async () => {
  const { signIn, fake, db } = await setup(),
    { url, r, ask, jar } = await signIn("anna");
  expect(`${url.origin}${url.pathname}`).toBe("https://home.example/ha/auth/authorize");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    response_type: "code",
    client_id: APP,
    redirect_uri: `${APP}/login/callback`,
    state: expect.stringMatching(/^[\w-]{43}$/),
    code_challenge: expect.stringMatching(/^[\w-]{43}$/),
    code_challenge_method: "S256",
  });
  expect([r.statusCode, r.headers.location, r.headers["cache-control"]]).toEqual([303, "/#kitchen", "no-store"]);
  expect([...jar.keys()]).toEqual(["casa-session-8080"]); // what was needed on the way is gone
  expect(r.cookies).toContainEqual(
    expect.objectContaining({ name: "casa-session-8080", httpOnly: true, sameSite: "Strict", path: "/" }),
  );
  expect((await ask("GET", "/api/house")).body.data.name).toBe("Casa di prova");
  expect((await ask("GET", "/model/0000000000000001/level-0.json")).status).toBe(200);
  const me = await ask("GET", "/api/me");
  expect(me.body.data).toEqual({
    account: { name: "Anna", admin: true, share: false },
    people: [
      {
        id: "person.anna",
        name: "Anna",
        me: true,
        hidden: false,
        home: true,
        near: null,
        devices: [{ entity: "device_tracker.phone", name: "Telefono", added: false }],
      },
    ],
  });
  expect(me.raw.cookies[0]).toMatchObject({ name: "casa-session-8080", maxAge: 400 * 24 * 3600 }); // it starts again
  // neither the cookie nor the token can be read in the database
  const saved = JSON.stringify(db.select().from(session).all()),
    [token] = [...fake.auth.refresh.keys()];
  expect(token).toBeTruthy();
  expect(saved).not.toContain(token);
  expect(saved).not.toContain(jar.get("casa-session-8080"));
});

test("on https the cookies can come only from this address", async () => {
  const { app, signIn, fake } = await setup(),
    { r, jar, ask } = await signIn("anna", SAFE);
  expect(r.cookies).toContainEqual(
    expect.objectContaining({ name: "__Host-casa-session", secure: true, path: "/", sameSite: "Strict" }),
  );
  expect([...jar.keys()]).toEqual(["__Host-casa-session"]);
  expect((await ask("GET", "/api/house")).status).toBe(200);
  // the same secret, planted without that promise
  const { cookies: _, ...other } = browser(app, SAFE);
  other.jar.set("casa-session-80", jar.get("__Host-casa-session")!);
  expect((await other.ask("GET", "/api/house")).status).toBe(401);
  // nor may somebody be sent back with a way that another site has prepared
  const { body } = await other.ask("POST", "/api/login", { place: "" }),
    q = Object.fromEntries(new URL(body.data.url).searchParams),
    code = fake.auth.code("bruno", SAFE, q.code_challenge);
  other.jar.set("casa-login-80", other.jar.get("__Host-casa-login")!);
  other.jar.delete("__Host-casa-login");
  expect((await other.back({ code, state: q.state! })).headers.location).toBe("/?login=again");
});

test("a return that was not asked for from this browser is refused", async () => {
  const { app, fake } = await setup(),
    b = browser(app),
    code = fake.auth.code("anna", APP);
  const nothing = await b.back({ code, state: "x".repeat(43) });
  expect([nothing.statusCode, nothing.headers.location]).toEqual([303, "/?login=again"]);
  await b.ask("POST", "/api/login", { place: "" });
  expect((await b.back({ code, state: "x".repeat(43) })).headers.location).toBe("/?login=again");
  expect((await b.back({ state: "x" })).headers.location).toBe("/?login=again");
  expect(b.jar.size).toBe(0);
  expect(fake.auth.asked).toEqual([]); // Home Assistant did not even hear about it
});

test("the place to go back to is only a room of this app", async () => {
  const { app } = await setup(),
    { ask } = browser(app);
  for (const place of ["//evil.example", "https://evil.example", "/#x", `#${"a".repeat(300)}`, "#a\nb"])
    expect((await ask("POST", "/api/login", { place })).status).toBe(400);
});

test("whoever keeps sending wrong codes waits, alone, and Home Assistant has no reason to ban the app", async () => {
  const { app, fake, signIn } = await setup(),
    wrong = async (from?: string, by?: string) => {
      const b = browser(app),
        { body } = await b.ask("POST", "/api/login", { place: "" }),
        state = new URL(body.data.url).searchParams.get("state")!;
      return (await b.back({ code: "0".repeat(32), state }, from, by)).headers.location;
    };
  // coming in does not use up the attempts
  for (let i = 0; i < 6; i++) expect((await signIn("anna")).r.headers.location).toBe("/#kitchen");
  fake.auth.asked.length = 0;
  const all = await Promise.all(Array.from({ length: 7 }, () => wrong()));
  expect(all.filter((l) => l === "/?login=refused")).toHaveLength(5);
  expect(all.filter((l) => l === "/?login=wait")).toHaveLength(2);
  expect(fake.auth.asked.filter((p) => p === "/auth/token")).toHaveLength(5);
  expect(fake.auth.failures).toBe(0); // a good sign-in after each
  expect(await wrong("203.0.113.2")).toBe("/?login=refused");
  expect((await wrong()) ?? "").toBe("/?login=wait");
  // a line at home has all the addresses that begin like this
  for (let i = 1; i <= 5; i++) expect(await wrong(`2001:db8:0:1::${i}`)).toBe("/?login=refused");
  expect(await wrong("2001:DB8::1:a:b:c:d")).toBe("/?login=wait");
  expect(await wrong("2001:db8:0:2::1")).toBe("/?login=refused");
  // behind something else the last address is the one it has seen, the others are only told
  const seen = (told: string, last: string) => wrong(`${told}, ${last}`, "x-forwarded-for");
  for (let i = 1; i <= 5; i++) expect(await seen(`198.51.100.${i}`, "203.0.113.7")).toBe("/?login=refused");
  expect(await seen("198.51.100.9", "203.0.113.7")).toBe("/?login=wait");
  expect(await seen("198.51.100.9", "203.0.113.8")).toBe("/?login=refused");
});

test("who may not sign in, and Home Assistant out of reach", async () => {
  const { signIn, fake } = await setup(),
    where = async (account: string) => (await signIn(account)).r.headers.location;
  fake.auth.accounts.bruno!.active = false;
  expect(await where("bruno")).toBe("/?login=refused#kitchen");
  // without a password, only because the request comes from the house: from here it always does
  fake.auth.provider = "trusted_networks";
  expect(await where("anna")).toBe("/?login=refused#kitchen");
  expect(fake.auth.refresh.size).toBe(0);
  fake.auth.broken = 502;
  expect(await where("anna")).toBe("/?login=unreachable#kitchen");
  expect(fake.auth.refresh.size).toBe(0);
});

test("nobody is sent to a Home Assistant that does not answer", async () => {
  const { app, home, fake } = await setup();
  await fake.close();
  await vi.waitFor(() => expect(home.connection).toBe("connecting"));
  const { status, body } = await browser(app).ask("POST", "/api/login", { place: "" });
  expect([status, body.error]).toEqual([409, "Home Assistant non è raggiungibile."]);
});

test("only an administrator changes the house; everybody commands it", async () => {
  const { signIn, fake } = await setup(),
    anna = await signIn("anna"),
    bruno = await signIn("bruno"),
    link = { element: "garden/gate", module: null, entity: "switch.garden" };
  for (const [method, url, payload] of [
    ["POST", "/api/links", link],
    ["GET", "/api/links", undefined],
    ["GET", "/api/entities?element=room%2Flamp", undefined],
    ["POST", "/api/edits", {}],
    ["GET", "/api/edits", undefined],
    ["PUT", "/api/shortcuts", []],
    ["GET", "/api/export", undefined],
    ["POST", "/api/import", undefined],
  ] as const) {
    const { status, body } = await bruno.ask(method, url, payload);
    expect([url, status, body.error]).toEqual([
      url,
      403,
      "Solo chi è amministratore in Home Assistant può modificare la casa.",
    ]);
  }
  expect((await anna.ask("POST", "/api/links", link)).status).toBe(200);
  const command = { targets: [{ element: "garden/gate", module: null }], kind: "power", value: true, confirmed: true };
  expect((await bruno.ask("POST", "/api/command", command)).status).toBe(200);
  expect(fake.calls).toHaveLength(1);
  for (const [method, url] of [
    ["GET", "/api/camera?element=x"],
    ["GET", "/api/history?link=1"],
    ["GET", "/api/video/x"],
    ["POST", "/api/scene"],
  ] as const)
    expect([url, (await bruno.ask(method, url)).status]).not.toEqual([url, 403]);
  expect((await bruno.ask("GET", "/api/me")).body.data.account).toMatchObject({ name: "Bruno", admin: false });
});

test("signing out ends the session here and in Home Assistant", async () => {
  const { signIn, fake, db } = await setup(),
    { ask, jar } = await signIn("anna"),
    stolen = new Map(jar);
  expect((await ask("POST", "/api/logout")).status).toBe(200);
  expect(jar.size).toBe(0);
  await vi.waitFor(() => expect(fake.auth.refresh.size).toBe(0)); // nobody waits for it
  expect(db.select().from(session).all()).toEqual([]);
  for (const [k, v] of stolen) jar.set(k, v);
  expect((await ask("GET", "/api/house")).status).toBe(401);
});

test("an account removed from Home Assistant is out at the next check, one that lost its rights loses them", async () => {
  const { signIn, fake } = await setup({ checkEvery: 0 }),
    anna = await signIn("anna"),
    bruno = await signIn("bruno");
  fake.auth.accounts.anna!.admin = false;
  fake.auth.accounts.anna!.name = "Anna Rossi";
  expect((await anna.ask("GET", "/api/me")).body.data.account).toMatchObject({ name: "Anna Rossi", admin: false });
  expect((await anna.ask("GET", "/api/export")).status).toBe(403);
  fake.auth.forget("bruno");
  const before = fake.auth.asked.length,
    many = await Promise.all(Array.from({ length: 20 }, () => bruno.ask("GET", "/api/house")));
  expect(many.every((r) => r.status === 401)).toBe(true);
  expect((await bruno.ask("GET", "/api/house")).status).toBe(401);
  expect(fake.auth.asked.length).toBe(before + 1); // refused once, and never asked again
});

test("the check happens once in a while, and once for many requests together", async () => {
  const { signIn, fake, db } = await setup(),
    { ask } = await signIn("anna"),
    tokens = () => fake.auth.asked.filter((p) => p === "/auth/token").length,
    before = tokens();
  await ask("GET", "/api/house");
  expect(tokens()).toBe(before);
  db.update(session)
    .set({ checkedAt: new Date(Date.now() - 11 * 60_000) })
    .run();
  const many = await Promise.all(Array.from({ length: 6 }, () => ask("GET", "/api/house")));
  expect(many.map((r) => r.status)).toEqual(Array(6).fill(200));
  expect(tokens()).toBe(before + 1);
});

test("while Home Assistant is out of reach, or refuses everybody, whoever was in stays in", async () => {
  const { signIn, fake } = await setup({ checkEvery: 0, retryEvery: 0 }),
    { ask } = await signIn("anna");
  for (const status of [502, 403, 400]) {
    fake.auth.broken = status;
    expect((await ask("GET", "/api/house")).status).toBe(200);
    expect((await ask("GET", "/api/house")).status).toBe(200);
  }
  fake.auth.broken = null;
  fake.auth.forget("anna");
  // after a failure nobody waits for the answer: it counts from the next request
  await vi.waitFor(async () => expect((await ask("GET", "/api/house")).status).toBe(401));
});

test("a failure of long ago lets nobody in: who was removed meanwhile is out at the first request", async () => {
  const { signIn, fake } = await setup({ checkEvery: 0, retryEvery: 20 }),
    { ask } = await signIn("anna");
  fake.auth.broken = 502;
  expect((await ask("GET", "/api/house")).status).toBe(200);
  fake.auth.broken = null;
  fake.auth.forget("anna");
  await new Promise((done) => setTimeout(done, 60));
  const many = await Promise.all(Array.from({ length: 5 }, () => ask("GET", "/api/export")));
  expect(many.map((r) => r.status)).toEqual(Array(5).fill(401));
});

test("many sessions of an account that was removed do not make Home Assistant ban the app", async () => {
  const { signIn, fake, db } = await setup(),
    all = [];
  for (let i = 0; i < 8; i++) all.push(await signIn("bruno"));
  const anna = await signIn("anna");
  fake.auth.forget("bruno");
  fake.auth.delay = 10;
  db.update(session)
    .set({ checkedAt: new Date(0) })
    .run();
  const [hers, ...his] = await Promise.all([anna, ...all].map(({ ask }) => ask("GET", "/api/house")));
  expect(hers!.status).toBe(200);
  expect(his.map((r) => r.status)).toEqual(Array(8).fill(401));
  expect(fake.auth.worst).toBe(1);
});

test("a disk that is full does not keep the house closed", async () => {
  const { signIn, fake, db } = await setup({ checkEvery: 0 }),
    { ask } = await signIn("anna");
  db.$client.exec("create trigger full before update on session begin select raise(abort, 'full'); end");
  fake.auth.asked.length = 0;
  for (let i = 0; i < 3; i++) expect((await ask("GET", "/api/house")).status).toBe(200);
  expect(fake.auth.asked).toHaveLength(1); // and it is not asked at every request
});

test("a session whose token cannot be read any more is over", async () => {
  const { signIn, db } = await setup({ checkEvery: 0 }),
    { ask } = await signIn("anna");
  db.update(session)
    .set({ token: Buffer.alloc(60) })
    .run();
  expect((await ask("GET", "/api/house")).status).toBe(401);
});

test("the events stop when the session ends", async () => {
  const { app, signIn, fake } = await setup({ checkEvery: 0 }),
    { cookies } = await signIn("anna");
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as AddressInfo,
    listen = () =>
      fetch(`http://127.0.0.1:${port}/api/events`, {
        headers: { ...SAME, cookie: cookies().replace("-8080", `-${port}`) },
      });
  const r = await listen(),
    text = r.text().catch(() => "cut");
  expect(r.status).toBe(200);
  fake.auth.forget("anna");
  // another page of the same person finds out
  expect((await listen()).status).toBe(401);
  await expect(text).resolves.toBeTruthy();
});

test("a page that is left open is checked too", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const { app, signIn, fake } = await setup({ checkEvery: 0 }),
    { cookies } = await signIn("anna");
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as AddressInfo,
    r = await fetch(`http://127.0.0.1:${port}/api/events`, {
      headers: { ...SAME, cookie: cookies().replace("-8080", `-${port}`) },
    }),
    ended = r.text().catch(() => "cut");
  fake.auth.forget("anna");
  vi.advanceTimersByTime(25_000);
  await expect(ended).resolves.toBeTruthy();
});

test("each page hears of the people only what its account may know", async () => {
  const { app, signIn, fake } = await setup(),
    anna = await signIn("anna"),
    bruno = await signIn("bruno");
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as AddressInfo,
    listen = async ({ cookies }: typeof anna) => {
      const stop = new AbortController(),
        heard: Self[] = [],
        r = await fetch(`http://127.0.0.1:${port}/api/events`, {
          headers: { ...SAME, cookie: cookies().replace("-8080", `-${port}`) },
          signal: stop.signal,
        });
      onTestFinished(() => stop.abort());
      (async () => {
        let text = "";
        for await (const chunk of r.body!.pipeThrough(new TextDecoderStream())) {
          text += chunk;
          for (const [whole, data] of text.matchAll(/event: people\ndata: (.*)\n\n/g)) {
            heard.push(JSON.parse(data!));
            text = text.replace(whole, "");
          }
        }
      })().catch(() => {});
      return heard;
    },
    [byAnna, byBruno] = await Promise.all([listen(anna), listen(bruno)]);
  await vi.waitFor(() => expect([byAnna.length, byBruno.length]).toEqual([1, 1]));
  await anna.ask("POST", "/api/edits", {
    kind: "describe",
    element: "room/tv",
    sheet: [{ ...SHEET.accessPoint, value: "Ripetitore" }],
  });
  await anna.ask("POST", "/api/people/person.anna/devices", { entity: "device_tracker.wifi" });
  await vi.waitFor(() => expect(byAnna.at(-1)!.people[0]!.near).toEqual({ kind: "wifi", element: "room/tv" }));
  await anna.ask("PUT", "/api/me", { share: true });
  await vi.waitFor(() => expect(byBruno).toHaveLength(2)); // nothing in between
  expect(byBruno.map((s) => s.people[0]!.near?.kind)).toEqual([undefined, "wifi"]);
  expect(JSON.stringify(byBruno)).not.toContain("device_tracker");
  fake.set("person.anna", "not_home", { friendly_name: "Anna", user_id: "anna", latitude: 45.1, longitude: 10.9 });
  fake.set("device_tracker.wifi", "not_home", { source_type: "router", connected_to: "" });
  await vi.waitFor(() => expect(byBruno.at(-1)!.people[0]).toMatchObject({ home: false, near: null }));
  expect(JSON.stringify([byAnna, byBruno])).not.toMatch(/45\.1|latitude/);
});

test("a copy of the house has nothing of the people, and importing one changes nothing for them", async () => {
  const { app, signIn, db } = await setup(),
    { ask, cookies } = await signIn("anna"),
    add = { entity: "device_tracker.wifi" },
    bring = async (payload: Buffer) =>
      (
        await app.inject({
          method: "POST",
          url: "/api/import?replace=true",
          headers: { ...SAME, host: "localhost:8080", "content-type": "application/octet-stream", cookie: cookies() },
          payload,
        })
      ).statusCode;
  await ask("PUT", "/api/me", { share: true });
  await ask("POST", "/api/people/person.anna/devices", add);
  await ask("PUT", "/api/people/person.anna", { hidden: true });
  const file = (await ask("GET", "/api/export")).raw.rawPayload,
    { id, token } = db.select().from(session).get()!;
  for (const secret of [id, "Anna", "person.anna", "device_tracker.wifi", token])
    expect(file.includes(secret)).toBe(false);
  await ask("PUT", "/api/me", { share: false });
  expect(await bring(file)).toBe(200);
  const { account, people } = (await ask("GET", "/api/me")).body.data;
  expect(account.share).toBe(false);
  expect(people[0]).toMatchObject({ hidden: true, devices: [{}, {}] });
});

test("the devices of the people are for administrators, what one shows is for each", async () => {
  const { signIn } = await setup(),
    anna = await signIn("anna"),
    bruno = await signIn("bruno"),
    url = "/api/people/person.anna/devices",
    wifi = "device_tracker.wifi",
    seenBy = async (who: typeof anna) => (await who.ask("GET", "/api/me")).body.data.people[0];
  expect((await anna.ask("GET", "/api/trackers?q=wifi")).body.data).toEqual([
    expect.objectContaining({ entity: wifi, place: "Ripetitore", suited: true }),
  ]);
  for (const [method, path] of [
    ["GET", "/api/trackers"],
    ["GET", "/api/access-points"],
    ["POST", url],
    ["DELETE", `${url}/${wifi}`],
    ["PUT", "/api/people/person.anna"],
  ] as const)
    expect([path, (await bruno.ask(method, path)).status]).toEqual([path, 403]);
  expect((await anna.ask("POST", url, { entity: wifi })).status).toBe(200);
  expect((await seenBy(anna)).devices).toHaveLength(2);
  expect((await seenBy(bruno)).devices).toBeNull();
  expect((await anna.ask("DELETE", `${url}/${wifi}`)).status).toBe(200);
  expect((await seenBy(anna)).devices).toHaveLength(1);
  expect((await anna.ask("GET", "/api/access-points")).body.data).toEqual(["Ripetitore"]);
  expect((await bruno.ask("PUT", "/api/me", { share: true })).status).toBe(200);
  expect((await bruno.ask("GET", "/api/me")).body.data.account.share).toBe(true);
  expect((await anna.ask("PUT", "/api/people/person.anna", { hidden: "yes" })).status).toBe(400);
  expect((await anna.ask("PUT", "/api/people/person.anna", { hidden: true })).status).toBe(200);
  expect((await seenBy(anna)).hidden).toBe(true);
  expect(JSON.stringify((await bruno.ask("GET", "/api/me")).body)).not.toContain("person.anna");
});

test("without Home Assistant only this computer comes in, unless it was asked for", async () => {
  const dataDir = tempDir(),
    { db } = await load(dataDir, writeModel(tempDir(), houseWithDevices())),
    open = (login?: "off") => {
      const app = buildApp({ db, dataDir, webDir: tempDir(), login });
      onTestFinished(() => app.close());
      return app;
    };
  for (const { ask } of [browser(open(), "http://127.0.0.1:8080"), browser(open("off"), SAFE)]) {
    expect((await ask("GET", "/api/me")).body.data).toEqual({ account: null, people: [] });
    expect((await ask("GET", "/api/export")).status).toBe(200);
    expect((await ask("POST", "/api/login", { place: "" })).status).toBe(409);
    expect((await ask("PUT", "/api/me", { share: true })).status).toBe(409);
  }
  // something in front that writes its own address there
  const asked = (headers: object) => open().inject({ url: "/api/export", headers: { ...SAME, ...headers } });
  expect((await asked({ host: "127.0.0.1:8080", "x-forwarded-for": "203.0.113.9" })).statusCode).toBe(403);
  expect((await asked({ host: "localhost", "cf-connecting-ip": "203.0.113.9" })).statusCode).toBe(403);
  expect((await asked({ host: "localhost.evil.example" })).statusCode).toBe(403);
  expect((await asked({ host: "localhost" })).statusCode).toBe(200);
  const { ask } = browser(open(), SAFE);
  for (const url of ["/api/me", "/api/house", "/api/export"]) {
    const { status, body } = await ask("GET", url);
    expect([url, status, body.error]).toEqual([url, 403, expect.stringContaining("LOGIN=off")]);
  }
});
