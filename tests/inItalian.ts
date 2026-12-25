import { it } from "../shared/languages/it.ts";
import type { Message } from "../shared/message.ts";
import { translator } from "../shared/message.ts";

const say = translator(it, "it-IT");
/** The same data, with every message as an Italian page shows it. */
export function inItalian(data: any): any {
  if (Array.isArray(data)) return data.map(inItalian);
  if (!data || typeof data !== "object") return data;
  if (typeof data.key === "string" && data.key in it) return say(data as Message);
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, inItalian(v)]));
}
