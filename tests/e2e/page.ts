import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

/** Fixed time and weather, without leaving this computer. */
export async function prepare(page: Page, at = "2026-06-20T08:30:00Z", current: object = {}) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.route("https://api.open-meteo.com/**", (r) =>
    r.fulfill({
      json: { current: { interval: 900, weather_code: 0, cloud_cover: 0, temperature_2m: 21, ...current } },
    }),
  );
  await page.clock.setSystemTime(new Date(at));
  return errors;
}
/** The house is drawn. Before the canvas exists the page has not started yet, and keys would be lost. */
export async function ready(page: Page) {
  await expect(page.locator(".stage canvas:not([aria-hidden])")).toBeAttached({ timeout: 40_000 });
  await expect(page.getByText("Apro la casa…")).toBeHidden({ timeout: 40_000 });
}
export async function open(page: Page, address: string, at?: string, current?: object) {
  const errors = await prepare(page, at, current);
  await page.goto(address);
  await ready(page);
  return errors;
}
/** On a phone the panel is behind its own tab. */
export const showControls = (page: Page) =>
  page.getByRole("navigation", { name: "Viste" }).getByText("Comandi").click();
export const panel = (page: Page) => page.getByRole("complementary");
/** The search is in the panel itself: the box is always there, what it finds only while searching. */
export const search = (page: Page) => panel(page).getByRole("searchbox", { name: "Cerca nella casa" });
export const found = (page: Page) => panel(page).getByRole("region", { name: "Cerca nella casa" });
