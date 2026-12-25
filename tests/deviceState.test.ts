import { describe, expect, test } from "vitest";
import { describeEntity as describeInKeys, hasHistory, serviceFor } from "../server/ha/deviceState.ts";
import { askBefore } from "../server/ha/links.ts";
import type { Action, Asking, Control } from "../shared/devices.ts";
import { inItalian } from "./inItalian.ts";

const describeEntity = (...given: Parameters<typeof describeInKeys>) => inItalian(describeInKeys(...given));
const entity = (id: string, state: string, attributes: Record<string, unknown> = {}) => ({
  entity_id: id,
  state,
  attributes,
});
const kinds = (controls: Control[]) => controls.map((c) => c.kind);

describe("lights show what they can do", () => {
  test("a relay lamp: only on and off", () => {
    const d = describeEntity(entity("light.hall", "on", { supported_color_modes: ["onoff"], color_mode: "onoff" }));
    expect(d).toMatchObject({ available: true, on: true, text: "Accesa", confirm: [], camera: false });
    expect(d.controls).toEqual([{ kind: "power", value: true }]);
  });
  test("a dimmable one: 1-100, never zero while lit, unknown while off", () => {
    const lamp = (state: string, brightness: number | null) =>
      describeEntity(entity("light.a", state, { supported_color_modes: ["brightness"], brightness })).controls[1];
    expect(lamp("on", 128)).toEqual({ kind: "brightness", value: 50 });
    expect(lamp("on", 1)).toEqual({ kind: "brightness", value: 1 });
    expect(lamp("off", null)).toEqual({ kind: "brightness", value: null });
  });
  test("tunable white, within its own limits", () => {
    const d = describeEntity(
      entity("light.a", "on", {
        supported_color_modes: ["color_temp"],
        color_mode: "color_temp",
        brightness: 255,
        color_temp_kelvin: 2700,
        min_color_temp_kelvin: 2202,
        max_color_temp_kelvin: 6535,
        rgb_color: [255, 170, 90],
      }),
    );
    expect(d.controls.slice(1)).toEqual([
      { kind: "brightness", value: 100 },
      { kind: "kelvin", value: 2700, min: 2202, max: 6535 },
    ]);
  });
  test.each(["hs", "xy", "rgb", "rgbw", "rgbww"])("colour with %s", (mode) => {
    const d = describeEntity(
      entity("light.led", "on", { supported_color_modes: [mode], color_mode: mode, rgb_color: [255, 0, 10] }),
    );
    expect(d.controls[2]).toEqual({ kind: "color", value: "#ff000a" });
  });
  test("a coloured lamp showing white has no colour now", () => {
    const d = describeEntity(
      entity("light.led", "on", {
        supported_color_modes: ["color_temp", "hs"],
        color_mode: "color_temp",
        color_temp_kelvin: 4000,
        rgb_color: [255, 210, 180],
      }),
    );
    expect(d.controls.slice(2)).toEqual([
      { kind: "kelvin", value: 4000, min: 2000, max: 6535 },
      { kind: "color", value: null },
    ]);
  });
});

describe("other devices", () => {
  test("a relay, a fan without the off command, a television", () => {
    expect(describeEntity(entity("switch.plug", "off"))).toMatchObject({ on: false, text: "Spento" });
    expect(kinds(describeEntity(entity("fan.a", "on", { supported_features: 32 })).controls)).toEqual([]);
    expect(kinds(describeEntity(entity("fan.a", "on", { supported_features: 48 })).controls)).toEqual(["power"]);
    const tv = (state: string, supported_features: number) =>
      describeEntity(entity("media_player.tv", state, { supported_features }));
    expect(tv("playing", 384)).toMatchObject({ on: true, text: "In riproduzione", controls: [{ kind: "power" }] });
    expect(tv("off", 0)).toMatchObject({ on: false, controls: [] });
  });
  test("a television or a speaker: only the buttons it has now", () => {
    const ALL = 1 | 4 | 8 | 16 | 32 | 128 | 256 | 2048 | 16384;
    const player = (state: string, supported_features: number, more: object = {}) =>
      describeEntity(entity("media_player.a", state, { supported_features, ...more }));
    const playing = player("playing", ALL, {
      volume_level: 0.325,
      is_volume_muted: false,
      media_title: "La vita è bella",
      source: "HDMI 1",
      source_list: ["HDMI 1", "Netflix"],
    });
    expect(playing.text).toBe("In riproduzione: La vita è bella");
    expect(playing.controls).toEqual([
      { kind: "power", value: true },
      { kind: "previous" },
      { kind: "pause" },
      { kind: "next" },
      { kind: "volume", value: 33 },
      { kind: "mute", value: false },
      { kind: "source", value: "HDMI 1", options: ["HDMI 1", "Netflix"] },
    ]);
    expect(kinds(player("paused", ALL, { volume_level: 0.1 }).controls)).toEqual([
      "power",
      "previous",
      "play",
      "next",
      "volume",
    ]);
    // off, there is only a way to turn it on; without one, nothing
    expect(kinds(player("off", ALL, { volume_level: 0.1 }).controls)).toEqual(["power"]);
    expect(player("standby", 256)).toMatchObject({ on: false, controls: [], text: "In attesa" });
    expect(kinds(player("on", 256).controls)).toEqual(["power"]); // it can only be turned off
    // some televisions never say whether something is playing
    expect(kinds(player("on", 1 | 32 | 256 | 16384).controls)).toEqual(["power", "play", "pause", "next"]);
    expect(kinds(describeEntity(entity("humidifier.a", "on")).controls)).toEqual(["power"]);
    expect(kinds(player("idle", 4 | 16384).controls)).toEqual(["play"]); // it does not say its volume
    expect(kinds(player("playing", 2048, { source_list: [] }).controls)).toEqual([]);
  });
  test("a shutter: only the declared actions, position when it reports one", () => {
    const full = describeEntity(entity("cover.a", "open", { supported_features: 15, current_position: 30 }));
    expect(full).toMatchObject({ text: "Aperta al 30%", confirm: [], on: null });
    expect(full.controls).toEqual([
      { kind: "open" },
      { kind: "stop" },
      { kind: "close" },
      { kind: "position", value: 30 },
    ]);
    const plain = describeEntity(entity("cover.b", "closed", { supported_features: 3 }));
    expect(plain.text).toBe("Chiusa");
    expect(kinds(plain.controls)).toEqual(["open", "close"]);
  });
  test("before opening, before closing, or both", () => {
    const asks = (id: string, ask?: Asking) =>
      describeEntity(entity(id, "closed", { supported_features: 15 }), ask).confirm;
    expect([asks("cover.a"), asks("cover.a", "never")]).toEqual([[], []]);
    expect(asks("cover.a", "on")).toEqual(["open", "position"]);
    expect(asks("cover.a", "off")).toEqual(["close", "position"]);
    expect(asks("cover.a", "always")).toEqual(["open", "close", "position"]);
    expect([asks("lock.a", "on"), asks("lock.a", "off")]).toEqual([["unlock"], ["lock"]]);
    expect(describeEntity(entity("lock.a", "locked"))).toMatchObject({
      text: "Chiusa a chiave",
      controls: [{ kind: "lock" }, { kind: "unlock" }],
    });
    // a relay wired to the garage door: any command may open it
    expect(describeEntity(entity("switch.garage", "off"), "always").confirm).toEqual(["power"]);
  });
  test("a smart plug asks before it starts an oven or cuts off a computer, not the other way round", () => {
    const asks = (state: string, ask: Asking) => describeEntity(entity("switch.plug", state), ask).confirm;
    expect([asks("off", "on"), asks("on", "on"), asks("unknown", "on")]).toEqual([["power"], [], ["power"]]);
    expect([asks("off", "off"), asks("on", "off"), asks("unknown", "off")]).toEqual([[], ["power"], ["power"]]);
    expect(describeEntity(entity("sensor.power", "3"), "on").confirm).toEqual([]);
    const oven = (state: string, ask: Asking) =>
      describeEntity(entity("climate.oven", state, { hvac_modes: ["off", "heat"] }), ask).confirm;
    expect([oven("off", "on"), oven("heat", "on"), oven("heat", "off")]).toEqual([["mode"], [], ["mode"]]);
    const wired = (ifcClass: string, ifcType: string, entity = "switch.plug") =>
      askBefore({ ifcClass, ifcType, entity });
    expect(wired("IfcElectricAppliance", "ELECTRICCOOKER")).toBe("on");
    expect(wired("IfcCommunicationsAppliance", "COMPUTER")).toBe("off");
    expect(wired("IfcCommunicationsAppliance", "PRINTER")).toBeUndefined();
    expect(wired("IfcDoor", "GATE")).toBe("always");
    // the intercom opens the door, and the glass of an entrance is a window
    expect(wired("IfcCommunicationsAppliance", "NOTDEFINED")).toBe("always");
    expect([wired("IfcWindow", "WINDOW"), wired("IfcWindow", "WINDOW", "cover.shutter")]).toEqual([
      "always",
      undefined,
    ]);
  });
  test("a lock that wants a code is left to Home Assistant", () => {
    const lock = entity("lock.a", "locked", { code_format: "^\\d{4}$" });
    expect(describeEntity(lock)).toMatchObject({
      controls: [],
      text: "Chiusa a chiave, il codice si usa da Home Assistant",
    });
    expect(serviceFor(lock, { kind: "unlock" })).toBeNull();
  });
  test("a thermostat: target only when it has one, and the modes it declares", () => {
    const base = {
      supported_features: 387,
      hvac_modes: ["off", "heat", "heat_cool"],
      min_temp: 7,
      max_temp: 35,
      current_temperature: 20.4,
    };
    const heat = describeEntity(
      entity("climate.a", "heat", { ...base, temperature: 21.5, target_temp_step: 0.1, hvac_action: "heating" }),
    );
    expect(heat).toMatchObject({
      text: "20,4 °C, sta scaldando",
      on: true,
      measures: [{ kind: "temperature", value: 20.4, unit: "°C" }],
    });
    expect(heat.controls).toEqual([
      { kind: "target", value: 21.5, min: 7, max: 35, step: 0.1, unit: "°C" },
      { kind: "mode", value: "heat", options: ["off", "heat", "heat_cool"] },
    ]);
    expect(kinds(describeEntity(entity("climate.a", "heat_cool", { ...base, temperature: null })).controls)).toEqual([
      "mode",
    ]);
  });
  test("readings", () => {
    const text = (id: string, state: string, a = {}) => describeEntity(entity(id, state, a)).text;
    expect(text("sensor.t", "21.3333", { unit_of_measurement: "°C" })).toBe("21,33 °C");
    expect(text("sensor.p", "1250", { unit_of_measurement: "W" })).toBe("1250 W");
    const measures = (state: string, a: Record<string, unknown>) =>
      describeEntity(entity("sensor.t", state, a)).measures;
    expect(measures("19.5", { device_class: "temperature", unit_of_measurement: "°C" })).toEqual([
      { kind: "temperature", value: 19.5, unit: "°C" },
    ]);
    expect(measures("48", { device_class: "humidity", unit_of_measurement: "%" })).toHaveLength(1);
    expect(measures("1250", { device_class: "power", unit_of_measurement: "W" })).toEqual([]);
    expect(measures("unknown", { device_class: "temperature", unit_of_measurement: "°C" })).toEqual([]);
    expect(text("sensor.door", "", {})).toBe("Stato sconosciuto");
    expect(text("sensor.mode", "eco")).toBe("eco");
    // without a unit it is a text, also when it looks like a number
    for (const same of ["1.10", "0012", "+390451234567", "192.168.1.1"]) {
      expect(text("sensor.version", same)).toBe(same);
      expect(hasHistory(entity("sensor.version", same))).toBe(false);
    }
    expect(text("sensor.people", "3.50", { state_class: "measurement" })).toBe("3,5");
    expect(hasHistory(entity("sensor.people", "3", { state_class: "measurement" }))).toBe(true);
    expect(text("sensor.t", "2026-12-20T10:22:31+00:00", { device_class: "uptime" })).toMatch(/20.*11:22/);
    expect(text("sensor.t", "2026-12-24T21:05:00+00:00", { device_class: "timestamp" })).toMatch(/24.*22:05/);
    expect(text("binary_sensor.a", "on", { device_class: "door" })).toBe("Aperta");
    expect(text("binary_sensor.a", "off", { device_class: "motion" })).toBe("Nessun movimento");
    expect(text("binary_sensor.a", "on")).toBe("Sì");
    expect(describeEntity(entity("sensor.t", "3")).controls).toEqual([]);
  });
  test("a camera", () => {
    expect(describeEntity(entity("camera.balcony", "idle"))).toMatchObject({ camera: true, text: "In funzione" });
  });
  test("unavailable, unknown and gone", () => {
    const off = describeEntity(entity("light.a", "unavailable", { supported_color_modes: ["brightness"] }));
    expect(off).toMatchObject({ available: false, on: null, text: "Non raggiungibile", controls: [] });
    const unsure = describeEntity(entity("switch.a", "unknown"));
    for (const [id, more] of [
      ["media_player.tv", { supported_features: 128 | 256 }],
      ["climate.home", { hvac_modes: ["off", "heat"] }],
    ] as const)
      expect(describeEntity(entity(id, "unknown", more))).toMatchObject({ on: null, text: "Stato sconosciuto" });
    expect(unsure).toMatchObject({ available: true, on: null, text: "Stato sconosciuto" });
    expect(unsure.controls).toEqual([{ kind: "power", value: null }]);
    expect(describeEntity(undefined)).toMatchObject({
      available: false,
      text: "Al momento non risulta in Home Assistant",
    });
  });
});

describe("commands become Home Assistant services", () => {
  const dimmer = entity("light.a", "on", {
    supported_color_modes: ["color_temp", "hs"],
    min_color_temp_kelvin: 2200,
    max_color_temp_kelvin: 6500,
  });
  const cover = entity("cover.a", "open", { supported_features: 15, device_class: "garage" });
  const heater = entity("climate.a", "heat", {
    supported_features: 1,
    hvac_modes: ["off", "heat"],
    min_temp: 7,
    max_temp: 30,
    temperature: 20,
  });
  const speaker = entity("media_player.a", "playing", {
    supported_features: 1 | 4 | 8 | 16 | 32 | 2048,
    volume_level: 0.5,
    is_volume_muted: false,
    source_list: ["Radio"],
  });
  test.each<[ReturnType<typeof entity>, Action, [string, string, object]]>([
    [speaker, { kind: "volume", value: 35 }, ["media_player", "volume_set", { volume_level: 0.35 }]],
    [speaker, { kind: "mute", value: true }, ["media_player", "volume_mute", { is_volume_muted: true }]],
    [speaker, { kind: "pause" }, ["media_player", "media_pause", {}]],
    [speaker, { kind: "previous" }, ["media_player", "media_previous_track", {}]],
    [speaker, { kind: "next" }, ["media_player", "media_next_track", {}]],
    [speaker, { kind: "source", value: "Radio" }, ["media_player", "select_source", { source: "Radio" }]],
    [
      { ...speaker, state: "paused", attributes: { supported_features: 16384 } },
      { kind: "play" },
      ["media_player", "media_play", {}],
    ],
    [dimmer, { kind: "power", value: true }, ["light", "turn_on", {}]],
    [dimmer, { kind: "power", value: false }, ["light", "turn_off", {}]],
    [dimmer, { kind: "brightness", value: 40 }, ["light", "turn_on", { brightness_pct: 40 }]],
    [dimmer, { kind: "kelvin", value: 3000 }, ["light", "turn_on", { color_temp_kelvin: 3000 }]],
    [dimmer, { kind: "color", value: "#ff8a3c" }, ["light", "turn_on", { rgb_color: [255, 138, 60] }]],
    [cover, { kind: "open" }, ["cover", "open_cover", {}]],
    [cover, { kind: "close" }, ["cover", "close_cover", {}]],
    [cover, { kind: "stop" }, ["cover", "stop_cover", {}]],
    [cover, { kind: "position", value: 0 }, ["cover", "set_cover_position", { position: 0 }]],
    [entity("lock.a", "locked"), { kind: "unlock" }, ["lock", "unlock", {}]],
    [heater, { kind: "target", value: 21.5 }, ["climate", "set_temperature", { temperature: 21.5 }]],
    [heater, { kind: "mode", value: "off" }, ["climate", "set_hvac_mode", { hvac_mode: "off" }]],
  ])("%#", (state, action, [domain, service, data]) => {
    expect(serviceFor(state, action)).toEqual({ domain, service, data });
  });
  test.each<[string, ReturnType<typeof entity>, Action]>([
    ["brightness of a relay", entity("switch.a", "on"), { kind: "brightness", value: 40 }],
    ["zero brightness", dimmer, { kind: "brightness", value: 0 }],
    ["a tone beyond the lamp", dimmer, { kind: "kelvin", value: 1500 }],
    ["a position beyond the end", cover, { kind: "position", value: 101 }],
    ["a temperature beyond the limit", heater, { kind: "target", value: 45 }],
    ["a volume beyond the end", speaker, { kind: "volume", value: 120 }],
    ["a source it does not have", speaker, { kind: "source", value: "Netflix" }],
    ["playing what already plays", speaker, { kind: "play" }],
    ["a mode it does not have", heater, { kind: "mode", value: "cool" }],
    ["turning on a sensor", entity("sensor.a", "1"), { kind: "power", value: true }],
    ["an unreachable lamp", { ...dimmer, state: "unavailable" }, { kind: "power", value: true }],
  ])("refused: %s", (_, state, action) => {
    expect(serviceFor(state, action)).toBeNull();
  });
});
