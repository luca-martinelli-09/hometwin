import type { ApiResponse } from "../../shared/api.ts";
import { say, t } from "./language.ts";
import { leaveNotice } from "./notice.ts";

export class ApiError extends Error {
  /** 0: the server could not be reached. 428: it only wants a confirmation. */
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Every request to our server. When the login in front of the app has expired, the page opens again and shows it. */
export async function ask(path: string, options: RequestInit = {}): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(path, {
      ...options,
      redirect: "manual",
      headers: { "x-requested-with": "XMLHttpRequest", ...options.headers }, // with this Cloudflare answers 401 instead of a page
    });
  } catch {
    throw new ApiError(t("error.server"), 0);
  }
  if (r.type === "opaqueredirect" || r.status === 401) {
    const isWriting = document.activeElement?.matches("input:not([type=search]), textarea"); // it goes away with the page
    if ((options.method ?? "GET") !== "GET" || isWriting) leaveNotice(t("notice.expired"));
    location.reload();
    return new Promise(() => {});
  }
  if (r.ok) return r;
  const answer = (await r.json().catch(() => null)) as ApiResponse<never> | null;
  throw new ApiError(answer && !answer.success ? say(answer.error) : t("error.answer"), r.status);
}

export async function request<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  const r = await ask(path, {
    method,
    keepalive: method !== "GET", // a change arrives also when the page is closed right after it
    ...(body !== undefined && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });
  return ((await r.json()) as { data: T }).data;
}

export const signOut = () => request("POST", "/api/logout");
