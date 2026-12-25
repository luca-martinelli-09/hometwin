import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { expect, test } from "vitest";
import { buildApp } from "../server/app.ts";
import { load, smallHouse, tempDir, writeModel } from "./fixtures.ts";
import { inItalian } from "./inItalian.ts";

async function app(name?: string) {
  const dataDir = tempDir(),
    webDir = tempDir();
  mkdirSync(join(webDir, "assets"));
  writeFileSync(join(webDir, "index.html"), "<title>Casa</title>");
  writeFileSync(join(webDir, "manifest.webmanifest"), '{"name":"Casa","short_name":"Casa","id":"/"}');
  writeFileSync(join(webDir, "assets/app-1.js"), "1");
  const { db } = await load(dataDir, writeModel(tempDir(), smallHouse()));
  return buildApp({ db, dataDir, webDir, name });
}
const V = "0000000000000001";
/** As the page asks: browsers write this header themselves. */
const get = (a: Awaited<ReturnType<typeof app>>, url: string) =>
  a.inject({ url, headers: { "sec-fetch-site": "same-origin" } });

test("the house: levels, rooms and lights in use", async () => {
  const { data, success } = (await get(await app(), "/api/house")).json();
  expect(success).toBe(true);
  expect(data).toMatchObject({
    modelVersion: V,
    name: "Casa di prova",
    levels: [{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }],
  });
  expect(data.spaces).toEqual([
    expect.objectContaining({
      id: "room",
      level: 3,
      area: 12,
      outline: [
        [0, 0],
        [400, 0],
        [400, 300],
        [0, 300],
      ],
    }),
  ]);
  expect(data.lights).toEqual([
    { id: "room/lamp", space: "room", name: "Plafoniera", lumen: 800, kelvin: 3000, color: null, tunable: false },
    expect.objectContaining({ id: "garden/lamp", space: null }),
  ]);
});

test("model files are compressed, cached and tied to their version", async () => {
  const a = await app(),
    bin = await get(a, `/model/${V}/level-3.bin`);
  expect(bin.headers).toMatchObject({
    "content-encoding": "gzip",
    "content-type": "application/octet-stream",
    "cache-control": "private, max-age=31536000, immutable",
  });
  expect(bin.rawPayload.equals(gzipSync("light 3"))).toBe(true);
  expect((await get(a, `/model/${V}/level-3.json`)).json()).toEqual({ vertices: 3 });
  for (const url of [
    "/model/0000000000000009/level-3.bin",
    `/model/${V}/level-.json`,
    `/model/${V}/level-7.bin`,
    `/model/${V}/house.json`,
    "/model/..%2F/level-3.bin",
    `/model/${V}/level-3.bin.gz`,
    "/api/nothing",
  ]) {
    const r = await get(a, url);
    expect([url, r.statusCode, inItalian(r.json())]).toEqual([url, 404, { success: false, error: "Non trovato." }]);
  }
});

test("page, health and security headers", async () => {
  const a = await app(),
    page = await a.inject("/");
  expect(page.body).toContain("<title>Casa</title>");
  expect(page.headers).toMatchObject({
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
    "content-security-policy": expect.stringContaining("frame-ancestors 'none'"),
  });
  expect((await a.inject("/assets/app-1.js")).headers["cache-control"]).toContain("immutable");
  const odd = await a.inject("/%");
  expect([odd.statusCode, inItalian(odd.json()), odd.headers["x-content-type-options"]]).toEqual([
    400,
    { success: false, error: "Richiesta non valida." },
    "nosniff",
  ]);
  expect((await a.inject("/api/health")).json()).toEqual({ success: true, data: null });
});

test("the app can have another name, in the browser and under its icon", async () => {
  const a = await app("Da $& <Noi> & Co");
  for (const url of ["/", "/index.html"]) {
    const page = await a.inject(url);
    expect(page.body).toBe("<title>Da $&amp; &lt;Noi> &amp; Co</title>");
    expect(page.headers).toMatchObject({ "cache-control": "no-cache", "content-type": "text/html; charset=utf-8" });
  }
  const manifest = await a.inject("/manifest.webmanifest");
  expect(manifest.json()).toEqual({ name: "Da $& <Noi> & Co", short_name: "Da $& <Noi> & Co", id: "/" });
  expect(manifest.headers).toMatchObject({
    "cache-control": "no-cache",
    "content-type": expect.stringContaining("application/manifest+json"),
  });
  expect((await a.inject("/assets/app-1.js")).body).toBe("1");
  expect((await (await app()).inject("/manifest.webmanifest")).json().name).toBe("Casa");
});

test("the house is only for its own page", async () => {
  const a = await app();
  for (const url of ["/api/house", "/%61pi/house", `/model/${V}/level-3.json`, "/api/links", "/api/events"])
    for (const site of ["cross-site", "same-site", "none", undefined]) {
      const r = await a.inject({ url, headers: site ? { "sec-fetch-site": site } : {} });
      expect([url, site, r.statusCode, r.json().success]).toEqual([url, site, 403, false]);
    }
  expect((await a.inject("/api/health")).statusCode).toBe(200);
});
