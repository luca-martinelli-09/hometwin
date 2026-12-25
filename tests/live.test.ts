import { describe, expect, test } from "vitest";
import type { House, Light, Linkable } from "../shared/api.ts";
import type { Device, DeviceState } from "../shared/devices.ts";
import { importText } from "../web/HouseFile.tsx";
import { devicesAt, iconOf, partsOf, question, withStrips } from "../web/lib/devices.ts";
import { glow, lampOf } from "../web/lib/lamps.ts";
import { applyDrafts, withDraft, withoutDraft } from "../web/lib/live.ts";

const LIGHT: Light = {
  id: "a",
  space: "room",
  name: "Lampada",
  lumen: 800,
  kelvin: 3000,
  color: null,
  tunable: true,
};
const OFF = { on: [], settings: {} };
const device = (state: Partial<DeviceState>): Device => ({
  control: {
    available: true,
    on: true,
    text: { key: "lamp.on" },
    controls: [],
    confirm: [],
    camera: false,
    measures: [],
    ...state,
  },
  readings: [],
});
const DIMMER = device({
  controls: [
    { kind: "power", value: true },
    { kind: "brightness", value: 40 },
    { kind: "kelvin", value: 2700, min: 2200, max: 5000 },
    { kind: "color", value: null },
  ],
});

describe("a lamp", () => {
  test("not linked: it lives in the drawing, and says so only when Home Assistant is there", () => {
    const state = { on: ["a"], settings: { a: { level: 0.5, kelvin: 4000 } } };
    expect(lampOf(LIGHT, "Lampada", state, "off", undefined)).toMatchObject({
      real: false,
      available: true,
      on: true,
      text: null,
      level: 50,
      kelvin: { value: 4000, min: 2200, max: 6500 },
      color: null,
    });
    expect(lampOf(LIGHT, "Lampada", OFF, "online", undefined).text).toEqual({ key: "lights.simulated" });
  });
  test("linked: only what the device can do, whatever the drawing says", () => {
    const relay = device({ on: false, controls: [{ kind: "power", value: false }] });
    expect(lampOf(LIGHT, "Lampada", { ...OFF, on: ["a"] }, "online", relay)).toMatchObject({
      real: true,
      on: false,
      level: null,
      kelvin: null,
      color: null,
    });
    const full = lampOf(LIGHT, "Lampada", OFF, "online", DIMMER);
    expect(full).toMatchObject({ level: 40, kelvin: { value: 2700, min: 2200, max: 5000 }, color: { value: null } });
    expect(glow(full)).toEqual({ kelvin: 2700 });
  });
  test("before the house has spoken it cannot be touched, and does not pretend", () => {
    expect(lampOf(LIGHT, "Lampada", { ...OFF, on: ["a"] }, null, undefined)).toMatchObject({
      real: true,
      available: false,
      on: false,
    });
  });
  test("linked but away: off, and it cannot be touched", () => {
    const gone = device({ available: false, on: null, text: { key: "device.unreachable" } });
    expect(lampOf(LIGHT, "Lampada", { ...OFF, on: ["a"] }, "online", gone)).toMatchObject({
      available: false,
      on: false,
      text: { key: "device.unreachable" },
    });
  });
  test("a colour, or the lamp's own light", () => {
    const strip = { ...LIGHT, kelvin: null, color: "#ff8a3c" };
    expect(glow(lampOf(strip, "Led", OFF, "off", undefined))).toEqual({ color: "#ff8a3c" });
    const relay = device({ controls: [{ kind: "power", value: true }] });
    expect(glow(lampOf(strip, "Led", OFF, "online", relay))).toEqual({ color: "#ff8a3c" });
    expect(glow(lampOf(LIGHT, "Lampada", OFF, "online", relay))).toEqual({ kelvin: 3000 });
  });
});

describe("values just chosen", () => {
  const shown = (drafts: Parameters<typeof applyDrafts>[1]) => applyDrafts({ a: DIMMER }, drafts).a!.control!;
  test("cover the old ones until they are forgotten", () => {
    const drafts = withDraft({}, "a", { kind: "brightness", value: 80 });
    expect(shown(drafts).controls[1]).toEqual({ kind: "brightness", value: 80 });
    expect(shown(withoutDraft(drafts, "a"))).toBe(DIMMER.control);
  });
  test("turning off, then moving the slider turns on again", () => {
    let drafts = withDraft({}, "a", { kind: "power", value: false });
    expect(shown(drafts).on).toBe(false);
    drafts = withDraft(drafts, "a", { kind: "brightness", value: 10 });
    expect(shown(drafts).on).toBe(true);
  });
  test("a colour takes the place of the white", () => {
    const { controls } = shown(withDraft({}, "a", { kind: "color", value: "#ff0000" }));
    expect(controls.slice(2)).toEqual([
      { kind: "kelvin", value: null, min: 2200, max: 5000 },
      { kind: "color", value: "#ff0000" },
    ]);
  });
  test("the last one chosen wins between a colour and a white", () => {
    const red = withDraft({}, "a", { kind: "color", value: "#ff0000" }),
      white = withDraft(red, "a", { kind: "kelvin", value: 3000 });
    expect(shown(white).controls.slice(2)).toMatchObject([{ value: 3000 }, { value: null }]);
    expect(shown(withDraft(white, "a", { kind: "color", value: "#00ff00" })).controls.slice(2)).toMatchObject([
      { value: null },
      { value: "#00ff00" },
    ]);
  });
  test("the words change together with the button", () => {
    const text = (value: boolean) => shown(withDraft({}, "a", { kind: "power", value })).text;
    expect([text(!DIMMER.control!.on), text(DIMMER.control!.on!)]).toEqual([
      { key: DIMMER.control!.on ? "device.off" : "device.on" },
      DIMMER.control!.text,
    ]);
  });
  test("nothing for what is away or is not there", () => {
    const away = { a: device({ available: false }) };
    expect(applyDrafts(away, withDraft({}, "a", { kind: "power", value: true }))).toBe(away);
    expect(applyDrafts({}, withDraft({}, "x", { kind: "power", value: true }))).toEqual({});
  });
});

describe("parts to link", () => {
  const outlet = (id: string, sockets: number[], change: Partial<Linkable> = {}): Linkable => ({
    id,
    space: "room",
    name: "Presa",
    ifcClass: "IfcOutlet",
    ifcType: "POWEROUTLET",
    sockets,
    ...change,
  });
  const all = [
    outlet("one", [0]),
    outlet("two", [0, 2]),
    outlet("mixed", [1], { ifcClass: "IfcSwitchingDevice", name: "Presa con interruttore" }),
    outlet("gate", [], { space: null, name: "Cancello", ifcClass: "IfcDoor" }),
  ];
  const parts = (d: Linkable) => partsOf(d, all).map((p) => [p.target, p.name]);
  test("one for an object, one for each socket, never the keys", () => {
    expect(parts(all[0]!)).toEqual([[{ element: "one", module: null }, "Presa 1"]]);
    expect(parts(all[1]!)).toEqual([
      [{ element: "two", module: 0 }, "Presa 2, 1ª presa"],
      [{ element: "two", module: 2 }, "Presa 2, 2ª presa"],
    ]);
    expect(parts(all[2]!)).toEqual([[{ element: "mixed", module: 1 }, "Presa con interruttore"]]);
  });
  test("a power strip: each of its devices is on its own, with the name it has in Home Assistant", () => {
    const parts = all.flatMap((d) => partsOf(d, all)),
      strip = {
        "two#0": { own: { name: "Bollitore", kind: "switch.outlet" } },
        "two#0@light.a": { own: { name: "Lampada", kind: "light" } },
        "two#0@media_player.b": { own: { name: "Radio", kind: "media_player.speaker" } },
        "two#2": {},
      };
    expect(withStrips(parts, strip).slice(0, 5)).toMatchObject([
      { name: "Presa 1" },
      { target: { element: "two", module: 0 }, name: "Bollitore", icon: "plug", socket: "Presa 2, 1ª presa" },
      { target: { element: "two", module: 0, plugged: "light.a" }, name: "Lampada", icon: "lamp" },
      { target: { element: "two", module: 0, plugged: "media_player.b" }, name: "Radio", icon: "speaker" },
      { target: { element: "two", module: 2 }, name: "Presa 2, 2ª presa" },
    ]);
    // the first one was taken away: the others stay, and the socket has its own name again
    const { "two#0": _, ...rest } = strip;
    expect(withStrips(parts, rest).map((p) => p.name)).toEqual([
      "Presa 1",
      "Presa 2, 1ª presa",
      "Lampada",
      "Radio",
      "Presa 2, 2ª presa",
      "Presa con interruttore",
      "Cancello",
    ]);
    expect(withStrips(parts, {})).toEqual(parts);
  });
  test("each kind of object has its icon, also what cannot be linked", () => {
    const icon = (ifcClass: string, ifcType = "NOTDEFINED") => iconOf({ ifcClass, ifcType });
    expect([
      icon("IfcElectricAppliance", "ELECTRICCOOKER"),
      icon("IfcCommunicationsAppliance", "REPEATER"),
      icon("IfcAudioVisualAppliance", "SPEAKER"),
      icon("IfcAudioVisualAppliance", "DISPLAY"),
      icon("IfcDoor", "GATE"),
      icon("IfcDoor", "DOOR"),
      icon("IfcElectricAppliance", "SOMETHING_NEW"),
      icon("IfcSwitchingDevice", "TOGGLESWITCH"),
      icon("IfcFurniture", "BED"),
      icon("IfcSomethingNew"),
    ]).toEqual(["oven", "wifi", "speaker", "screen", "gate", "door", "device", "switch", "bed", "device"]);
    // the socket of a mixed plate is still a socket
    expect(partsOf(all[2]!, all)[0]!.icon).toBe("plug");
  });
  test("the question says what will happen", () => {
    expect(question("Forno", { kind: "mode", value: "heat" }).title).toBe("Accendere «Forno»?");
    expect(question("Clima", { kind: "mode", value: "off" }, null, true).title).toBe("Spegnere «Clima»?");
    expect(question("Clima", { kind: "mode", value: "cool" }, null, true).title).toBe("Azionare «Clima»?");
    const power = (value: boolean, ifcClass: string, ifcType = "") =>
      question("Forno", { kind: "power", value }, { ifcClass, ifcType });
    expect(power(false, "IfcElectricAppliance")).toEqual({ title: "Spegnere «Forno»?", yes: "Spegni" });
    expect(power(true, "IfcCommunicationsAppliance", "NOTDEFINED").yes).toBe("Aziona"); // the intercom
    expect(question("Tenda", { kind: "close" }).title).toBe("Chiudere «Tenda»?");
    expect(question("Porta", { kind: "lock" }).title).toBe("Chiudere a chiave «Porta»?");
    expect(power(true, "IfcElectricAppliance")).toEqual({ title: "Accendere «Forno»?", yes: "Accendi" });
    expect(power(false, "IfcCommunicationsAppliance")).toMatchObject({ title: "Spegnere «Forno»?", yes: "Spegni" });
    expect(power(true, "IfcDoor")).toEqual({ title: "Azionare «Forno»?", yes: "Aziona" });
  });
  test("the outdoors is seen with the whole house", () => {
    const at = (level: number, space: string | null) =>
      devicesAt({ devices: all } as House, { level, space }).map((d) => d.id);
    expect(at(3, "room")).toEqual(["one", "two", "mixed"]);
    expect(at(3, null)).toEqual([]);
    expect(at(0, null)).toEqual(["gate"]);
  });
});

test("what an import says", () => {
  const none = { whole: false, added: 0, removed: [], restored: 0, shifted: [], settled: 0 };
  expect(importText({ ...none, whole: true })).toMatch(/^Casa importata/);
  expect(importText(none)).toBe("Modello importato: gli oggetti sono gli stessi di prima.");
  expect(importText({ ...none, shifted: ["Presa nuova"] })).toMatch(/Controlla dove sono: Presa nuova\./);
  expect(importText({ ...none, added: 1, restored: 2, removed: ["Forno", "Lampada"] })).toBe(
    "Modello importato: 1 oggetto nuovo, 2 tornati, 2 tolti (Forno, Lampada).",
  );
  expect(importText({ ...none, settled: 3 })).toBe("Modello importato: luce ricalcolata per 3 oggetti cambiati qui.");
});
