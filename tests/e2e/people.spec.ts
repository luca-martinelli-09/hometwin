import type { Browser, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { panel, prepare, ready, showControls } from "./page.ts";

test.describe.configure({ mode: "serial" });

/** Presses the button, and says who it is on the page of Home Assistant. */
async function signIn(page: Page, who: string) {
  await page.getByRole("button", { name: "Accedi con Home Assistant" }).click();
  await expect(page).toHaveTitle("Finto Home Assistant");
  await page.getByRole("link", { name: who }).click();
}
/** The app as somebody else sees it, on another device. */
async function as(browser: Browser, who: string, url: string, options: object = {}) {
  const context = await browser.newContext({ locale: "it-IT", viewport: { width: 1280, height: 800 }, ...options }),
    page = await context.newPage();
  await prepare(page);
  await page.goto(url);
  await signIn(page, who);
  return page;
}
const people = (page: Page) => panel(page).getByRole("region", { name: "Persone" }).getByRole("listitem");
const openAccount = (page: Page) => panel(page).getByRole("button", { name: "Account di" }).click();

test("nobody comes in without an account, and only an administrator brings the house", async ({ browser, baseURL }) => {
  const bruno = await as(browser, "Bruno", baseURL!);
  await expect(bruno.getByRole("heading", { name: "Qui non c'è ancora una casa" })).toBeVisible();
  await expect(bruno.getByText("Un amministratore di Home Assistant deve prima importarla.")).toBeVisible();
  await expect(bruno.getByRole("button", { name: "Importa" })).toHaveCount(0);
  await bruno.getByRole("button", { name: "Esci" }).click();
  await expect(bruno.getByRole("heading", { name: "Entra in casa" })).toBeVisible();

  const anna = await as(browser, "Anna", baseURL!),
    [chooser] = await Promise.all([
      anna.waitForEvent("filechooser"),
      anna.getByRole("button", { name: "Importa" }).click(),
    ]);
  await chooser.setFiles("model/model.house");
  await ready(anna);
  await expect(people(anna)).toHaveText([/Anna Verdi\s*Cucina/, /Bruno\s*In casa/, /Carla\s*Fuori casa/]);
});

test("coming back from Home Assistant opens the same room, and what went wrong is told", async ({ page }) => {
  await prepare(page);
  await page.goto("/?login=refused#kitchen");
  await expect(page.getByRole("alert")).toContainText("Home Assistant non ti ha fatto entrare");
  await expect(page).toHaveURL(/\/#kitchen$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/sign-in.png" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, "Anna");
  await ready(page);
  await expect(page).toHaveURL(/\/#kitchen$/);
  await expect(panel(page).getByRole("heading", { name: "Cucina" })).toBeVisible();
  // a second visit does not ask again
  await page.goto("/");
  await ready(page);
  await expect(panel(page).getByRole("button", { name: "Account di Anna Verdi" })).toBeVisible();
});

test("people are on the house: a room, or near an access point only for those they show it to", async ({
  browser,
  baseURL,
}) => {
  const anna = await as(browser, "Anna", baseURL!),
    bruno = await as(browser, "Bruno", baseURL!);
  await Promise.all([ready(anna), ready(bruno)]);
  const roomOf = (page: Page, room: string) => page.getByRole("button", { name: new RegExp(`^${room}`) });
  await expect(roomOf(anna, "Cucina").getByRole("img", { name: "Anna Verdi" })).toBeVisible();
  // Bruno does not know where Anna is, until she shows it
  await expect(people(bruno)).toHaveText([/Bruno\s*In casa/, /Anna Verdi\s*In casa/, /Carla\s*Fuori casa/]);
  await openAccount(anna);
  const dialog = anna.getByRole("dialog");
  await dialog.getByRole("switch", { name: "Mostra agli altri in che stanza sono" }).click();
  await expect(people(bruno).nth(1)).toHaveText(/Anna Verdi\s*Cucina/);

  // the Wi-Fi name of Bruno's phone, that nobody has yet
  await dialog.getByRole("button", { name: "Aggiungi un telefono: Bruno" }).click();
  await expect(dialog.getByRole("button", { name: "Stampante" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Telefono di Anna" })).toHaveCount(0);
  await dialog.getByRole("searchbox").fill("smartphone");
  await dialog.getByRole("button", { name: "Bruno-smartphone" }).click();
  await expect(dialog.getByText("Aggiunto nell'app")).toBeVisible();
  await anna.screenshot({ path: "test-results/account.png" });
  await anna.keyboard.press("Escape");

  // and which object of the house that access point is
  await anna.goto("/#luca-bedroom");
  await ready(anna);
  await panel(anna).getByRole("button", { name: "Modifica", exact: true }).click();
  await panel(anna)
    .getByRole("button", { name: /Ripetitore/ })
    .first()
    .click();
  await panel(anna).getByRole("combobox", { name: "Nome nella rete Wi-Fi" }).click();
  await anna.getByRole("option", { name: "Ripetitore camera" }).click();
  await expect(people(bruno).first()).toHaveText(/Bruno\s*Vicino a: Camera di Luca/);
  await expect(bruno.getByRole("img", { name: "Bruno" })).toBeVisible();
  await bruno.screenshot({ path: "test-results/people.png" });
  await panel(anna).getByRole("button", { name: "Fine", exact: true }).click();
  await anna.goto("/");
  await expect(people(anna).nth(1)).toHaveText(/Bruno\s*In casa/); // he does not show it
  await people(bruno).nth(1).getByRole("button").click();
  await expect(bruno).toHaveURL(/#kitchen$/);
});

test("somebody who is only an account of the system is hidden in the editor, for everybody", async ({
  browser,
  baseURL,
}) => {
  const anna = await as(browser, "Anna", baseURL!),
    bruno = await as(browser, "Bruno", baseURL!);
  await Promise.all([ready(anna), ready(bruno)]);
  await expect(people(bruno)).toHaveCount(3);
  await panel(anna).getByRole("button", { name: "Modifica", exact: true }).click();
  await panel(anna).getByRole("button", { name: "Nascondi: Carla" }).click();
  await expect(people(anna).filter({ hasText: "Carla" })).toContainText("Solo nell'editor"); // still here, in the editor
  await people(anna).first().scrollIntoViewIfNeeded();
  await anna.screenshot({ path: "test-results/hide-people.png" });
  await expect(people(bruno)).toHaveText([/Bruno/, /Anna Verdi/]);
  await panel(anna).getByRole("button", { name: "Fine", exact: true }).click();
  await expect(people(anna)).toHaveText([/Anna Verdi/, /Bruno/]);
  await panel(anna).getByRole("button", { name: "Modifica", exact: true }).click();
  await panel(anna).getByRole("button", { name: "Mostra: Carla" }).click();
  await expect(people(bruno)).toHaveCount(3);
});

test("without being an administrator one commands, and changes nothing of the house", async ({ browser, baseURL }) => {
  const bruno = await as(browser, "Bruno", `${baseURL}/#kitchen`);
  await ready(bruno);
  await expect(panel(bruno).getByRole("button", { name: "Modifica" })).toHaveCount(0);
  await panel(bruno).getByRole("switch", { name: "Tutte le luci" }).click();
  await expect(panel(bruno).getByText("Luce accesa")).toBeVisible();
  await openAccount(bruno);
  const dialog = bruno.getByRole("dialog");
  await expect(dialog.getByText("Puoi guardare la casa e comandarla.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Aggiungi|Togli/ })).toHaveCount(0);
  await expect(dialog.getByText("Telefono di Bruno")).toBeVisible();
  await expect(dialog.getByText("Telefono di Anna")).toHaveCount(0);
});

test("signing out closes the house on every open page of that browser", async ({ browser, baseURL }) => {
  const first = await as(browser, "Anna", baseURL!, { viewport: { width: 390, height: 844 }, hasTouch: true });
  await ready(first);
  const second = await first.context().newPage();
  await prepare(second);
  await second.goto("/#kitchen");
  await ready(second);
  await showControls(first);
  await expect(people(first).first()).toBeInViewport();
  await first.waitForTimeout(400); // the panel has come in
  await first.screenshot({ path: "test-results/people-phone.png" });
  const widths = await people(first).evaluateAll((all) =>
    all.map((li) => Math.round(li.firstElementChild!.getBoundingClientRect().width)),
  );
  expect(widths).toEqual([widths[0], widths[0], widths[0]]);
  expect(widths[0]).toBeGreaterThan(150);
  await openAccount(first);
  await first.screenshot({ path: "test-results/account-phone.png" });
  const { scrollWidth, clientWidth } = await first
    .getByRole("dialog")
    .evaluate(({ scrollWidth, clientWidth }) => ({ scrollWidth, clientWidth }));
  expect(scrollWidth).toBe(clientWidth);
  await first.getByRole("button", { name: "Esci" }).click();
  await expect(first.getByRole("heading", { name: "Entra in casa" })).toBeVisible();
  // going back leaves the app, instead of passing again through every place seen before
  await expect.poll(() => first.evaluate(() => history.state?.trail?.length ?? 1)).toBe(1);
  await second.bringToFront();
  await expect(second.getByRole("heading", { name: "Entra in casa" })).toBeVisible({ timeout: 15_000 });
});
