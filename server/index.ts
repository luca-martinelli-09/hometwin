import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { buildApp } from "./app.ts";
import { connectIdentity } from "./auth/identity.ts";
import { dailyBackup } from "./db/database.ts";
import { connectHome, NO_HOME } from "./ha/client.ts";
import { prepare } from "./prepare.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const optional = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined); // compose passes what is not set as an empty text
const settings = z
  .object({
    HOST: z.string().default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    DATA_DIR: z.string().default(resolve(root, "data")),
    APP_NAME: optional,
    LOG_LEVEL: z.enum(["error", "warn", "info", "debug"]).default("info"),
    HA_URL: optional.pipe(z.url({ protocol: /^https?$/ }).optional()),
    HA_TOKEN: optional,
    HA_TOKEN_FILE: optional,
    HA_PUBLIC_URL: optional.pipe(z.url({ protocol: /^https?$/ }).optional()),
    LOGIN: optional.pipe(z.enum(["on", "off"]).optional()),
  })
  .refine((e) => !e.HA_URL || e.HA_TOKEN || e.HA_TOKEN_FILE, "HA_URL needs HA_TOKEN, or HA_TOKEN_FILE")
  .safeParse(process.env);
if (!settings.success) {
  process.stderr.write(`Wrong settings:\n${z.prettifyError(settings.error)}\n`);
  process.exit(1);
}
const env = settings.data;

const { db, backup } = await prepare(env.DATA_DIR);
const withoutSlash = (url: string) => url.replace(/\/+$/, ""),
  ha = env.HA_URL
    ? {
        url: withoutSlash(env.HA_URL),
        token: env.HA_TOKEN ?? readFileSync(env.HA_TOKEN_FILE!, "utf8").trim(),
      }
    : undefined;
const home = ha
  ? connectHome({
      ...ha,
      // the connection starts first, but speaks only when the app is there
      log: {
        info: (data, message) => app.log.info(data, message),
        warn: (data, message) => app.log.warn(data, message),
        error: (data, message) => app.log.error(data, message),
      },
    })
  : NO_HOME;
const app = buildApp({
  db,
  dataDir: env.DATA_DIR,
  webDir: resolve(root, "dist"),
  name: env.APP_NAME,
  home,
  login:
    env.LOGIN === "off"
      ? "off"
      : ha && {
          identity: connectIdentity({ ...ha, publicUrl: withoutSlash(env.HA_PUBLIC_URL ?? ha.url) }),
          isReachable: () => home.connection !== "connecting",
        },
  logger: { level: env.LOG_LEVEL },
});
if (env.LOGIN === "off") app.log.warn("LOGIN=off: whoever reaches this address uses the house");
if (backup) app.log.info(`Copy made before the update: ${backup}`);

const HOUR = 3_600_000;
// a full disk must not keep the house closed: the copy is tried again every hour
const copyToday = () => dailyBackup(db, env.DATA_DIR).catch((error) => app.log.error(error, "Daily copy failed"));
await copyToday();
const timer = setInterval(copyToday, HOUR);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, async () => {
    clearInterval(timer);
    home.close();
    await app.close();
    db.$client.close();
  });
await app.listen({ host: env.HOST, port: env.PORT });
