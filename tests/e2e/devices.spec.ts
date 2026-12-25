import { copyFileSync, readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { Live } from "../../shared/devices.ts";
import { open, panel, prepare, ready, showControls } from "./page.ts";

test.describe.configure({ mode: "serial" });

const row = (page: Page, name: string | RegExp) => panel(page).getByRole("listitem").filter({ hasText: name });
const edit = (page: Page) => panel(page).getByRole("button", { name: "Modifica", exact: true }).click();
const done = (page: Page) => panel(page).getByRole("button", { name: "Fine", exact: true }).click();
/** Picks from a list and waits until it has closed. */
async function choose(page: Page, select: Locator, name: string) {
  await select.click();
  await page.getByRole("option", { name }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
}
/** Looks for a device and links it to an object of the room that is open for changes. */
async function link(page: Page, object: string, search: string, device: string) {
  await panel(page)
    .getByRole("button", { name: `Collega: ${object}`, exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill(search);
  await dialog.getByRole("button", { name: device }).first().click();
  await expect(dialog).toBeHidden();
  await expect(row(page, object).getByText(device).first()).toBeVisible();
}
async function importFile(page: Page, path: string) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Importa" }).click(),
  ]);
  await chooser.setFiles(path);
}

test("the app starts empty, refuses what is not a house and imports one", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Qui non c'è ancora una casa" })).toBeVisible();
  await importFile(page, "package.json");
  await expect(page.getByRole("alert")).toContainText("Questo file non contiene una casa");
  await importFile(page, "model/model.house");
  await expect(page.getByRole("alert")).toContainText("Modello importato", { timeout: 30_000 });
  await ready(page);
});

test("the weather comes from Home Assistant, and from the other one when the house is out of reach", async ({
  page,
}) => {
  const errors = await open(page, "/#3"),
    clock = page.locator("#clock");
  await expect(clock).toContainText("Pioggia, 7 °C");
  await clock.click();
  await expect(panel(page).getByText("arriva da Home Assistant")).toBeVisible();
  await page.screenshot({ path: "test-results/weather.png" });
  expect(errors).toEqual([]);
  await page.keyboard.press("Escape");
  await page.route("**/api/events", (r) => r.abort());
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // the page listens again
  await expect(page.getByText(/^Non riesco a parlare con il server/)).toBeVisible();
  await expect(clock).toContainText("Pioggia, 7 °C"); // for a moment nothing changes
  await page.reload();
  await expect(clock).toContainText("Sereno, 21 °C");
});

test("links a lamp, then turns it on and dims it from here and from the house", async ({ page }) => {
  const errors = await open(page, "/#kitchen");
  await expect(panel(page).getByText("Simulata: non è collegata").first()).toBeVisible();
  await edit(page);
  const area = panel(page).getByRole("combobox", { name: "Area di Home Assistant" });
  await expect(area).toContainText("Cucina");
  await area.click();
  await expect(page.getByRole("option", { name: "Nessuna corrispondenza" })).toBeVisible();
  await page.screenshot({ path: "test-results/select.png" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option", { name: "Soggiorno" })).toBeHidden();
  await expect(page).toHaveURL(/#kitchen$/); // only the list was closed
  await page.route("**/api/areas", (r) =>
    r.fulfill({ status: 500, json: { success: false, error: { key: "error.notFound" } } }),
  );
  await choose(page, area, "Soggiorno");
  await expect(page.getByRole("alert")).toContainText("Non trovato.");
  await expect(area).toContainText("Cucina"); // refused: it shows what is saved
  await page.unroute("**/api/areas");
  for (const name of ["Nessuna corrispondenza", "Cucina"]) {
    await choose(page, area, name);
    await expect(area).toContainText(name);
  }
  errors.length = 0; // the refused answer is in the console
  const lamp = await panel(page).getByRole("listitem").first().getByRole("button").first().innerText();
  await panel(page)
    .getByRole("button", { name: `Collega: ${lamp}`, exact: true })
    .click();
  await expect(page.getByRole("dialog").getByRole("listitem").first()).toContainText("Lampad");
  await page.screenshot({ path: "test-results/link.png" });
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#kitchen$/); // only the dialog was closed
  await link(page, lamp, "lampadario", "Lampadario cucina");
  await link(page, "Presa del frigorifero", "presa frigo", "Presa frigorifero");
  await panel(page).getByRole("button", { name: "Cambia: Presa del frigorifero" }).click();
  await page.getByRole("dialog").getByRole("searchbox").fill("potenza");
  await page.getByRole("dialog").getByRole("button", { name: "Potenza frigorifero" }).click();
  await link(page, "Cassonetto della portafinestra", "tapparella", "Tapparella cucina");
  await page.screenshot({ path: "test-results/edit.png" });
  await done(page);

  const light = panel(page).getByRole("button", { name: lamp, exact: true });
  await light.click();
  await expect(light).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, lamp).getByText("100%")).toBeVisible();
  const slider = row(page, lamp).getByRole("slider").first();
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(row(page, lamp).getByText("1%", { exact: true })).toBeVisible();
  await page.waitForTimeout(2_500); // the draft is over: this is what the house says
  await expect(row(page, lamp).getByText("1%", { exact: true })).toBeVisible();
  await expect(row(page, "Presa del frigorifero").getByText("84,2 W")).toBeVisible();
  await row(page, "Cassonetto")
    .getByRole("button", { name: /^Chiudi/ })
    .click();
  await expect(row(page, "Cassonetto").getByText("Chiusa")).toBeVisible();
  await page.screenshot({ path: "test-results/devices.png" });
  await page.reload();
  await ready(page);
  await expect(light).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("dragging sends one command, and only when the finger leaves", async ({ page }) => {
  await open(page, "/#kitchen");
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/command")) sent.push(r.postData()!);
  });
  const slider = panel(page).getByRole("slider").first(),
    box = (await panel(page).locator("m3e-slider").first().boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 20 + i * 15, box.y + box.height / 2);
  await expect(slider).not.toHaveAttribute("aria-valuenow", "1");
  expect(sent).toEqual([]);
  await page.mouse.up();
  await expect.poll(() => sent.length).toBe(1);
  expect(JSON.parse(sent[0]!)).toMatchObject({ kind: "brightness", confirmed: false });
});

test("the garage door asks before it opens", async ({ page }) => {
  await open(page, "/#garage");
  await edit(page);
  await link(page, "Basculante 1", "portone", "Portone garage");
  await done(page);
  const door = row(page, "Basculante 1");
  await door.getByRole("button", { name: /^Apri/ }).click();
  const question = page.getByRole("dialog", { name: "Aprire «Basculante 1»?" });
  await page.screenshot({ path: "test-results/confirm.png" });
  await question.getByRole("button", { name: "Annulla" }).click();
  await expect(door.getByRole("button", { name: /^Apri/ })).toBeFocused();
  await expect(door.getByText("Chiuso")).toBeVisible();
  await door.getByRole("button", { name: /^Apri/ }).click();
  await question.getByRole("button", { name: "Apri" }).click();
  await expect(door.getByText("Aperto")).toBeVisible();
  await edit(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused(); // the pencil is gone
});

test("a computer on a smart plug asks before it is cut off, not before it starts", async ({ page }) => {
  await open(page, "/#study");
  await edit(page);
  await link(page, "Raspberry Pi", "raspberry", "Presa Raspberry");
  await done(page);
  const plug = panel(page).getByRole("button", { name: "Raspberry Pi", exact: true }),
    question = page.getByRole("dialog", { name: "Spegnere «Raspberry Pi»?" });
  await plug.click();
  await expect(question).toContainText("da qui non potrai più riaccenderlo");
  await page.screenshot({ path: "test-results/cut-off.png" });
  await question.getByRole("button", { name: "Annulla" }).click();
  await expect(plug).toHaveAttribute("aria-pressed", "true");
  await plug.click();
  await question.getByRole("button", { name: "Spegni" }).click();
  await expect(plug).toHaveAttribute("aria-pressed", "false");
  await plug.click(); // no question
  await expect(plug).toHaveAttribute("aria-pressed", "true");
  // unlinked by somebody else while the question is open: it goes away, the page stays
  await plug.click();
  await expect(question).toBeVisible();
  await page.evaluate(async () => {
    const { data } = await (await fetch("/api/links")).json(),
      { id, element, module, entity } = data.links.find((l: { element: string }) => l.element === "study/raspberry-pi");
    await fetch(`/api/links/${id}`, { method: "DELETE" });
    await new Promise((done) => setTimeout(done, 500));
    await fetch("/api/links", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ element, module, entity }),
    });
  });
  await expect(question).toBeHidden();
  await expect(plug).toBeVisible();
});

test("an oven on a smart plug asks before it starts, an electric blanket never", async ({ page }) => {
  await open(page, "/#kitchen");
  await edit(page);
  await link(page, "Forno", "forno", "Presa forno");
  await done(page);
  const oven = panel(page).getByRole("button", { name: "Forno", exact: true });
  await oven.click();
  await page.getByRole("dialog", { name: "Accendere «Forno»?" }).getByRole("button", { name: "Accendi" }).click();
  await expect(oven).toHaveAttribute("aria-pressed", "true");
  await oven.click(); // no question
  await expect(oven).toHaveAttribute("aria-pressed", "false");

  await page.goto("/#luca-bedroom");
  await ready(page);
  await edit(page);
  await link(page, "Termocoperta", "termocoperta", "Termocoperta");
  await done(page);
  const blanket = panel(page).getByRole("button", { name: "Termocoperta", exact: true });
  for (const on of ["true", "false"]) {
    await blanket.click();
    await expect(blanket).toHaveAttribute("aria-pressed", on);
  }
  await page.screenshot({ path: "test-results/blanket.png" });
});

test("the intercom asks before it opens, and any device can be told when to ask", async ({ page }) => {
  await open(page, "/#0");
  await edit(page);
  await link(page, "Citofono 1", "apriporta", "Apriporta");
  await expect(row(page, "Citofono 1").getByText("Chiede conferma")).toBeVisible();
  await done(page);
  const intercom = panel(page).getByRole("button", { name: "Citofono 1", exact: true }),
    question = page.getByRole("dialog", { name: "Azionare «Citofono 1»?" });
  await intercom.click();
  await question.getByRole("button", { name: "Annulla" }).click();
  await expect(intercom).toHaveAttribute("aria-pressed", "false");

  const setting = (device: string) =>
    panel(page).getByRole("combobox", { name: `Chiedi conferma: ${device}`, exact: true });
  await edit(page);
  await panel(page).getByRole("button", { name: "Citofono 1", exact: true }).click();
  await expect(setting("Apriporta")).toContainText("Sempre");
  await panel(page).screenshot({ path: "test-results/when-to-ask.png" });
  await choose(page, setting("Apriporta"), "Prima di spegnere");
  await expect(setting("Apriporta")).toContainText("Prima di spegnere");
  await done(page);
  await intercom.click(); // no question
  await expect(intercom).toHaveAttribute("aria-pressed", "true");
  await intercom.click();
  await question.getByRole("button", { name: "Aziona" }).click();
  await expect(intercom).toHaveAttribute("aria-pressed", "false");

  // one that never asked
  await page.goto("/#luca-bedroom");
  await ready(page);
  await edit(page);
  await panel(page).getByRole("button", { name: "Termocoperta", exact: true }).click();
  await choose(page, setting("Termocoperta"), "Prima di accendere");
  await expect(setting("Termocoperta")).toContainText("Prima di accendere");
  await done(page);
  const blanket = panel(page).getByRole("button", { name: "Termocoperta", exact: true });
  await blanket.click();
  await page
    .getByRole("dialog", { name: "Accendere «Termocoperta»?" })
    .getByRole("button", { name: "Annulla" })
    .click();
  await expect(blanket).toHaveAttribute("aria-pressed", "false");
  await edit(page);
  await panel(page).getByRole("button", { name: "Termocoperta", exact: true }).click();
  await choose(page, setting("Termocoperta"), "Mai");
  await expect(setting("Termocoperta")).toContainText("Mai");
});

test("the consumption of an oven comes from another device, in real time and in a chart", async ({ page }) => {
  const errors = await open(page, "/#kitchen"),
    dialog = page.getByRole("dialog");
  await edit(page);
  for (const [search, sensor] of [
    ["consumo", "Consumo forno"],
    ["energia", "Energia forno"],
    ["luminosita", "Luminosità cucina"],
  ] as const) {
    await panel(page).getByRole("button", { name: "Aggiungi un sensore: Forno" }).click();
    await expect(dialog.getByText("Adatti a questo oggetto")).toBeVisible();
    await expect(dialog.getByRole("button", { name: /switch\./ })).toHaveCount(0); // only sensors
    if (sensor === "Consumo forno") await page.screenshot({ path: "test-results/add-sensor.png" });
    await dialog.getByRole("searchbox").fill(search);
    await dialog.getByRole("button", { name: sensor }).click();
    await expect(dialog).toBeHidden();
    await expect(row(page, "Forno").getByText(sensor)).toBeVisible();
  }
  await page.screenshot({ path: "test-results/edit-sensors.png" });
  await done(page);

  const oven = row(page, "Forno"),
    power = oven.getByRole("button", { name: /Consumo forno/ });
  await expect(power).toContainText("1840 W");
  await page.screenshot({ path: "test-results/readings.png" });
  await power.click();
  await expect(dialog.getByRole("heading")).toHaveText("Consumo forno");
  await expect(dialog.getByText(/^Da 2 W a 2\d{3} W$/)).toBeVisible();
  await page.screenshot({ path: "test-results/chart-day.png" });
  const points = dialog.getByRole("slider", { name: "Grafico: Consumo forno" }),
    box = (await dialog.locator("svg.tabular-nums").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.6, box.y + 60);
  await expect(dialog.getByText(/^Da 2 W/)).toBeHidden();
  await expect(points).toHaveAttribute("aria-valuetext", /^\d\d:\d\d: [\d.,]+ W$/);
  await page.mouse.move(5, 5);
  await expect(dialog.getByText(/^Da 2 W/)).toBeVisible();
  await dialog.getByRole("radio", { name: "24 ore" }).focus();
  await page.keyboard.press("Tab");
  await expect(points).toBeFocused();
  const last = await points.getAttribute("aria-valuetext");
  await page.keyboard.press("ArrowLeft");
  await expect(points).not.toHaveAttribute("aria-valuetext", last!);
  await dialog.getByRole("radio", { name: "7 giorni" }).click();
  await expect(dialog.getByText("Media")).toBeHidden();
  await dialog.getByText("Vedi i numeri").click();
  await expect(dialog.getByRole("columnheader", { name: "Media" })).toBeVisible();
  await page.screenshot({ path: "test-results/chart-week.png" });
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await expect(power).toBeFocused();

  await oven.getByRole("button", { name: /Energia forno/ }).click();
  await dialog.getByRole("radio", { name: "30 giorni" }).click();
  await expect(dialog.getByText(/^In tutto \d+ kWh$/)).toBeVisible();
  await expect(dialog.locator("svg.tabular-nums path.fill-primary")).toHaveCount(29);
  await page.screenshot({ path: "test-results/chart-month.png" });
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await oven.getByRole("button", { name: /Luminosità cucina/ }).click();
  await expect(dialog.getByText(/^Home Assistant non ha dati/)).toBeVisible();
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  expect(errors).toEqual([]);
});

test("a power strip: each of its devices has its own row", async ({ page }) => {
  const errors = await open(page, "/#luca-bedroom"),
    socket = "Presa sotto la scrivania, lato finestra",
    dialog = page.getByRole("dialog");
  await edit(page);
  await link(page, socket, "presa scrivania", "Presa scrivania");
  for (const [search, device] of [
    ["caricatore", "Caricatore"],
    ["lampada della", "Lampada della ciabatta"],
  ] as const) {
    await panel(page)
      .getByRole("button", { name: `Aggiungi un dispositivo: ${socket}` })
      .click();
    await expect(dialog.getByText(/^Per una tripla o una ciabatta/)).toBeVisible();
    await dialog.getByRole("searchbox").fill(search);
    await dialog.getByRole("button", { name: device }).click();
    await expect(row(page, socket).getByText(device)).toBeVisible();
  }
  await row(page, socket).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/edit-strip.png" });
  await done(page);
  const first = panel(page).getByRole("button", { name: "Presa scrivania", exact: true }),
    charger = panel(page).getByRole("button", { name: "Caricatore", exact: true });
  await expect(row(page, "Caricatore")).toContainText(`Spento, ${socket}`);
  await charger.click();
  await expect(charger).toHaveAttribute("aria-pressed", "true");
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await page.waitForTimeout(2_500); // this is what the house says
  await expect(charger).toHaveAttribute("aria-pressed", "true");
  // the plate has other sockets: its card knows where it is, and leads to its page
  await page.locator(".stage").getByRole("button", { name: socket, exact: true }).click();
  await expect(dialog).toContainText("Camera di Luca");
  await dialog.getByRole("button", { name: "Modifica" }).click();
  await expect(panel(page).getByRole("heading", { level: 1 })).toHaveText(socket);
  await done(page);
  await charger.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/strip.png" });

  await page.keyboard.press("/");
  await dialog.getByRole("searchbox").fill("caricatore");
  await expect(dialog.getByRole("button", { name: /Caricatore/ })).toHaveCount(1);
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await edit(page);
  await panel(page).getByRole("button", { name: "Scollega: Presa scrivania" }).click();
  await done(page);
  await expect(charger).toBeVisible(); // the others stay
  await expect(first).toBeHidden();
  expect(errors).toEqual([]);
});

test("what has only a sensor opens its card when it is pressed on the house", async ({ page }) => {
  const errors = await open(page, "/#study");
  await edit(page);
  await panel(page).getByRole("button", { name: "Router", exact: true }).click();
  await panel(page).getByRole("button", { name: "Aggiungi un sensore: Router" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill("potenza");
  await dialog.getByRole("button", { name: "Potenza frigorifero" }).click();
  await expect(panel(page).getByRole("button", { name: "Scollega: Potenza frigorifero" })).toBeVisible();
  await done(page);
  await page.locator(".stage").getByRole("button", { name: "Router", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Router" })).toBeVisible();
  await expect(dialog).toContainText("84,2 W");
  expect(errors).toEqual([]);
});

test("a television and a speaker: volume, pause and source, only while they are on", async ({ page }) => {
  const errors = await open(page, "/#living-room");
  await edit(page);
  await link(page, "Televisore", "televisore", "Televisore soggiorno");
  await done(page);
  const tv = row(page, "Televisore"),
    volume = tv.getByRole("slider", { name: "Volume: Televisore" });
  await expect(volume).toBeHidden();
  await tv.getByRole("button", { name: "Televisore", exact: true }).click();
  await volume.focus();
  await page.keyboard.press("ArrowRight");
  await expect(volume).toHaveAttribute("aria-valuenow", "31");
  await tv.getByRole("button", { name: "Togli l'audio: Televisore" }).click();
  await expect(tv.getByRole("button", { name: "Rimetti l'audio: Televisore" })).toBeVisible();
  await choose(page, tv.getByRole("combobox", { name: "Sorgente: Televisore" }), "Netflix");
  await tv.getByRole("button", { name: "Riproduci: Televisore" }).click();
  await expect(tv.getByRole("button", { name: "Pausa: Televisore" })).toBeVisible();
  await page.waitForTimeout(2_500);
  await expect(volume).toHaveAttribute("aria-valuenow", "31");
  await expect(tv.getByRole("combobox")).toContainText("Netflix");
  await tv.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/television.png" });
  expect(errors).toEqual([]);
});

test("the camera shows its picture, the thermostat its degrees", async ({ page }) => {
  const errors = await open(page, "/#0");
  await edit(page);
  await link(page, "Telecamera a cupola", "telecamera", "Telecamera balcone");
  await done(page);
  const picture = panel(page).getByRole("img", { name: "Telecamera a cupola" });
  await expect(picture).toBeVisible();
  expect(await picture.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(640);
  await expect(panel(page).getByText(/^(Immagine delle|L'immagine non cambia)/)).toBeVisible();
  await picture.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/camera.png" });

  await page.goto("/#living-room");
  await ready(page);
  await edit(page);
  await link(page, "Termostato", "", "Termostato soggiorno");
  await done(page);
  const thermostat = row(page, "Termostato");
  await thermostat.getByRole("button", { name: /^Più caldo/ }).click();
  await thermostat.getByRole("button", { name: /^Più caldo/ }).click();
  await expect(thermostat.getByText("22 °C")).toBeVisible();
  await choose(page, thermostat.getByRole("combobox", { name: "Modo: Termostato" }), "Spento");
  await expect(thermostat.getByText(/20,4 °C/)).toBeVisible();
  await page.screenshot({ path: "test-results/thermostat.png" });
  expect(errors).toEqual([]);
});

test("pressing the picture of the camera starts its video, large; without a video the pictures go on", async ({
  page,
}) => {
  const errors = await open(page, "/#0"),
    watch = panel(page).getByRole("button", { name: "Guarda in grande: Telecamera a cupola" }),
    dialog = page.getByRole("dialog", { name: "Telecamera a cupola" }),
    video = dialog.locator("video");
  await watch.click();
  await expect(dialog.getByRole("status")).toHaveText("Dal vivo");
  expect(await video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.muted, v.controls])).toEqual([320, true, true]);
  expect((await video.boundingBox())!.width).toBeGreaterThan(900);
  await page.screenshot({ path: "test-results/video.png" });
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await expect(dialog).toBeHidden();
  await expect(watch).toBeFocused();
  expect(errors).toEqual([]);

  // the browser may refuse to start it by itself
  await page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = () => {
      HTMLMediaElement.prototype.play = play;
      return Promise.reject(new DOMException("", "NotAllowedError"));
    };
  });
  await watch.click();
  await expect(dialog.getByRole("status")).toHaveText("Premi play per vedere il video.");
  expect(await video.evaluate((v: HTMLVideoElement) => v.controls)).toBe(true);
  await video.evaluate((v: HTMLVideoElement) => v.play());
  await expect(dialog.getByRole("status")).toHaveText("Dal vivo");
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  // the camera stops while its list is still there: an old picture is not "live"
  await page.route("**/api/video/**/playlist.m3u8*", (r) =>
    r.fulfill({
      contentType: "application/vnd.apple.mpegurl",
      body: '#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:2\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:2.0,\n./segment/0.m4s\n#EXTINF:2.0,\n./segment/1.m4s\n',
    }),
  );
  await watch.click();
  await expect(dialog.getByRole("status")).toHaveText("Dal vivo");
  await expect(dialog.getByRole("status").last()).toHaveText("Avvio il video…", { timeout: 10_000 });
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await page.unroute("**/api/video/**/playlist.m3u8*");

  await page.route("**/api/video/**", (r) => r.fulfill({ status: 404, json: {} }));
  await watch.click();
  await expect(dialog.getByRole("status").last()).toContainText("Il video non parte", { timeout: 15_000 });
  await expect(dialog.getByRole("img", { name: "Telecamera a cupola" })).toBeVisible();
});

test("a camera without pictures offers its video, and is not asked over and over", async ({ page }) => {
  let asked = 0;
  await page.route("**/api/camera?**", (r) => {
    asked++;
    return r.fulfill({ status: 409, json: { success: false, error: { key: "error.homeNoPicture" } } });
  });
  await page.clock.install();
  await prepare(page);
  await page.goto("/#0");
  await ready(page);
  await expect(panel(page).getByText("Questa telecamera non dà foto: premi per vedere il video.")).toBeVisible();
  for (let i = 0; i < 10; i++) {
    await page.clock.runFor(5_000);
    await page.waitForTimeout(50); // the answer
  }
  expect(asked).toBe(3);
  await panel(page).getByRole("button", { name: "Guarda in grande: Telecamera a cupola" }).click();
  await expect(page.getByRole("dialog", { name: "Telecamera a cupola" }).getByRole("status")).toHaveText("Dal vivo");
});

test("nobody photographs through a camera that is not on the screen", async ({ page }) => {
  let asked = 0;
  await page.route("**/api/camera?**", (r) => {
    asked++;
    return r.fallback();
  });
  await open(page, "/#0");
  await expect(panel(page).getByRole("img", { name: "Telecamera a cupola" })).toBeVisible();
  await page.getByRole("button", { name: "Nascondi i comandi" }).click();
  const before = asked;
  await page.waitForTimeout(6_000);
  expect(asked).toBe(before);
  await page.getByRole("button", { name: "Mostra i comandi" }).click();
  await expect.poll(() => asked).toBeGreaterThan(before);
});

test("the quick accesses cannot be changed before the saved ones have arrived", async ({ page }) => {
  let arrive = () => {};
  const held = new Promise<void>((done) => {
    arrive = done;
  });
  await page.route("**/api/events", async (r) => {
    await held;
    await r.fallback();
  });
  await open(page, "/#3");
  const change = panel(page).getByRole("button", { name: "Modifica gli accessi rapidi" });
  await expect(change).toBeDisabled();
  arrive();
  await expect(change).toBeEnabled();
});

test("the degrees of the rooms are beside the clock and lead to who measures them", async ({ page }) => {
  await open(page, "/#3");
  await page.getByRole("button", { name: "Soggiorno 20,4 °C" }).click();
  await expect(page).toHaveURL(/#living-room$/);
  await expect(row(page, "Termostato")).toBeInViewport();
});

test("quick accesses: chosen here, with a name, an icon and a shape; a scene starts, a risky one asks", async ({
  page,
}) => {
  const errors = await open(page, "/#3"),
    dialog = page.getByRole("dialog"),
    add = async (text: string, name: string) => {
      await dialog.getByRole("searchbox").fill(text);
      await dialog.getByRole("button", { name }).first().click();
    };
  await panel(page).getByRole("button", { name: "Modifica gli accessi rapidi" }).click();
  await add("film", "Serata film");
  await dialog.getByRole("textbox", { name: "Nome" }).fill("Cinema");
  await dialog.getByRole("radio", { name: "Casa" }).click();
  await dialog.getByRole("button", { name: "divano", exact: true }).click();
  await dialog.getByRole("button", { name: "cuore", exact: true }).last().click();
  for (const [text, name] of [
    ["esco", "Esco in auto"],
    ["studio", "Studio"],
    ["cupola", "Telecamera a cupola"],
    ["lampada cucina", "Lampada sopra il tavolo"],
  ] as const) {
    await dialog.getByRole("button", { name: "Aggiungi" }).click();
    await add(text, name);
  }
  await dialog.getByRole("button", { name: "Sposta su: Lampada sopra il tavolo" }).click();
  await dialog.getByRole("button", { name: "Togli: Studio" }).click();
  await page.screenshot({ path: "test-results/quick-access.png" });
  await dialog.getByRole("button", { name: "Salva" }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await ready(page);
  const quick = page.getByRole("region", { name: "Accessi rapidi" }),
    names = ["Cinema", "Esco in auto", "Lampada sopra il tavolo", "Telecamera a cupola"];
  await expect(quick.getByRole("listitem")).toHaveText(names);
  await expect(quick.locator("m3e-shape").first()).toHaveAttribute("name", "heart");

  await quick.getByRole("button", { name: "Cinema" }).click();
  await expect(page.getByRole("alert")).toHaveText("Scena avviata: Serata film");
  await quick.getByRole("button", { name: "Esco in auto" }).click();
  await page.getByRole("dialog", { name: "Avviare «Esco in auto»?" }).getByRole("button", { name: "Avvia" }).click();
  await expect(page.getByRole("alert")).toHaveText("Scena avviata: Esco in auto");
  const lamp = quick.getByRole("button", { name: "Lampada sopra il tavolo" }),
    before = await lamp.getAttribute("aria-pressed");
  await lamp.click();
  await expect(lamp).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");
  await lamp.click();
  await quick.getByRole("button", { name: "Telecamera a cupola" }).click();
  await expect(page.getByRole("dialog", { name: "Telecamera a cupola" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("quick presses: the last value always arrives, whatever is answered meanwhile", async ({ page }) => {
  await open(page, "/#living-room");
  const thermostat = row(page, "Termostato"),
    chosen = thermostat.locator("output"),
    warmer = thermostat.getByRole("button", { name: /^Più caldo/ });
  await expect(chosen).toHaveText("22 °C");
  await warmer.click();
  await page.waitForTimeout(600); // the first leaves; two seconds after its answer the page stops trusting it
  for (let i = 2; i <= 13; i++) {
    await warmer.click();
    await expect(chosen).toHaveText(`${String(22 + i / 2).replace(".", ",")} °C`);
    await page.waitForTimeout(220);
  }
  await page.waitForTimeout(3_000);
  await expect(chosen).toHaveText("28,5 °C");
});

test("off right after a colour: both leave, in this order", async ({ page }) => {
  await open(page, "/#luca-bedroom");
  await edit(page);
  await link(page, "Striscia LED a soffitto", "striscia", "Striscia LED");
  await done(page);
  const lamp = row(page, "Striscia LED a soffitto"),
    button = lamp.getByRole("button").first();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await lamp.getByRole("button", { name: /^Colore/ }).click();
  await page.waitForTimeout(500);
  const sent: string[] = [];
  await page.route("**/api/command", async (r) => {
    const { kind } = r.request().postDataJSON();
    sent.push(kind);
    if (kind === "color") await new Promise((then) => setTimeout(then, 500));
    await r.continue();
    if (kind === "color") sent.push("answered"); // side by side, a slow lamp would turn on again after "off"
  });
  await lamp.locator('input[type="color"]').evaluate((e: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(e, "#ff0000");
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.closest("li")!.querySelector("button")!.click();
  });
  await expect.poll(() => sent).toEqual(["color", "answered", "power"]);
  await page.waitForTimeout(600);
  expect(sent).toHaveLength(3);
  await expect(button).toHaveAttribute("aria-pressed", "false");
});

test("a slider left halfway goes back to what the house says", async ({ page, request }) => {
  await open(page, "/#kitchen");
  const lamp = panel(page).getByRole("listitem").first(),
    button = lamp.getByRole("button").first(),
    tone = lamp.locator(".kelvin"),
    /** From somewhere else: a wall switch, another phone. */
    turn = (value: boolean) =>
      request.post("/api/command", {
        headers: { "sec-fetch-site": "same-origin" },
        data: { targets: [{ element: "kitchen/light-01", module: null }], kind: "power", value },
      }),
    sent: string[] = [],
    /** Moves without letting go. */
    grab = async (on: Locator, ...steps: number[]) => {
      const box = (await on.boundingBox())!,
        [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (const dx of steps) await page.mouse.move(x + dx, y, { steps: 5 });
    };
  await turn(true);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await lamp.getByRole("button", { name: /^Colore/ }).click();
  await tone.focus();
  for (let i = 0; i < 40; i++) await page.keyboard.press(i % 2 ? "ArrowLeft" : "ArrowRight");
  await grab(tone, 1);
  await page.mouse.up(); // from here on the value is the one under the pointer
  await page.waitForTimeout(3_000);
  page.on("request", (r) => {
    if (r.url().endsWith("/api/command")) sent.push(r.postData()!);
  });

  await grab(tone, 60, 1);
  await page.mouse.up(); // back where it was: for the browser nothing changed
  await turn(false);
  await expect(button).toHaveAttribute("aria-pressed", "false");

  await turn(true);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await grab(lamp.locator("m3e-slider"), 60);
  await page.keyboard.press("Escape"); // leaves the room, and the slider with it
  await expect(page).toHaveURL(/#3$/);
  await page.mouse.up();
  await turn(false);
  await expect(
    panel(page)
      .getByText(/luc[ei] (spent[ae]|di \d+ accese)/i)
      .first(),
  ).toBeVisible();
  await page.goto("/#kitchen");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(sent).toEqual([]);
});

test("an arrow key held on the tone sends one command", async ({ page }) => {
  await open(page, "/#kitchen");
  const lamp = panel(page).getByRole("listitem").first();
  await lamp.getByRole("button", { name: /^Colore/ }).click(); // turns it on too
  await page.waitForTimeout(500);
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/command")) sent.push(r.postData()!);
  });
  await lamp.locator(".kelvin").focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(700);
  expect(sent).toHaveLength(1);
});

test("a simulated lamp too: nothing comes back by itself later", async ({ page }) => {
  await open(page, "/#luca-bedroom");
  const lamp = row(page, "Luce principale"),
    all = panel(page).getByRole("switch").first(),
    lit = () => panel(page).locator('li button[aria-pressed="true"]').count();
  await lamp.getByRole("button", { name: /^Colore/ }).click();
  const tone = lamp.locator(".kelvin"),
    drag = async (on: Locator, ...steps: number[]) => {
      const box = (await on.boundingBox())!,
        [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (const dx of steps) await page.mouse.move(x + dx, y, { steps: 5 });
    };
  await drag(tone, 1);
  await page.mouse.up();
  await drag(tone, 60, 1);
  await page.mouse.up();
  await all.click();
  if ((await lit()) < 3) await all.click();
  const before = await lit();
  expect(before).toBeGreaterThan(2);
  const slider = lamp.locator("m3e-slider");
  await drag(slider, 40);
  await slider.dispatchEvent("pointercancel");
  await page.mouse.up();
  expect(await lit()).toBe(before);
});

test("on a phone a vertical swipe on a slider scrolls the list and changes nothing", async ({ browser }) => {
  const context = await browser.newContext({
      viewport: { width: 390, height: 520 }, // short, so that the list has to scroll
      hasTouch: true,
      isMobile: true,
      baseURL: test.info().project.use.baseURL!,
    }),
    page = await context.newPage();
  await open(page, "/#kitchen");
  await showControls(page);
  const linked = panel(page).getByRole("listitem").first(),
    shutter = row(page, "Cassonetto");
  if ((await linked.getByRole("button").first().getAttribute("aria-pressed")) !== "true")
    await linked.getByRole("button").first().tap();
  await linked.getByRole("button", { name: /^Colore/ }).tap();
  await expect(linked.getByText(/%$/)).toBeVisible();
  await page.waitForTimeout(2_500);
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/command")) sent.push(r.postData()!);
  });
  const touch = await context.newCDPSession(page),
    list = panel(page);
  const show = (e: Element) => e.scrollIntoView({ block: "nearest" }); // Playwright's own would stop under the floating bar
  const drag = async (on: Locator, dx: number, dy: number) => {
    await on.evaluate(show);
    const box = (await on.boundingBox())!,
      [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) {
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + (dx * i) / 10, y: y + (dy * i) / 10 }],
      });
      await page.waitForTimeout(16);
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(700);
  };
  const swipe = async (name: string, slider: Locator, value: Locator) => {
    const read = async () => [
        await value.textContent(),
        await linked
          .locator(".kelvin")
          .inputValue({ timeout: 500 })
          .catch(() => null),
      ],
      before = await read();
    await list.evaluate((e) => e.scrollTo(0, 0));
    await slider.evaluate(show);
    const [top, room] = await list.evaluate((e) => [e.scrollTop, e.scrollHeight - e.clientHeight] as const);
    await drag(slider, 4, top > room / 2 ? 120 : -120);
    expect(await list.evaluate((e) => e.scrollTop), `${name}: the list moves`).not.toBe(top);
    expect(sent, `${name}: nothing is sent`).toEqual([]);
    expect(await read(), name).toEqual(before);
  };
  await swipe("linked", linked.locator("m3e-slider"), linked.getByText(/%$/));
  // a horizontal drag sends the value under the finger; from there the thumb is far from where the swipe starts
  const tone = linked.locator(".kelvin");
  await drag(tone, 80, 2);
  await expect.poll(() => sent.length, "tone: one command").toBe(1);
  expect(JSON.parse(sent[0]!).value).toBe(Number(await tone.inputValue()));
  expect(await tone.evaluate((e: HTMLInputElement) => (+e.value - +e.min) / (+e.max - +e.min))).toBeGreaterThan(0.6);
  await page.waitForTimeout(2_500);
  sent.length = 0;
  await swipe("tone", tone, linked.getByText(/%$/));
  await swipe("shutter", shutter.locator("m3e-slider"), shutter.getByRole("paragraph"));
  await drag(linked.locator("m3e-slider"), -60, 3);
  await expect.poll(() => sent.length, "a horizontal one still works").toBe(1);
  await page.goto("/#living-room");
  const simulated = row(page, "Lampadario");
  await simulated.getByRole("button").first().tap();
  sent.length = 0;
  await swipe("simulated", simulated.locator("m3e-slider"), simulated.getByText(/%$/));
  await context.close();
});

test("a reading that changes does not draw the house again", async ({ page, request }) => {
  const headers = { "sec-fetch-site": "same-origin" },
    { edition, revision } = (await (await request.get("/api/house", { headers })).json()).data;
  let watts = 0;
  await page.route("**/api/events", (r) => {
    const text = { key: "device.raw", values: { text: `${++watts} W` } } as const,
      power = { id: 1, name: "Potenza", kind: "power", text, measures: [], chart: false },
      devices = { "kitchen/socket-06#0": { control: null, readings: [power] } },
      live: Live = { edition, revision, connection: "online", devices, shortcuts: [], weather: null };
    return r.fulfill({
      contentType: "text/event-stream",
      body: `retry: 300\nevent: snapshot\ndata: ${JSON.stringify(live)}\n\n`,
    });
  });
  await page.addInitScript(() => {
    const draw = WebGL2RenderingContext.prototype.drawElements;
    Object.assign(window, { draws: 0 });
    WebGL2RenderingContext.prototype.drawElements = function (...a) {
      (window as unknown as { draws: number }).draws++;
      return draw.apply(this, a);
    };
  });
  await open(page, "/#kitchen");
  await page.waitForTimeout(12_000); // the other levels are prepared in the meantime
  const draws = () => page.evaluate(() => (window as unknown as { draws: number }).draws),
    [heard, drawn] = [watts, await draws()];
  await page.waitForTimeout(3_000);
  expect(watts).toBeGreaterThan(heard + 3);
  expect(await draws()).toBe(drawn);
});

test("everything that is looked for is shown on the house, also when it is far", async ({ page }) => {
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await open(page, `/?${width}#3`); // another address, so that it opens again
    for (const name of [
      "Luce sotto l'architrave, lato est",
      "Faretto sopra la porta sud del magazzino",
      "Applique del sottotetto", // at the very top, near the button that recentres
      "Basculante 1",
    ]) {
      await page.keyboard.press("/");
      const dialog = page.getByRole("dialog", { name: "Cerca nella casa" });
      await dialog.getByRole("searchbox").fill(name);
      await dialog.getByRole("button", { name }).first().click();
      if (width === 390) await page.getByRole("navigation", { name: "Viste" }).getByText("Casa").click();
      const marker = page.locator(".stage").getByRole("button", { name, exact: true });
      await expect(marker).toBeVisible();
      await expect
        .poll(() =>
          marker.evaluate((e) => {
            const b = e.getBoundingClientRect();
            return e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
          }),
        )
        .toBe(true);
    }
  }
});

test("the line drops and comes back, the list of links does not arrive at first", async ({ page }) => {
  // what the tunnel says while the app starts again: here the browser does not try again by itself
  await page.route("**/api/events", (r) => r.fulfill({ status: 502, body: "" }));
  await open(page, "/#kitchen");
  const notice = panel(page).getByText(/^Non riesco a parlare con il server/);
  await expect(notice).toBeVisible();
  await page.unroute("**/api/events");
  await expect(notice).toBeHidden({ timeout: 15_000 });
  await page.route("**/api/links", (r) => r.abort());
  await edit(page);
  await expect(panel(page).getByRole("alert")).toContainText("Non riesco a raggiungere il server");
  await page.unroute("**/api/links");
  await panel(page).getByRole("button", { name: "Riprova" }).click();
  await expect(panel(page).getByRole("button", { name: "Cambia: Presa del frigorifero" })).toBeVisible();
});

test("everything goes out in one file and comes back", async ({ page, request }, info) => {
  await open(page, "/#3");
  await edit(page);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("button", { name: "Esporta" })
      .or(page.getByRole("link", { name: "Esporta" }))
      .click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^house-\d{4}-\d\d-\d\d\.house$/);
  const file = info.outputPath("copy.house");
  copyFileSync(await download.path(), file);

  await panel(page)
    .getByRole("button", { name: /^Cucina/ })
    .click();
  await panel(page).getByRole("button", { name: "Scollega: Presa frigorifero" }).click();
  await expect(panel(page).getByRole("button", { name: "Scollega: Presa frigorifero" })).toBeHidden();
  await page.keyboard.press("Escape");
  await page.route("**/api/import", async (r) => {
    await new Promise((done) => setTimeout(done, 1_000));
    await r.continue();
  });
  await importFile(page, file);
  await expect(page.getByRole("dialog", { name: "Importo la casa…" })).toBeVisible(); // nothing else can be touched
  await page.keyboard.press("Escape");
  const question = page.getByRole("dialog", { name: "Sostituire tutta la casa?" });
  await question.getByRole("button", { name: "Sostituisci" }).click();
  await expect(page.getByRole("alert")).toContainText("Casa importata", { timeout: 30_000 });
  await page.goto("/#kitchen");
  await ready(page);
  await expect(row(page, "Presa del frigorifero").getByText("84,2 W")).toBeVisible();

  // a page that was in a pocket meanwhile opens again by itself
  const hide = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await hide(true);
  const r = await request.post("/api/import?replace=true", {
    headers: { "sec-fetch-site": "same-origin", "content-type": "application/octet-stream" },
    data: readFileSync(file),
  });
  expect(r.ok()).toBe(true);
  await Promise.all([page.waitForEvent("load"), hide(false)]);
  await ready(page);
});

test("on a phone everything fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/#kitchen", "2026-12-24T20:00:00Z");
  await showControls(page);
  await page.screenshot({ path: "test-results/phone-devices.png" });
  await edit(page);
  await page.screenshot({ path: "test-results/phone-edit.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("nothing is cut on small screens, and the button to save is in sight", async ({ page }) => {
  await open(page, "/#kitchen");
  const overflow = (e: Element) => e.scrollWidth - e.clientWidth,
    dialog = page.getByRole("dialog");
  await expect(row(page, "Cassonetto").getByRole("button", { name: /^Chiudi/ })).toBeVisible();
  for (const [width, height] of [
    [844, 390],
    [740, 360],
    [360, 740],
  ] as const) {
    await page.setViewportSize({ width, height });
    if (width === 360) await showControls(page);
    expect(await panel(page).evaluate(overflow), `panel, ${width}`).toBe(0);
    await page.screenshot({ path: `test-results/small-${width}.png` });
    await panel(page).getByRole("button", { name: "Torna a Appartamento" }).click();
    await panel(page).getByRole("button", { name: "Modifica gli accessi rapidi" }).click();
    await expect(dialog.getByRole("button", { name: /^Togli/ }).first()).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Salva" })).toBeInViewport({ ratio: 1 });
    expect(await dialog.evaluate(overflow), `dialog, ${width}`).toBe(0);
    expect(await dialog.getByRole("list").evaluate(overflow), `list, ${width}`).toBe(0);
    await page.screenshot({ path: `test-results/small-${width}-edit.png` });
    await dialog.getByRole("button", { name: "Annulla" }).click();
    await page.goto("/#kitchen");
  }
});
