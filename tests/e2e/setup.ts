import { readFileSync, rmSync } from "node:fs";
import type { FullConfig } from "@playwright/test";

/** The house comes from outside the app: the servers that do not start empty get it before the tests; the data go away after them. */
export default async function setup(config: FullConfig) {
  const model = readFileSync("model/model.house"),
    ready = config.projects.filter((p) => p.name === "home" || p.name === "editor");
  await Promise.all(
    ready.map(async ({ use }) => {
      const r = await fetch(`${use.baseURL}/api/import`, {
        method: "POST",
        headers: { "content-type": "application/octet-stream", "sec-fetch-site": "same-origin" },
        body: model,
      });
      if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    }),
  );
  return () => rmSync(process.env.E2E_DATA!, { recursive: true, force: true, maxRetries: 3 });
}
