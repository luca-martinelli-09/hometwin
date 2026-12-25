import type { Action, Asking, Control, ControlKind, DeviceState, Measure } from "../../shared/devices.ts";
import type { Message, MessageKey } from "../../shared/message.ts";

/** The part of a Home Assistant state that is used here. */
export interface EntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
}
export const domainOf = (entityId: string) => entityId.split(".", 1)[0]!;
/** Entities that only tell something; all the others control their element. */
export const isReading = (entityId: string) => ["sensor", "binary_sensor"].includes(domainOf(entityId));

/** Without a unit and a class it is a text, also when it looks like a number: a version, a code. */
const isMeasure = ({ attributes: a }: EntityState) =>
  typeof a.unit_of_measurement === "string" || typeof a.state_class === "string";
/** It measures something with a number, even if at the moment it says nothing. */
export const hasHistory = (e: EntityState | undefined) =>
  e !== undefined && domainOf(e.entity_id) === "sensor" && isMeasure(e);

const COLOR_MODES = ["hs", "xy", "rgb", "rgbw", "rgbww"];
/** Covers, doors and relays that let somebody into the house. */
const ENTRANCES = ["garage", "gate", "door"];
const COVER = { open: 1, close: 2, position: 4, stop: 8 };

const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** It lets somebody into the house. */
export const isEntrance = (e: EntityState | undefined) => ENTRANCES.includes(e?.attributes.device_class as string);
/** The entities inside a group. */
export const membersOf = (e: EntityState | undefined) => strings(e?.attributes.entity_id);
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const has = (features: unknown, bits: number) => ((number(features) ?? 0) & bits) === bits;
const isOn = ({ state }: EntityState) => (state === "on" ? true : state === "off" ? false : null);
const hex = (rgb: unknown) =>
  Array.isArray(rgb) && rgb.length === 3 && rgb.every((v) => number(v) !== null)
    ? `#${rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("")}`
    : null;

type Known = Pick<DeviceState, "text"> & Partial<DeviceState>;
const measure = (kind: Measure["kind"], value: number | null, unit: string): Measure[] =>
  value === null ? [] : [{ kind, value, unit }];
const UNKNOWN: Message = { key: "device.unknown" };
const onOff = (e: EntityState, on: MessageKey, off: MessageKey) => ({
  on: isOn(e),
  text: { key: isOn(e) ? on : off },
});

function light(e: EntityState): Known {
  const a = e.attributes,
    modes = strings(a.supported_color_modes),
    mode = a.color_mode,
    on = isOn(e),
    controls: Control[] = [{ kind: "power", value: on }],
    brightness = number(a.brightness);
  if (modes.some((m) => m !== "onoff" && m !== "unknown"))
    controls.push({
      kind: "brightness",
      value: on && brightness !== null ? clamp(Math.round(brightness / 2.55), 1, 100) : null,
    });
  if (modes.includes("color_temp"))
    controls.push({
      kind: "kelvin",
      value: mode === "color_temp" ? number(a.color_temp_kelvin) : null,
      min: number(a.min_color_temp_kelvin) ?? 2000,
      max: number(a.max_color_temp_kelvin) ?? 6535,
    });
  if (modes.some((m) => COLOR_MODES.includes(m)))
    controls.push({ kind: "color", value: COLOR_MODES.includes(mode as string) ? hex(a.rgb_color) : null });
  return { ...onOff(e, "lamp.on", "lamp.off"), controls };
}

function relay(e: EntityState): Known {
  return { ...onOff(e, "device.on", "device.off"), controls: [{ kind: "power", value: isOn(e) }] };
}

const PLAYER: Record<string, MessageKey> = {
  off: "device.off",
  idle: "player.idle",
  playing: "player.playing",
  paused: "player.paused",
  buffering: "player.buffering",
  standby: "player.standby",
};
const PLAY = { pause: 1, volume: 4, mute: 8, previous: 16, next: 32, on: 128, off: 256, source: 2048, play: 16384 };
function player(e: EntityState): Known {
  const a = e.attributes,
    can = (what: keyof typeof PLAY) => has(a.supported_features, PLAY[what]),
    on = !["off", "standby"].includes(e.state),
    state: Message = { key: PLAYER[e.state] ?? "device.on" },
    text: Message =
      on && a.media_title ? { key: "player.title", values: { state, title: String(a.media_title) } } : state,
    controls: Control[] = can(on ? "off" : "on") ? [{ kind: "power", value: on }] : [];
  if (!on) return { on, text, controls };
  // some televisions are only on, and never say whether they are playing
  const start = ["playing", "buffering"].includes(e.state)
      ? (["pause"] as const)
      : e.state === "on"
        ? (["play", "pause"] as const)
        : (["play"] as const),
    volume = number(a.volume_level),
    sources = strings(a.source_list);
  for (const kind of ["previous", ...start, "next"] as const) if (can(kind)) controls.push({ kind });
  if (can("volume") && volume !== null)
    controls.push({ kind: "volume", value: clamp(Math.round(volume * 100), 0, 100) });
  if (can("mute") && typeof a.is_volume_muted === "boolean") controls.push({ kind: "mute", value: a.is_volume_muted });
  if (can("source") && sources.length)
    controls.push({ kind: "source", value: typeof a.source === "string" ? a.source : null, options: sources });
  return { on, text, controls };
}

function cover(e: EntityState): Known {
  const { supported_features: f, device_class, current_position } = e.attributes,
    position = number(current_position),
    kind = ["garage", "gate"].includes(device_class as string) ? "gate" : "cover"; // in Italian they have another gender
  const text: Record<string, Message> = {
    open:
      position !== null && position < 100
        ? { key: `${kind}.openAt`, values: { percent: position } }
        : { key: `${kind}.open` },
    closed: { key: `${kind}.closed` },
    opening: { key: "cover.opening" },
    closing: { key: "cover.closing" },
  };
  const controls: Control[] = [];
  for (const kind of ["open", "stop", "close"] as const) if (has(f, COVER[kind])) controls.push({ kind });
  if (has(f, COVER.position)) controls.push({ kind: "position", value: position });
  return { text: text[e.state] ?? UNKNOWN, controls };
}

const LOCK: Record<string, MessageKey> = {
  locked: "lock.locked",
  unlocked: "lock.unlocked",
  locking: "cover.closing",
  unlocking: "cover.opening",
  opening: "cover.opening",
  open: "lock.open",
  jammed: "lock.jammed",
};

function lock(e: EntityState): Known {
  const text: Message = { key: LOCK[e.state] ?? UNKNOWN.key };
  // without a code Home Assistant may silently use the one it has saved
  if (e.attributes.code_format) return { text: { key: "lock.code", values: { state: text } } };
  return { text, controls: [{ kind: "lock" }, { kind: "unlock" }] };
}

const HEATING: Record<string, MessageKey> = {
  heating: "climate.heating",
  preheating: "climate.heating",
  cooling: "climate.cooling",
  drying: "climate.drying",
  fan: "climate.fan",
  idle: "climate.idle",
  off: "climate.off",
};
function climate(e: EntityState): Known {
  const a = e.attributes,
    unit = typeof a.temperature_unit === "string" ? a.temperature_unit : "°C",
    now = number(a.current_temperature),
    target = number(a.temperature),
    modes = strings(a.hvac_modes),
    controls: Control[] = [];
  if (has(a.supported_features, 1) && target !== null)
    controls.push({
      kind: "target",
      value: target,
      min: number(a.min_temp) ?? 7,
      max: number(a.max_temp) ?? 35,
      step: number(a.target_temp_step) ?? 0.5,
      unit,
    });
  if (modes.length > 1) controls.push({ kind: "mode", value: e.state, options: modes });
  const doing = HEATING[(a.hvac_action as string) ?? (e.state === "off" ? "off" : "")];
  const measured = now !== null && { value: now, unit };
  const text: Message =
    measured && doing
      ? { key: "climate.both", values: { ...measured, doing: { key: doing } } }
      : measured
        ? { key: "device.value", values: measured }
        : doing
          ? { key: "climate.doing", values: { doing: { key: doing } } }
          : { key: "device.on" };
  const measures = [...measure("temperature", now, unit), ...measure("humidity", number(a.current_humidity), "%")];
  return { on: e.state !== "off", text, controls, measures };
}

function sensor(e: EntityState): Known {
  const {
    state,
    attributes: { unit_of_measurement: unit, device_class },
  } = e;
  if ((device_class === "timestamp" || device_class === "uptime") && !Number.isNaN(Date.parse(state)))
    return { text: { key: "device.date", values: { date: state } } };
  if (!state) return { text: UNKNOWN };
  const value = isMeasure(e) && Number.isFinite(Number(state)) ? Number(state) : state;
  return {
    measures:
      typeof unit === "string" &&
      typeof value === "number" &&
      (device_class === "temperature" || device_class === "humidity")
        ? measure(device_class, value, unit)
        : [],
    text:
      typeof unit === "string"
        ? { key: "device.value", values: { value, unit } }
        : { key: "device.raw", values: { text: value } },
  };
}

const BINARY = [
  "door",
  "window",
  "garage_door",
  "opening",
  "lock",
  "motion",
  "occupancy",
  "presence",
  "moisture",
  "smoke",
  "gas",
  "carbon_monoxide",
  "connectivity",
  "battery",
  "battery_charging",
  "plug",
  "power",
  "running",
  "problem",
  "tamper",
] as const;
function binary(e: EntityState): Known {
  const known = BINARY.find((c) => c === e.attributes.device_class),
    now = isOn(e) ? "on" : "off";
  return { text: { key: known ? `binary.${known}.${now}` : `binary.${now}` } };
}

const DOMAINS: Record<string, (e: EntityState) => Known> = {
  light,
  switch: relay,
  input_boolean: relay,
  humidifier: relay,
  fan: (e) => ({ ...relay(e), ...(!has(e.attributes.supported_features, 16 | 32) && { controls: [] }) }),
  media_player: player,
  cover,
  lock,
  climate,
  sensor,
  binary_sensor: binary,
  camera: (e) => ({ text: { key: e.state === "recording" ? "camera.recording" : "camera.on" }, camera: true }),
};

/** It can be told to turn on, or to open. */
export const obeys = (entityId: string) =>
  !isReading(entityId) && domainOf(entityId) !== "camera" && domainOf(entityId) in DOMAINS;

const TURNING_ON: ControlKind[] = ["power", "mode", "open", "unlock", "position"],
  TURNING_OFF: ControlKind[] = ["power", "mode", "close", "lock", "position"];
export function describeEntity(entity: EntityState | undefined, ask: Asking = "never"): DeviceState {
  const base: DeviceState = {
    available: false,
    on: null,
    text: UNKNOWN,
    controls: [],
    confirm: [],
    camera: false,
    measures: [],
  };
  if (!entity) return { ...base, text: { key: "device.gone" } }; // removed, disabled or not loaded yet
  if (entity.state === "unavailable") return { ...base, text: { key: "device.unreachable" } };
  const known = DOMAINS[domainOf(entity.entity_id)]?.(entity) ?? {
      text: { key: "device.raw", values: { text: entity.state } },
    },
    state = { ...base, available: true, ...known };
  const asking = [
    ...(["on", "always"].includes(ask) && state.on !== true ? TURNING_ON : []),
    ...(["off", "always"].includes(ask) && state.on !== false ? TURNING_OFF : []),
  ];
  state.confirm = state.controls.map((c) => c.kind).filter((k) => asking.includes(k));
  return entity.state === "unknown" ? { ...state, on: null, text: UNKNOWN, measures: [] } : state;
}

const SERVICES = {
  open: "open_cover",
  close: "close_cover",
  stop: "stop_cover",
  lock: "lock",
  unlock: "unlock",
  play: "media_play",
  pause: "media_pause",
  previous: "media_previous_track",
  next: "media_next_track",
};
/** The service to call, or null when the entity does not offer that action with that value now. */
export function serviceFor(entity: EntityState, action: Action) {
  const state = describeEntity(entity),
    control = state.controls.find((c) => c.kind === action.kind),
    domain = domainOf(entity.entity_id);
  if (!control) return null;
  const call = (service: string, data: Record<string, unknown> = {}) => ({ domain, service, data });
  const within = (value: number, min: number, max: number) => value >= min && value <= max;
  switch (action.kind) {
    case "power":
      return call(action.value ? "turn_on" : "turn_off");
    case "brightness":
      return within(action.value, 1, 100) ? call("turn_on", { brightness_pct: action.value }) : null;
    case "kelvin": {
      const { min, max } = control as Extract<Control, { kind: "kelvin" }>;
      return within(action.value, min, max) ? call("turn_on", { color_temp_kelvin: action.value }) : null;
    }
    case "color":
      return /^#[0-9a-f]{6}$/i.test(action.value)
        ? call("turn_on", { rgb_color: [1, 3, 5].map((i) => Number.parseInt(action.value.slice(i, i + 2), 16)) })
        : null;
    case "position":
      return within(action.value, 0, 100) ? call("set_cover_position", { position: action.value }) : null;
    case "target": {
      const { min, max } = control as Extract<Control, { kind: "target" }>;
      return within(action.value, min, max) ? call("set_temperature", { temperature: action.value }) : null;
    }
    case "mode": {
      const { options } = control as Extract<Control, { kind: "mode" }>;
      return options.includes(action.value) ? call("set_hvac_mode", { hvac_mode: action.value }) : null;
    }
    case "volume":
      return within(action.value, 0, 100) ? call("volume_set", { volume_level: action.value / 100 }) : null;
    case "mute":
      return call("volume_mute", { is_volume_muted: action.value });
    case "source": {
      const { options } = control as Extract<Control, { kind: "source" }>;
      return options.includes(action.value) ? call("select_source", { source: action.value }) : null;
    }
    default:
      return call(SERVICES[action.kind]);
  }
}
