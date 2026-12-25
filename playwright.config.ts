import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

/** The real graphics card is ten times faster; without one (CI) the drawing is done by the processor. */
const GRAPHICS = process.env.CI
  ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
  : ["--use-angle=gl-egl", "--ignore-gpu-blocklist"];
/** The first of five ports in a row: two runs at the same time need two different ones. */
const FIRST = Number(process.env.E2E_PORT ?? 8091),
  [HOME, CHANGED, LINKED, GUARDED] = [0, 1, 2, 4].map((i) => `http://127.0.0.1:${FIRST + i}`) as [
    string,
    string,
    string,
    string,
  ],
  FAKE = FIRST + 3;

// every worker reads this file again: the folders are made once
process.env.E2E_DATA ??= mkdtempSync(join(tmpdir(), "casa-e2e-"));

const server = (url: string, env: Record<string, string>) => ({
  command: "node server/index.ts",
  url: `${url}/api/health`,
  env: { PORT: new URL(url).port, LOG_LEVEL: "warn", HA_URL: "", HA_TOKEN: "", ...env },
});

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 3,
  globalSetup: "./tests/e2e/setup.ts",
  use: {
    channel: "chrome",
    actionTimeout: 8_000,
    viewport: { width: 1280, height: 800 },
    locale: "it-IT",
    launchOptions: { args: GRAPHICS },
  },
  projects: [
    { name: "home", testMatch: ["home.spec.ts", "back.spec.ts"], fullyParallel: true, use: { baseURL: HOME } },
    // every test changes the house, each in its own rooms
    { name: "editor", testMatch: "editor.spec.ts", fullyParallel: true, use: { baseURL: CHANGED } },
    // it starts empty and its tests follow one another, as a person would do the first time
    { name: "devices", testMatch: "devices.spec.ts", use: { baseURL: LINKED } },
    { name: "people", testMatch: "people.spec.ts", use: { baseURL: GUARDED } },
  ],
  webServer: [
    // first: a server that does not find it tries again only later
    { command: "node tests/demoHome.ts", port: FAKE, env: { HA_PORT: String(FAKE), HA_TOKEN: "demo" } },
    server(HOME, { DATA_DIR: join(process.env.E2E_DATA, "home") }),
    server(CHANGED, { DATA_DIR: join(process.env.E2E_DATA, "changed") }),
    server(LINKED, {
      DATA_DIR: join(process.env.E2E_DATA, "linked"),
      HA_URL: `http://127.0.0.1:${FAKE}`,
      HA_TOKEN: "demo",
      LOGIN: "off",
    }),
    server(GUARDED, {
      DATA_DIR: join(process.env.E2E_DATA, "guarded"),
      HA_URL: `http://127.0.0.1:${FAKE}`,
      HA_PUBLIC_URL: `http://localhost:${FAKE}`, // for the browser another site, as the real one is
      HA_TOKEN: "demo",
    }),
  ],
});
