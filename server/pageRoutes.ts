import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

const FOREVER = "public, max-age=31536000, immutable";

/** The page with its files; with a name of its own, if one was chosen. */
export function pageRoutes(app: FastifyInstance, webDir: string, name?: string) {
  if (!existsSync(join(webDir, "index.html"))) return;
  if (name) {
    const read = (file: string) => readFileSync(join(webDir, file), "utf8"),
      title = name.replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
      page = read("index.html").replace(/(?<=<title>).*(?=<\/title>)/, () => title),
      manifest = JSON.stringify({ ...JSON.parse(read("manifest.webmanifest")), name, short_name: name });
    const serve = (url: string, type: string, body: string) =>
      app.get(url, async (_, reply) => reply.header("cache-control", "no-cache").type(type).send(body));
    serve("/", "text/html; charset=utf-8", page);
    serve("/index.html", "text/html; charset=utf-8", page);
    serve("/manifest.webmanifest", "application/manifest+json", manifest);
  }
  app.register(fastifyStatic, {
    root: webDir,
    decorateReply: false,
    cacheControl: false,
    setHeaders: (reply, path) => {
      reply.header("cache-control", path.includes("/assets/") ? FOREVER : "no-cache");
    },
  });
}
