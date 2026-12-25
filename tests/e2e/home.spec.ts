import { expect, test } from "@playwright/test";
import { found, open, panel, prepare, ready, search, showControls } from "./page.ts";

test("from a level into a room, a lamp on and dimmed, still there after a reload", async ({ page }) => {
  const errors = await open(page, "/#3");
  await expect(page.getByText("10:30")).toBeVisible();
  await expect(page.getByText("Sereno, 21 °C")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.screenshot({ path: "test-results/apartment-day.png" });

  await panel(page)
    .getByRole("button", { name: /^Cucina/ })
    .click();
  await expect(page).toHaveURL(/#kitchen$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  const lamp = panel(page).getByRole("listitem").first().getByRole("button").first();
  await lamp.click();
  await expect(lamp).toHaveAttribute("aria-pressed", "true");
  const slider = panel(page).getByRole("slider").first();
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(panel(page).getByText("1%", { exact: true })).toBeVisible();
  await page.reload();
  await ready(page); // the keyboard is listened to a moment after the first picture
  await expect(panel(page).getByText("1%", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#3$/);
  expect(errors).toEqual([]);
});

test("every level opens, at night with all the lights on", async ({ page }) => {
  const errors = await open(page, "/#3", "2026-12-24T20:00:00Z", {
    weather_code: 73,
    cloud_cover: 100,
    snowfall: 0.2,
    snow_depth: 0.1,
    temperature_2m: -1,
  });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  for (const [name, file] of [
    ["Appartamento", "3"],
    ["Magazzino e ingresso", "2"],
    ["Seminterrato e cantina", "1"],
    ["Tutta la casa", "0"],
  ] as const) {
    await page.getByRole("navigation", { name: "Piani" }).getByRole("button", { name }).click();
    const all = panel(page).getByRole("switch");
    await expect(panel(page).getByRole("heading", { level: 1 })).toHaveText(name === "Tutta la casa" ? "Casa" : name);
    if (!(await all.isChecked())) await all.click();
    await expect(page.locator(".marker").first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `test-results/night-${file}.png` });
  }
  expect(errors).toEqual([]);
});

test("phone, without weather and with damaged memory", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("casa-lights", '{"on":["gone"],"settings":{"x":'));
  await page.route("https://api.open-meteo.com/**", (r) => r.abort());
  await page.goto("/#kitchen");
  await expect(page.getByText("Meteo non disponibile")).toBeVisible();
  await expect(page.getByText("Apro la casa…")).toBeHidden({ timeout: 40_000 });
  await showControls(page);
  await expect(panel(page).getByText(/^Luc[ei] spent[ae]$/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: "test-results/phone.png" });
});

test("when a level cannot be downloaded it says so", async ({ page }) => {
  await page.route("**/model/**", (r) => r.abort());
  await page.goto("/");
  await expect(page.getByText("Non riesco a scaricare questo piano.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Riprova" })).toBeVisible();
});

test("while another level downloads, the one on screen stays whole and the page says it is waiting", async ({
  page,
}) => {
  await open(page, "/#3");
  let release = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/level-1.bin", async (r) => {
    await held;
    await r.continue();
  });
  await page.setViewportSize({ width: 800, height: 900 }); // narrow: the other levels are not downloaded in advance
  await page.reload();
  await expect(page.getByText("Apro la casa…")).toBeHidden({ timeout: 40_000 });
  const stage = page.locator(".stage > canvas").first(),
    before = await stage.screenshot();
  await page.getByRole("navigation", { name: "Piani" }).getByRole("button", { name: "Seminterrato e cantina" }).click();
  await expect(page.getByText("Apro la casa…")).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event("resize")));
  await stage.screenshot({ path: "test-results/waiting.png" });
  expect(before.length).toBeGreaterThan(20_000);
  release();
  await expect(page.getByText("Apro la casa…")).toBeHidden({ timeout: 40_000 });
  await expect(page.getByRole("button", { name: "Garage" }).first()).toBeVisible();
});

test("another time, season and weather: only the drawing changes, and one touch goes back", async ({ page }) => {
  const errors = await open(page, "/#3"),
    clock = page.locator("#clock"),
    choose = (name: string) => panel(page).getByRole("radio", { name, exact: true }).click();
  await clock.click();
  await expect(panel(page).getByRole("heading", { name: "Ora e meteo" })).toBeFocused();
  await expect(panel(page).getByText("arriva da Open-Meteo")).toBeVisible();
  await choose("Notte");
  await expect(clock).toContainText("23:00");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await choose("Inverno");
  await choose("Neve");
  await expect(clock).toContainText("15 gennaio, neve");
  await choose("Alba");
  await expect(clock).toContainText(/0[78]:/); // the sun rises late in January
  await panel(page).getByRole("slider", { name: "Ora" }).focus();
  await page.keyboard.press("Home");
  await expect(clock).toContainText("00:00");
  await page.screenshot({ path: "test-results/another-time.png" });
  await page.keyboard.press("Escape");
  await expect(panel(page).getByRole("heading", { name: "Appartamento" })).toBeVisible();
  await expect(clock).toBeFocused();
  await expect(clock).toContainText("00:00"); // closing the panel changes nothing
  await page.getByRole("button", { name: "Simulato" }).click();
  await expect(clock).toContainText("10:30");
  await expect(clock).toContainText("Sereno, 21 °C");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(errors).toEqual([]);
});

test("theme and language are remembered by the browser", async ({ page }) => {
  await open(page, "/#3");
  const html = page.locator("html"),
    settings = () =>
      panel(page)
        .getByRole("button", { name: /^(Impostazioni|Settings)$/ })
        .click(),
    choose = (name: string) => page.getByRole("dialog").getByRole("radio", { name, exact: true }).click();
  await settings();
  await choose("Scuro");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await choose("English");
  await ready(page);
  await expect(html).toHaveAttribute("lang", "en");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(page.getByText("Clear, 21 °C")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await settings();
  await page.screenshot({ path: "test-results/settings.png" });
  await choose("As the browser");
  await expect(html).toHaveAttribute("lang", "it");
  await settings();
  await choose("Come fuori");
  await expect(html).toHaveAttribute("data-theme", "light");
});

test("the arrow that closes the search is in the middle of its round end", async ({ page }) => {
  await open(page, "/#3");
  await page.keyboard.press("/");
  const box = (await search(page).boundingBox())!,
    arrow = (await panel(page).getByRole("button", { name: "Chiudi la ricerca" }).boundingBox())!,
    left = arrow.x - box.x;
  expect(left).toBeGreaterThan(0);
  expect(arrow.y - box.y).toBeCloseTo(left, 0);
  expect(box.y + box.height - arrow.y - arrow.height).toBeCloseTo(left, 0);
});

test("the keyboard goes in and out of the search without losing its place", async ({ page, browser }) => {
  await open(page, "/#3");
  const box = search(page),
    heading = panel(page).getByRole("heading", { level: 1 }),
    list = found(page);
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("/");
    await expect(box).toBeFocused();
    await expect(box).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(heading).toBeFocused();
  }
  await page.keyboard.press("/");
  await list.evaluate((e) => e.scrollTo(0, 2_000));
  await page.keyboard.type("lu");
  expect(await list.evaluate((e) => e.scrollTop)).toBe(0); // the best ones are at the top
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(box).not.toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(box).toBeFocused();
  await panel(page).getByRole("button", { name: "Chiudi la ricerca" }).press("Enter");
  await expect(heading).toBeFocused();
  await page.getByRole("button", { name: "Nascondi i comandi" }).click();
  await expect(panel(page)).toBeHidden();
  await page.keyboard.press("/");
  await expect(box).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Mostra i comandi" })).toBeFocused();

  const tablet = await browser.newPage({
    viewport: { width: 820, height: 1180 },
    locale: "it-IT",
    baseURL: test.info().project.use.baseURL!,
  });
  await open(tablet, "/#3");
  const size = () => tablet.locator(".stage").evaluate((e) => [e.clientWidth, e.clientHeight]),
    before = await size();
  await tablet.keyboard.press("/");
  await expect(found(tablet)).toBeVisible();
  expect(await size()).toEqual(before);
  await expect(tablet.locator("#clock")).toBeHidden();
  await tablet.keyboard.press("Escape");

  // without the panel the house does get another size for a moment, but nobody moves it
  await tablet.getByRole("button", { name: "Nascondi i comandi" }).click();
  await expect(panel(tablet)).toBeHidden();
  await tablet.waitForTimeout(800);
  await tablet.mouse.move(700, 1100);
  await tablet.mouse.down();
  await tablet.mouse.move(600, 1100, { steps: 6 });
  await tablet.mouse.up();
  await tablet.waitForTimeout(1_000);
  const marker = async () => (await tablet.locator(".stage").getByRole("button", { name: "Soggiorno" }).boundingBox())!,
    turned = await marker();
  await tablet.keyboard.press("/");
  await expect(found(tablet)).toBeVisible();
  await tablet.keyboard.press("Escape");
  await expect(found(tablet)).toBeHidden();
  await tablet.waitForTimeout(500);
  expect((await marker()).x).toBeCloseTo(turned.x, 0);
  expect((await marker()).y).toBeCloseTo(turned.y, 0);
  await tablet.close();
});

test("the fire is lit by hand, burns, and is still there the next time", async ({ page }) => {
  const errors = await open(page, "/#basement-hallway", "2026-12-24T21:00:00Z"),
    stove = panel(page).getByRole("button", { name: "Stufa a legna" }),
    says = (text: string) => expect(panel(page).getByText(text)).toBeVisible(),
    moves = async () => {
      const [a, b] = [await page.locator(".stage").screenshot(), await page.locator(".stage").screenshot()];
      return !a.equals(b);
    };
  await says("Fuoco spento");
  await stove.click();
  await says("Fuoco acceso, solo nel disegno");
  await expect.poll(moves).toBe(true);
  await page.screenshot({ path: "test-results/stove.png" });
  await page.reload();
  await ready(page);
  await says("Fuoco acceso");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(moves).toBe(false);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // on a phone the panel covers it: nobody sees it, and the battery would
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#clock")).toBeHidden();
  await page.waitForTimeout(600);
  const drawings = () =>
    page.evaluate(async () => {
      const gl = WebGL2RenderingContext.prototype,
        real = gl.drawElements;
      let n = 0;
      gl.drawElements = function (...all) {
        n++;
        return real.apply(this, all);
      };
      await new Promise((done) => setTimeout(done, 1_000));
      gl.drawElements = real;
      return n;
    });
  expect(await drawings()).toBe(0);
  await page.getByRole("navigation", { name: "Viste" }).getByText("Casa").click();
  await expect.poll(drawings).toBeGreaterThan(10);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "Mostra i comandi" }).click();
  await stove.click();
  await says("Fuoco spento");
  expect(errors).toEqual([]);
});

test("the search finds rooms, lamps and, in the editor, every object", async ({ page }) => {
  await open(page, "/#0");
  const box = search(page);
  await page.keyboard.press("/");
  await expect(box).toBeFocused();
  await box.fill("cucina");
  await page.screenshot({ path: "test-results/search.png" });
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#kitchen$/);
  await expect(found(page)).toBeHidden();
  await expect(box).toHaveValue("");
  await box.click();
  await box.fill("frigorifero");
  await expect(found(page).getByText("Niente con queste parole.")).toBeVisible(); // nothing is linked in this house
  await page.keyboard.press("Escape"); // empties the box
  await expect(box).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(found(page)).toBeHidden();
  await expect(page).toHaveURL(/#kitchen$/); // only the search was closed
  await panel(page).getByRole("button", { name: "Modifica", exact: true }).click();
  await page.keyboard.press("Control+k");
  await box.fill("termostato");
  await found(page).getByRole("button", { name: "Termostato" }).first().click();
  await expect(page).toHaveURL(/#living-room$/);
  await expect(panel(page).getByRole("listitem").filter({ hasText: "Termostato" }).first()).toBeInViewport();
});

for (const [name, width, height, beside] of [
  ["phone-lying", 844, 390, true],
  ["tablet", 820, 1180, false],
  ["tablet-lying", 1024, 768, true],
] as const)
  test(`${name}: everything fits, the panel is ${beside ? "beside" : "below"}`, async ({ browser }) => {
    const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: true,
        isMobile: true,
        baseURL: test.info().project.use.baseURL!,
      }),
      page = await context.newPage(),
      errors = await open(page, "/#3"),
      stage = (await page.locator(".stage").boundingBox())!,
      side = (await panel(page).boundingBox())!;
    if (beside) expect(side.x).toBeGreaterThanOrEqual(stage.x + stage.width);
    else expect(side.y).toBeGreaterThanOrEqual(stage.y + stage.height);
    await page.screenshot({ path: `test-results/${name}.png` });
    await page.locator("#clock").tap();
    await expect(panel(page).getByRole("heading", { name: "Ora e meteo" })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await panel(page).getByRole("button", { name: "Impostazioni" }).tap();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Chiudi" })).toBeInViewport();
    expect(errors).toEqual([]);
    await context.close();
  });

test("on a phone the house and the controls take the screen in turn", async ({ browser }) => {
  const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      baseURL: test.info().project.use.baseURL!,
    }),
    page = await context.newPage(),
    errors = await open(page, "/#3"),
    stage = page.locator(".stage"),
    tab = (name: string) => page.getByRole("navigation", { name: "Viste" }).getByText(name).tap();
  expect((await stage.boundingBox())!.height).toBe(844);
  await expect(panel(page)).toBeHidden();
  await stage.getByRole("button", { name: "Cucina" }).tap();
  await expect(page).toHaveURL(/#kitchen$/);
  await tab("Comandi");
  await expect(panel(page).getByRole("heading", { name: "Cucina" })).toBeVisible();
  expect((await panel(page).boundingBox())!.height).toBe(844);
  await expect(stage.getByRole("button", { name: "Torna a Appartamento" })).toBeHidden(); // nothing behind can be touched
  await page.screenshot({ path: "test-results/phone-controls.png" });
  await tab("Casa");
  await stage.getByRole("button", { name: "Torna a Appartamento" }).tap();
  await expect(page).toHaveURL(/#3$/);
  await page.screenshot({ path: "test-results/phone.png" });
  await page.locator("#clock").tap(); // the sliders and what they change, together
  await expect(panel(page).getByRole("slider", { name: "Ora" })).toBeInViewport();
  expect((await stage.boundingBox())!.height).toBeGreaterThan(300);
  await expect(page.getByRole("navigation", { name: "Viste" })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(errors).toEqual([]);
  await context.close();
});

test("the panel can be put away, and comes back when it is needed", async ({ page }) => {
  const errors = await open(page, "/#3"),
    stage = page.locator(".stage");
  await page.getByRole("button", { name: "Nascondi i comandi" }).click();
  await expect(panel(page)).toBeHidden();
  expect((await stage.boundingBox())!.width).toBeGreaterThan(1200);
  await page.reload();
  await ready(page);
  await expect(panel(page)).toBeHidden();
  await page.locator("#clock").click();
  await expect(panel(page).getByRole("heading", { name: "Ora e meteo" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await page.keyboard.press("/");
  await search(page).fill("lampada sopra il tavolo");
  await page.keyboard.press("Enter");
  await expect(
    panel(page).getByRole("listitem").filter({ hasText: "Lampada sopra il tavolo" }).first(),
  ).toBeInViewport();
  await expect(page.getByRole("button", { name: "Nascondi i comandi" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("what opens and closes moves, but not for who asked for less motion", async ({ page }) => {
  await page.addInitScript(() => {
    const start = document.startViewTransition.bind(document);
    Object.assign(window, { moves: 0 });
    document.startViewTransition = (change) => {
      const last = start(change);
      Object.assign(window, { moves: (window as unknown as { moves: number }).moves + 1, last });
      return last;
    };
  });
  const errors = await open(page, "/#3"),
    moves = () => page.evaluate(() => (window as unknown as { moves: number }).moves),
    press = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await press("Nascondi i comandi");
  await expect(panel(page)).toBeHidden();
  expect(await moves()).toBe(1);
  // the second arrives while the first is still moving
  await page.evaluate(async () => {
    const button = (name: string) => document.querySelector<HTMLElement>(`[aria-label="${name}"]`);
    button("Mostra i comandi")!.click();
    while (!button("Nascondi i comandi")) await new Promise(requestAnimationFrame);
    button("Nascondi i comandi")!.click();
  });
  await expect(panel(page)).toBeHidden();
  expect(await moves()).toBe(3);

  // once it has gone out of sight it does not come back for a moment, while the house is still growing
  await press("Mostra i comandi");
  await expect(panel(page)).toBeVisible();
  await page.waitForTimeout(500);
  const seen = await page.evaluate(async () => {
    document.querySelector<HTMLElement>('[aria-label="Nascondi i comandi"]')!.click();
    const { ready, finished } = (window as unknown as { last: ViewTransition }).last,
      opacities: number[] = [];
    let isMoving = true;
    void finished.then(() => {
      isMoving = false;
    });
    await ready;
    while (isMoving) {
      opacities.push(Number(getComputedStyle(document.documentElement, "::view-transition-old(panel)").opacity));
      await new Promise(requestAnimationFrame);
    }
    return opacities;
  });
  expect(seen[0]).toBeGreaterThan(0.8);
  expect(seen.at(-1)).toBeLessThan(0.2);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await press("Mostra i comandi");
  await expect(panel(page)).toBeVisible();
  expect(await moves()).toBe(5);
  // a dialog is forgotten once it has gone, and gives the focus back
  for (const reducedMotion of ["reduce", "no-preference"] as const) {
    await page.emulateMedia({ reducedMotion });
    await press("Impostazioni");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Impostazioni", exact: true })).toBeFocused();
  }
  // opened again as soon as possible, it stays
  await press("Impostazioni");
  await page.keyboard.press("Escape");
  await press("Impostazioni");
  await page.waitForTimeout(500);
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the clock and the levels do not cover each other on low screens", async ({ page }) => {
  await open(page, "/#kitchen");
  await page.locator("#clock").click();
  await panel(page).getByRole("radio", { name: "Notte" }).click();
  for (const [width, height] of [
    [360, 640],
    [740, 360],
    [780, 320],
  ] as const) {
    await page.setViewportSize({ width, height });
    const levels = (await page.getByRole("navigation", { name: "Piani" }).boundingBox())!,
      live = (await page.getByRole("button", { name: "Simulato" }).boundingBox())!;
    expect(live.y + live.height, `${width}x${height}`).toBeLessThanOrEqual(levels.y);
  }
});

test("on a dark device the page is dark also before its program has arrived", async ({ page }) => {
  await prepare(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.route("**/assets/*.js", () => {});
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(19, 19, 20)");
});

test("in a leap year the days go up to the last one", async ({ page }) => {
  await open(page, "/#3", "2028-06-20T08:30:00Z");
  await page.locator("#clock").click();
  const day = panel(page).getByRole("slider", { name: "Giorno" });
  await day.focus();
  await page.keyboard.press("End");
  await expect(panel(page).getByText("31 dicembre")).toBeVisible();
});

test("the browser can install the app", async ({ page }) => {
  await open(page, "/");
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  expect(installabilityErrors.filter((e) => e.errorId !== "in-incognito")).toEqual([]);
  const { data } = await cdp.send("Page.getAppManifest"),
    { icons } = JSON.parse(data!) as { icons: { src: string; type: string }[] };
  for (const { src, type } of [...icons, { src: "/apple-touch-icon.png", type: "image/png" }]) {
    const r = await page.request.get(src);
    expect([r.status(), r.headers()["content-type"]]).toEqual([200, type]);
  }
});
