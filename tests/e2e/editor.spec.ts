import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { found, open, panel, ready, search, showControls } from "./page.ts";

const button = (page: Page, name: string | RegExp) => panel(page).getByRole("button", { name, exact: true });
const field = (page: Page, name: string) => panel(page).getByLabel(name, { exact: true });
async function edit(page: Page, address: string) {
  const errors = await open(page, address);
  await button(page, "Modifica").click();
  await expect(panel(page).getByRole("heading", { name: "Mobili e altri oggetti" })).toBeVisible();
  return errors;
}
/** Every change is saved by itself: it waits for the answer. */
async function write(page: Page, name: string, value: string) {
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/edits") && r.request().method() === "POST");
  await field(page, name).fill(value);
  await field(page, name).press("Tab");
  expect((await saved).status()).toBe(200);
}
async function choose(page: Page, select: string, option: string) {
  await panel(page).getByRole("combobox", { name: select, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
}
/** The other tests change other rooms at the same time: their changes are not the last ones of this page. */
const onlyChangesIn = (page: Page, room: string) =>
  page.route("**/api/edits", async (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    // the page may be closed while it is still asking
    const response = await r
      .fetch({ headers: { ...r.request().headers(), "sec-fetch-site": "same-origin" } })
      .catch(() => null);
    if (!response) return;
    const { success, data } = await response.json();
    data.changes = data.changes.filter((c: { element: string }) => c.element.startsWith(`${room}/`));
    await r.fulfill({ response, json: { success, data } });
  });
/** The room as it is drawn, once the light and the markers have settled; the rooms behind it, at the top, belong to other tests. */
async function drawing(page: Page) {
  await page.waitForTimeout(400);
  const { x, y, width, height } = (await page.locator(".stage").boundingBox())!;
  return (await page.screenshot({ clip: { x, y: y + height / 4, width, height: (height * 3) / 4 } })).toString(
    "base64",
  );
}

test("the sheet of the router is written once and read by pressing it", async ({ page }) => {
  const errors = await edit(page, "/#study");
  await button(page, "Router").click();
  await write(page, "Indirizzo IP", "192.168.1.1");
  await write(page, "Marca", "Fritz");
  await button(page, "Aggiungi un campo").click();
  await write(page, "Nome del campo", "Garanzia");
  await write(page, "Garanzia", "2 anni");
  await write(page, "Note", "Si riavvia dal tasto dietro");
  await write(page, "Nome", "Router di casa");
  await expect(panel(page).getByRole("heading", { level: 1 })).toHaveText("Router di casa");
  // Escape takes back only what was being written
  await field(page, "Marca").fill("Altro");
  await field(page, "Marca").press("Escape");
  await expect(field(page, "Marca")).toHaveValue("Fritz");
  // two fields left one right after the other: the second must not take the first away
  await field(page, "Modello").fill("7590");
  await field(page, "Numero di serie").fill("ABC123");
  await field(page, "Note").focus();
  await expect(field(page, "Modello")).toHaveValue("7590");
  await button(page, "Fine").click();
  await page.getByRole("button", { name: "Router di casa" }).click();
  const card = page.getByRole("dialog");
  await expect(card).toContainText("Fritz");
  await expect(card).toContainText("7590");
  await expect(card).toContainText("ABC123");
  await expect(card).toContainText("Garanzia");
  await expect(card).toContainText("Si riavvia dal tasto dietro");
  await expect(card.getByRole("link", { name: "192.168.1.1" })).toHaveAttribute("href", "http://192.168.1.1/");
  await page.screenshot({ path: "test-results/card.png" });
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  // opened from the search, which is no longer there: the keyboard goes on from the panel
  await page.keyboard.press("/");
  await page.keyboard.type("router di casa");
  await page.keyboard.press("Enter");
  await expect(card).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(panel(page).getByRole("heading", { level: 1 })).toBeFocused();
  await page.getByRole("button", { name: "Router di casa" }).click();
  await card.getByRole("button", { name: "Modifica" }).click();
  await expect(field(page, "Marca")).toHaveValue("Fritz");
  expect(errors).toEqual([]);
});

test("a link is typed key by key, and its card opens it", async ({ page }) => {
  await edit(page, "/#hallway");
  await panel(page).getByRole("listitem").getByRole("button").first().click();
  const link = field(page, "Link");
  await link.click();
  await page.keyboard.type("www.avm.de/router");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(link).toHaveValue("www.avm.de/router");
});

test("what could not be saved stays in its field, and is sent again", async ({ page }) => {
  await edit(page, "/#main-bathroom");
  await panel(page).getByRole("listitem").getByRole("button").first().click();
  await page.route("**/api/edits", (r) => (r.request().method() === "POST" ? r.abort() : r.fallback()));
  await field(page, "Note").fill("Comprata nel 2020");
  await field(page, "Marca").focus();
  await expect(panel(page).getByText("Non salvato")).toBeVisible();
  await expect(field(page, "Note")).toHaveValue("Comprata nel 2020");
  const asked = page.waitForEvent("dialog");
  void page.close({ runBeforeUnload: true });
  expect((await asked).type()).toBe("beforeunload");
  await (await asked).dismiss();
  await page.unroute("**/api/edits");
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/edits") && r.request().method() === "POST");
  await button(page, "Riprova").click();
  expect((await saved).status()).toBe(200);
  await expect(panel(page).getByText("Non salvato")).toBeHidden();
  await expect(field(page, "Note")).toHaveValue("Comprata nel 2020");
  // somebody else writes in the same field meanwhile: what is being written stays
  await field(page, "Note").fill("Comprata nel 2021");
  await page.evaluate(async () => {
    const { data } = await (await fetch("/api/edits")).json(),
      { id } = data.items.find((i: { note: string }) => i.note === "Comprata nel 2020");
    await fetch("/api/edits", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "describe", element: id, note: "Di un altro" }),
    });
  });
  await page.waitForTimeout(800);
  await expect(field(page, "Note")).toHaveValue("Comprata nel 2021");
  // and it is saved also when the page is closed or read again
  await page.reload();
  await expect(async () => {
    const notes = await page.evaluate(async () =>
      (await (await fetch("/api/edits")).json()).data.items.map((i: { note: string }) => i.note),
    );
    expect(notes).toContain("Comprata nel 2021");
  }).toPass();
});

test("undoing right after a change undoes that one", async ({ page }) => {
  await onlyChangesIn(page, "study");
  await edit(page, "/#study");
  await button(page, "Raspberry Pi").click();
  await write(page, "Marca", "Raspberry");
  await page.route("**/api/edits**", async (r) => {
    await new Promise((done) => setTimeout(done, 300));
    await r.fallback();
  });
  await write(page, "Modello", "4B");
  await field(page, "Numero di serie").fill("123");
  await button(page, "Torna a Studio").click();
  await button(page, "Annulla l'ultima").click();
  await button(page, "Annulla l'ultima").click();
  await page.waitForTimeout(2_500);
  await button(page, "Raspberry Pi").click();
  await expect(field(page, "Marca")).toHaveValue("Raspberry");
  await expect(field(page, "Modello")).toHaveValue("");
  await expect(field(page, "Numero di serie")).toHaveValue("");
});

test("with the keyboard one is never sent back to the top", async ({ page }) => {
  await edit(page, "/#laundry");
  await panel(page).getByRole("listitem").getByRole("button").first().click();
  const focused = () => page.evaluate(() => document.activeElement?.closest("aside, dialog") !== null);
  await button(page, "Aggiungi un campo").press("Enter");
  await expect(field(page, "Nome del campo")).toBeFocused();
  await page.keyboard.type("Garanzia");
  await page.keyboard.press("Enter");
  await expect(field(page, "Garanzia")).toBeFocused();
  await page.keyboard.type("2 anni");
  await page.keyboard.press("Tab");
  await button(page, "Togli il campo Garanzia").press("Enter");
  await expect(field(page, "Garanzia")).toBeHidden();
  expect(await focused()).toBe(true);
});

test("a bed is dragged, stays there for everybody, and goes back", async ({ page, browser }) => {
  const errors = await edit(page, "/#luca-bedroom"),
    window = await browser.newContext(), // in the same one the page behind slows down
    other = await window.newPage();
  await open(other, "/#luca-bedroom");
  const before = await drawing(other);
  await button(page, "Letto").click();
  await expect(field(page, "Dalla parete")).toHaveValue("13");
  const stage = (await page.locator(".stage").boundingBox())!,
    at = [stage.x + stage.width * 0.63, stage.y + stage.height * 0.37] as const;
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0] - 60, at[1] + 30, { steps: 5 });
  await expect(field(page, "Dall'angolo sinistro")).not.toHaveValue("0");
  await page.keyboard.press("Escape"); // let go: it was a mistake
  await expect(field(page, "Dall'angolo sinistro")).toHaveValue("0");
  await page.mouse.up();
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0] - 110, at[1] + 60, { steps: 5 });
  await page.mouse.up();
  await expect(button(page, "Rimetti dov'era")).toBeVisible();
  const left = await field(page, "Dall'angolo sinistro").inputValue();
  expect(Number(left.replace(",", "."))).toBeGreaterThan(50);
  await expect(panel(page).getByRole("status").filter({ hasText: "Tocca:" })).toBeVisible();
  await page.screenshot({ path: "test-results/moved.png" });
  // the other page is told, and draws it there
  await expect(async () => expect((await drawing(other)) === before).toBe(false)).toPass();
  await page.reload();
  await ready(page);
  await button(page, "Modifica").click();
  await expect(panel(page).getByText(/^\d+ oggetti aspettano/)).toBeVisible();
  const moved = await page.evaluate(async () => (await (await fetch("/api/house")).json()).data.arrangement.moved);
  expect(moved.map((m: { id: string }) => m.id)).toContain("luca-bedroom/electric-blanket"); // it went along
  await button(page, "Letto").click();
  await expect(field(page, "Dall'angolo sinistro")).toHaveValue(left);
  await button(page, "Rimetti dov'era").click();
  await expect(field(page, "Dall'angolo sinistro")).toHaveValue("0");
  await expect(button(page, "Rimetti dov'era")).toBeHidden();
  await expect(async () => expect((await drawing(other)) === before).toBe(true)).toPass();
  await window.close();
  expect(errors).toEqual([]);
});

test("measures are written with a comma, and stop at the corners", async ({ page }) => {
  await edit(page, "/#small-bedroom");
  await button(page, "Letto singolo").click();
  await write(page, "Dalla parete", "20,5");
  await expect(field(page, "Dalla parete")).toHaveValue("20,5");
  await write(page, "Dall'angolo sinistro", "9999");
  await expect(field(page, "Dall'angolo destro")).toHaveValue("0");
  await field(page, "Da terra").fill("tanto");
  await field(page, "Da terra").press("Enter");
  await expect(field(page, "Da terra")).toHaveValue("0");
  await button(page, "Ruota di 15 gradi in senso orario").click();
  await expect(field(page, "Angolo")).toBeVisible(); // no longer along a wall
});

test("a plate is added, filled and tied to its lamp, then undone", async ({ page }) => {
  await onlyChangesIn(page, "kitchen");
  const errors = await edit(page, "/#kitchen");
  await button(page, "Aggiungi una placca").click();
  await page.getByRole("dialog").getByRole("button", { name: "Interruttore", exact: true }).click();
  await expect(panel(page).getByRole("status", { name: "Posti" })).toHaveText("1");
  await button(page, "Aggiungi un posto a destra").click();
  await expect(panel(page).getByRole("status", { name: "Posti" })).toHaveText("2");
  await choose(page, "Posto 2", "Presa");
  await choose(page, "Tipo del tasto al posto 1", "Pulsante");
  await button(page, "Aggiungi una luce al tasto al posto 1").click();
  const finder = page.getByRole("dialog");
  await finder.getByRole("searchbox").fill("lampada sopra il tavolo cucina");
  await finder.getByRole("searchbox").press("Enter");
  await expect(button(page, "Togli: Lampada sopra il tavolo")).toBeVisible();
  await write(page, "Nome", "Placca nuova");
  await page.screenshot({ path: "test-results/plate.png" });
  await button(page, "Torna a Cucina").click();
  // its socket can be linked at once, and the lamp knows its key
  await expect(button(page, "Placca nuova")).toBeVisible();
  await button(page, "Lampada sopra il tavolo").click();
  await button(page, "Placca nuova, posto 1").click();
  await button(page, "Togli dalla casa").click();
  await expect(button(page, "Placca nuova")).toBeHidden();
  await expect(button(page, "Rimetti: Placca nuova")).toBeVisible();
  await button(page, "Annulla l'ultima").click();
  await expect(button(page, "Placca nuova")).toBeVisible();
  await button(page, "Cronologia").click();
  const history = page.getByRole("dialog");
  await expect(history.getByRole("listitem").filter({ hasText: "Placca nuova" }).first()).toContainText("annullata");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#kitchen$/);
  expect(errors).toEqual([]);
});

test("furniture taken away disappears from the drawing, and comes back", async ({ page }) => {
  const errors = await edit(page, "/#living-room"),
    chosen = panel(page)
      .getByRole("button", { name: /^Divano/ })
      .first(),
    name = await chosen.innerText();
  await chosen.click();
  await button(page, "Togli dalla casa").click();
  await expect(button(page, /^Rimetti: /)).toBeVisible();
  const without = await drawing(page);
  await button(page, /^Rimetti: /).click();
  await expect(button(page, name)).toBeVisible();
  await expect(async () => expect((await drawing(page)) === without).toBe(false)).toPass();
  expect(errors).toEqual([]);
});

test("what is hidden is seen through in the editor, and nowhere else", async ({ page }) => {
  const errors = await edit(page, "/#den"),
    chosen = panel(page)
      .getByRole("button", { name: /^Divano/ })
      .first(),
    name = await chosen.innerText();
  await chosen.click();
  const solid = await drawing(page);
  await button(page, "Nascondi").click();
  await expect(button(page, "Mostra")).toBeVisible();
  await expect(panel(page).getByText("Nascosto: si vede solo qui")).toBeVisible();
  const through = await drawing(page);
  expect(through === solid).toBe(false);
  await page.screenshot({ path: "test-results/seen-through.png" });
  await page.keyboard.press("Escape");
  await expect(button(page, name)).toBeVisible(); // still in the list, to be shown again
  await button(page, "Fine").click();
  await expect(panel(page).getByRole("heading", { name: "Mobili e altri oggetti" })).toBeHidden();
  await page.screenshot({ path: "test-results/hidden.png" });
  await button(page, "Modifica").click();
  await button(page, `Mostra: ${name}`).click();
  await expect(button(page, `Mostra: ${name}`)).toBeHidden();
  await button(page, "Fine").click();
  await page.screenshot({ path: "test-results/shown.png" });
  expect(errors).toEqual([]);
});

test("the card of what somebody else hides closes by itself", async ({ page }) => {
  await open(page, "/#storage-room");
  const post = (edit: object) =>
      page.evaluate(
        async (body) =>
          (await fetch("/api/edits", { method: "POST", headers: { "content-type": "application/json" }, body })).status,
        JSON.stringify(edit),
      ),
    element = "storage-room/coat-rack";
  expect(
    await post({ kind: "describe", element, sheet: [{ group: "Casa_Own", name: "Ricordo", value: "Della nonna" }] }),
  ).toBe(200);
  const card = page.getByRole("dialog");
  await page.keyboard.press("/");
  await search(page).fill("attaccapanni");
  await found(page)
    .getByRole("button", { name: /Ripostiglio/ })
    .first()
    .click();
  await expect(card).toContainText("Della nonna");
  expect(await post({ kind: "hide", element })).toBe(200);
  await expect(card).toBeHidden();
  expect(await post({ kind: "show", element })).toBe(200);
});

test("what is fixed says so, and everything is found by its name", async ({ page }) => {
  await open(page, "/#3");
  await button(page, "Modifica").click();
  await page.keyboard.press("/");
  await search(page).fill("vasca");
  await found(page)
    .getByRole("button", { name: /^Vasca/ })
    .first()
    .click();
  await expect(panel(page).getByRole("heading", { level: 1 })).toHaveText("Vasca");
  await expect(panel(page).getByText("È fisso")).toBeVisible();
  await expect(button(page, "Togli dalla casa")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(button(page, "Vasca")).toBeVisible(); // first back to the room
  await expect(page).toHaveURL(/#[a-z-]*bathroom$/);
});

test("going from one plate to another leaves nothing of the first behind", async ({ page }) => {
  await open(page, "/#3");
  await button(page, "Modifica").click();
  const plate = panel(page).getByRole("heading", { name: "Placca", exact: true });
  for (const name of ["Interruttore vicino alla camera di Luca", "Interruttore vicino all'atrio"]) {
    await page.keyboard.press("/");
    await search(page).fill(name);
    await found(page).getByRole("button", { name }).first().click();
    await expect(panel(page).getByRole("heading", { level: 1 })).toHaveText(name);
    await expect(plate).toHaveCount(1);
  }
  await button(page, "Fine").click();
  await expect(plate).toHaveCount(0);
});

test("the room to start from is chosen in the settings", async ({ page }) => {
  await open(page, "/");
  await expect(page).not.toHaveURL(/#/);
  await expect(panel(page).getByRole("heading", { level: 1 })).toHaveText("Appartamento");
  await button(page, "Impostazioni").click();
  const settings = page.getByRole("dialog");
  await settings.getByRole("combobox", { name: "Stanza" }).click();
  await page.getByRole("option", { name: "Studio" }).click();
  await expect(settings.getByRole("combobox", { name: "Stanza" })).toContainText("Studio");
  await page.reload();
  await ready(page);
  await expect(panel(page).getByRole("heading", { level: 1 })).toHaveText("Studio");
  await page.goto("/#kitchen"); // the address still wins
  await expect(panel(page).getByRole("heading", { level: 1 })).toHaveText("Cucina");
});

test("an armchair taken from the balcony to the garden stands on the ground", async ({ page }) => {
  const errors = await edit(page, "/#0");
  await button(page, "Poltrona di legno con schienale a righe").click();
  await expect(field(page, "Da terra")).toHaveValue("150");
  await page.waitForTimeout(900); // the view gets there
  const stage = (await page.locator(".stage").boundingBox())!,
    middle = [stage.x + stage.width / 2, stage.y + stage.height / 2] as const;
  await page.screenshot({ path: "test-results/balcony.png" });
  await page.mouse.move(...middle);
  await page.mouse.wheel(0, 700); // from further away, where the garden is seen too
  await page.waitForTimeout(900);
  await page.mouse.down();
  for (const [x, y] of [
    [60, 40],
    [stage.width / 2 - 40, stage.height / 2 - 60],
  ] as const)
    await page.mouse.move(middle[0] + x, middle[1] + y, { steps: 4 });
  await page.mouse.up();
  await expect(field(page, "Da terra")).not.toHaveValue("150");
  await page.screenshot({ path: "test-results/garden.png" });
  await button(page, "Rimetti dov'era").click();
  await expect(field(page, "Da terra")).toHaveValue("150");
  expect(errors).toEqual([]);
});

test("the editor opened from a card shows the object from near", async ({ page }) => {
  await open(page, "/#den");
  // with a sheet it can be pressed on the house
  const name = "Televisore";
  await page.evaluate(() =>
    fetch("/api/edits", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "describe",
        element: "den/tv",
        sheet: [{ group: "Casa_Own", name: "Garanzia", value: "2 anni" }],
      }),
    }),
  );
  // the second time it is all there at once, while the panel comes back and the house gets smaller
  await button(page, "Modifica").click();
  await expect(panel(page).getByRole("heading", { name: "Mobili e altri oggetti" })).toBeVisible();
  await button(page, "Fine").click();
  await page.getByRole("button", { name: "Nascondi i comandi" }).click();
  await page.locator(".stage").getByRole("button", { name }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Modifica" }).click();
  await expect(field(page, "Marca")).toBeVisible();
  await page.waitForTimeout(900);
  const near = await drawing(page);
  await button(page, /^Torna a /).click();
  await page.waitForTimeout(900);
  // chosen from the list it is seen from the same place
  await button(page, name).click();
  await page.waitForTimeout(900);
  expect((await drawing(page)) === near).toBe(true);
});

test.describe("with a finger", () => {
  test.use({ hasTouch: true });
  test("a second finger lets the object go and moves the house, without spinning it", async ({ page }) => {
    await edit(page, "/#luca-bedroom");
    const stage = (await page.locator(".stage").boundingBox())!,
      bed = { x: stage.x + stage.width * 0.63, y: stage.y + stage.height * 0.37 },
      touch = await page.context().newCDPSession(page),
      fingers = (type: "touchStart" | "touchMove" | "touchEnd", ...points: { x: number; y: number }[]) =>
        touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, id) => ({ ...p, id })) }),
      /** Direction and length of the line between two lamps. */
      line = () =>
        page.locator(".stage .marker").evaluateAll((all) => {
          const [a, b] = all.map((m) => m.getBoundingClientRect());
          return { angle: Math.atan2(b!.y - a!.y, b!.x - a!.x), length: Math.hypot(b!.y - a!.y, b!.x - a!.x) };
        }),
      before = await line();
    await button(page, "Letto").click();
    await page.waitForTimeout(900);
    await fingers("touchStart", bed);
    await fingers("touchMove", { x: bed.x - 30, y: bed.y + 20 });
    await fingers("touchStart", { x: bed.x - 30, y: bed.y + 20 }, { x: bed.x - 130, y: bed.y + 20 });
    for (const d of [5, 10, 15, 20, 25, 30])
      await fingers("touchMove", { x: bed.x - 30 + d, y: bed.y + 20 }, { x: bed.x - 130 - d, y: bed.y + 20 });
    await page.waitForTimeout(500);
    await fingers("touchEnd");
    await expect(field(page, "Dall'angolo sinistro")).toHaveValue("0");
    await button(page, /^Torna a /).click();
    const after = await line();
    expect(Math.abs(after.angle - before.angle)).toBeLessThan(0.12);
    expect(after.length / before.length).toBeGreaterThan(1.2);
  });
  test("what is being written is saved where it belongs when the house is touched", async ({ page }) => {
    await edit(page, "/#living-room");
    await panel(page)
      .getByRole("button", { name: /^Sedia/ })
      .first()
      .click();
    const heading = panel(page).getByRole("heading", { level: 1 }),
      chair = await heading.innerText();
    await field(page, "Nome").fill("Sedia della nonna");
    const saved = page.waitForRequest((r) => r.url().endsWith("/api/edits") && r.method() === "POST"),
      stage = (await page.locator(".stage").boundingBox())!;
    await page.touchscreen.tap(stage.x + stage.width / 2, stage.y + stage.height * 0.55);
    const { element, name } = (await saved).postDataJSON();
    expect(name).toBe("Sedia della nonna");
    expect(element).toMatch(/chair/);
    expect(chair).not.toBe("");
  });
});

test.describe("on a phone, a finger on a name", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("moves the house like anywhere else, and opens the room only when it does not move", async ({ page }) => {
    await open(page, "/#3");
    const name = page.locator(".stage").getByRole("button", { name: "Cucina" }),
      touch = await page.context().newCDPSession(page),
      fingers = (type: "touchStart" | "touchMove" | "touchEnd", ...points: { x: number; y: number }[]) =>
        touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, id) => ({ ...p, id })) }),
      at = async (one: string) => {
        const b = (await page.locator(".stage").getByRole("button", { name: one }).boundingBox())!;
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      },
      line = async () => {
        await page.waitForTimeout(600);
        const [a, b] = [await at("Cucina"), await at("Soggiorno")];
        return { angle: Math.atan2(b.y - a.y, b.x - a.x), length: Math.hypot(b.y - a.y, b.x - a.x) };
      },
      off = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    await expect(name).toBeVisible();
    const before = await line(),
      { x, y } = await at("Cucina");
    // one finger on the name, the other on the house: they part, so there is room for the names
    await fingers("touchStart", { x, y });
    await fingers("touchStart", { x, y }, { x, y: y + 120 });
    for (const d of [10, 20, 30, 40]) await fingers("touchMove", { x, y: y - d }, { x, y: y + 120 + d });
    await fingers("touchEnd");
    const pinched = await line();
    expect(off(pinched.angle, before.angle)).toBeLessThan(0.1);
    expect(pinched.length / before.length).toBeGreaterThan(1.2);
    const from = await at("Cucina");
    await fingers("touchStart", from);
    for (const d of [15, 30, 45, 60]) await fingers("touchMove", { x: from.x + d, y: from.y });
    await fingers("touchEnd");
    expect(off((await line()).angle, pinched.angle)).toBeGreaterThan(0.2);
    await expect(page).toHaveURL(/#3$/);
    await name.tap();
    await expect(page).toHaveURL(/#kitchen$/);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });
  test("long words and addresses stay inside", async ({ page }) => {
    await open(page, "/#garage");
    await showControls(page);
    await button(page, "Modifica").click();
    await panel(page)
      .getByRole("button", { name: /^Interruttore/ })
      .first()
      .click();
    await expect(field(page, "Nome")).toBeVisible();
    await write(
      page,
      "Note",
      "https://www.example.com/negozio/prodotti/interruttori/interruttore-triplo-bianco-lucido?colore=bianco",
    );
    await write(page, "Nome", "Interruttorelunghissimosenzaneancheunospazionelnome");
    const wide = () =>
      page.evaluate(() =>
        Math.max(...[...document.querySelectorAll("aside, .scroller")].map((e) => e.scrollWidth - e.clientWidth)),
      );
    expect(await wide()).toBeLessThanOrEqual(0);
    const cut = await panel(page)
      .getByRole("combobox", { name: "Tipo del tasto al posto 1" })
      .evaluate((e) =>
        [...e.querySelectorAll("*"), e].some(
          (x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).textOverflow === "ellipsis",
        ),
      );
    expect(cut).toBe(false);
    await page.screenshot({ path: "test-results/phone-words.png" });
  });
  test("the house and the object that is being changed fit together", async ({ page }) => {
    const errors = await open(page, "/#luca-bedroom");
    await showControls(page);
    await button(page, "Modifica").click();
    await button(page, "Letto").click();
    await expect(field(page, "Dalla parete")).toBeVisible();
    await page.screenshot({ path: "test-results/phone-editor.png" });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(wide).toBeLessThanOrEqual(360);
    expect(errors).toEqual([]);
  });
});
