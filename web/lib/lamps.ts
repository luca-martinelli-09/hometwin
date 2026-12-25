import type { Light } from "../../shared/api.ts";
import type { Connection, Control, Device, Reading } from "../../shared/devices.ts";
import type { Message } from "../../shared/message.ts";
import type { LightState } from "./lights.ts";
import { KELVIN } from "./lights.ts";

/** A lamp as the page shows it: the real one when it is linked, otherwise turned on only in the drawing. */
export interface Lamp {
  light: Light;
  name: string;
  real: boolean;
  available: boolean;
  on: boolean;
  /** Said when it is not simply on or off. */
  text: Message | null;
  /** 1-100; null when it can only be on or off. */
  level: number | null;
  /** The tone now, and how far it can go. */
  kelvin: { value: number | null; min: number; max: number } | null;
  color: { value: string | null } | null;
  readings: Reading[];
}

export const findControl = <K extends Control["kind"]>(controls: Control[], kind: K) =>
  controls.find((c): c is Extract<Control, { kind: K }> => c.kind === kind);

export function lampOf(
  light: Light,
  name: string,
  { on, settings }: LightState,
  connection: Connection | null,
  device: Device | undefined,
): Lamp {
  const readings = device?.readings ?? [],
    control = device?.control;
  if (connection === null)
    return {
      light,
      name,
      real: true,
      available: false,
      on: false,
      text: null,
      level: null,
      kelvin: null,
      color: null,
      readings,
    };
  if (!control) {
    const s = settings[light.id],
      colored = light.color !== null;
    return {
      light,
      name,
      real: false,
      available: true,
      on: on.includes(light.id),
      text: connection === "off" ? null : { key: "lights.simulated" },
      level: Math.round((s?.level ?? 1) * 100),
      kelvin:
        light.tunable && !colored
          ? { value: s?.kelvin ?? light.kelvin ?? KELVIN[0], min: KELVIN[0], max: KELVIN[1] }
          : null,
      color: colored ? { value: s?.color ?? light.color } : null,
      readings,
    };
  }
  const brightness = findControl(control.controls, "brightness"),
    kelvin = findControl(control.controls, "kelvin"),
    color = findControl(control.controls, "color");
  return {
    light,
    name,
    real: true,
    available: control.available && control.controls.some((c) => c.kind === "power"),
    on: control.on ?? false,
    text: control.available && control.on !== null ? null : control.text,
    level: brightness ? (brightness.value ?? 100) : null,
    kelvin: kelvin ? { value: kelvin.value, min: kelvin.min, max: kelvin.max } : null,
    color: color ? { value: color.value } : null,
    readings,
  };
}

/** What the lamp gives off now: a colour, or the tone of its white. */
export function glow({ light, kelvin, color }: Lamp): { color: string } | { kelvin: number } {
  const chosen = color?.value ?? (kelvin?.value ? null : light.color);
  return chosen ? { color: chosen } : { kelvin: kelvin?.value ?? light.kelvin ?? KELVIN[0] };
}
