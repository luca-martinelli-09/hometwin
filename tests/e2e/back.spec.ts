import type { Browser, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { found, open, panel, ready, search } from "./page.ts";

const heading = (page: Page, name: string) => panel(page).getByRole("heading", { level: 1, name });
const steps = (page: Page) => page.evaluate(() => history.length);
async function onPhone(browser: Browser, address: string) {
  const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      locale: "it-IT",
      baseURL: test.info().project.use.baseURL!,
    }),
    page = await context.newPage(),
    errors = await open(page, address);
  return { page, errors, tab: (name: string) => page.getByRole("navigation", { name: "Viste" }).getByText(name).tap() };
}

test("on a phone going back undoes the last thing, one at a time, before it leaves the app", async ({ browser }) => {
  const { page, errors, tab } = await onPhone(browser, "/#3");
  await page.locator(".stage").getByRole("button", { name: "Cucina" }).tap();
  await expect(page).toHaveURL(/#kitchen$/);
  await tab("Comandi");
  await expect(heading(page, "Cucina")).toBeVisible();
  await panel(page).getByRole("button", { name: "Impostazioni" }).tap();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(heading(page, "Cucina")).toBeVisible();
  await page.goBack();
  await expect(panel(page)).toBeHidden();
  await expect(page).toHaveURL(/#kitchen$/);
  await page.goBack();
  await expect(page).toHaveURL(/#3$/);
  await page.goForward();
  await expect(page).toHaveURL(/#kitchen$/);
  expect(errors).toEqual([]);
  await page.context().close();
});

test("on a phone the search goes back to the panel, and what it found goes back over it", async ({ browser }) => {
  const { page, tab } = await onPhone(browser, "/#3");
  await tab("Comandi");
  await search(page).tap();
  await expect(found(page)).toBeVisible();
  await page.goBack();
  await expect(found(page)).toBeHidden();
  await expect(heading(page, "Appartamento")).toBeVisible();
  await search(page).tap();
  await search(page).fill("cucina");
  await found(page).getByRole("button", { name: "Cucina" }).first().tap();
  await expect(heading(page, "Cucina")).toBeVisible();
  await page.goBack(); // not to the search
  await expect(found(page)).toBeHidden();
  await expect(heading(page, "Appartamento")).toBeVisible();
  await page.context().close();
});

test("closing by hand leaves no steps behind", async ({ page }) => {
  await open(page, "/#3");
  const before = await steps(page),
    settings = panel(page).getByRole("button", { name: "Impostazioni" });
  for (let i = 0; i < 3; i++) {
    await page.locator("#clock").click();
    await expect(heading(page, "Ora e meteo")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(heading(page, "Appartamento")).toBeVisible();
    await settings.click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  }
  expect(await steps(page)).toBe(before + 1); // the one just left is still there to go forward
  await page.goForward(); // to the settings, that are not opened again by themselves
  await panel(page)
    .getByRole("button", { name: /^Cucina/ })
    .click();
  await expect(page).toHaveURL(/#kitchen$/);
  await page.goBack();
  await expect(page).toHaveURL(/#3$/);
});

test("the editor goes back from the object to the list, then out", async ({ page }) => {
  await open(page, "/#kitchen");
  await panel(page).getByRole("button", { name: "Modifica", exact: true }).click();
  const objects = panel(page).getByRole("button", { name: "Frigorifero", exact: true });
  await objects.click();
  await expect(heading(page, "Frigorifero")).toBeVisible();
  await page.goBack();
  await expect(objects).toBeVisible();
  await page.goBack();
  await expect(panel(page).getByRole("button", { name: "Modifica", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/#kitchen$/);
});

test("the page read again with something open goes back all the same", async ({ page }) => {
  await open(page, "/#3");
  await panel(page)
    .getByRole("button", { name: /^Cucina/ })
    .click();
  await expect(heading(page, "Cucina")).toBeVisible();
  await panel(page).getByRole("button", { name: "Impostazioni" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.reload();
  await ready(page);
  await expect(heading(page, "Cucina")).toBeVisible();
  await page.goBack();
  await expect(heading(page, "Appartamento")).toBeVisible();
});

test("an address written by hand is one more step", async ({ page }) => {
  await open(page, "/#3");
  await page.goto("/#kitchen");
  await expect(heading(page, "Cucina")).toBeVisible();
  await page.goBack();
  await expect(heading(page, "Appartamento")).toBeVisible();
});
