import type { House } from "../../shared/api.ts";
import type { Live, Measure } from "../../shared/devices.ts";
import { elementOf } from "../../shared/devices.ts";
import type { Message } from "../../shared/message.ts";
import { t } from "./language.ts";
import type { Place } from "./lights.ts";

/** The air of a room, or outdoors, told by what is linked there. */
export interface Indoor {
  space: string | null;
  name: string;
  /** The device that told it. */
  element: string;
  temperature: Measure | null;
  humidity: number | null;
}

/** What is measured there is inside of them: a fridge is not as cold as its kitchen. */
const OWN_AIR = ["IfcElectricAppliance", "IfcBoiler"];
/** One for each room that has a measure, thermostats before sensors. */
export function indoorOf(house: House, devices: Live["devices"]): Indoor[] {
  const spaces = new Map([...house.lights, ...house.devices].map((d) => [d.id, d.space])),
    inside = new Set(house.devices.filter((d) => OWN_AIR.includes(d.ifcClass)).map((d) => d.id)),
    known = Object.entries(devices).flatMap(([key, device]) => {
      const element = elementOf(key),
        space = spaces.get(element);
      if (space === undefined) return [];
      return [
        ...(device.control?.measures ?? []).map((m) => ({ ...m, element, space, first: true })),
        ...(inside.has(element) ? [] : device.readings)
          .flatMap((r) => r.measures)
          .map((m) => ({ ...m, element, space, first: false })),
      ];
    });
  const sorted = known.toSorted((a, b) => Number(b.first) - Number(a.first));
  return [...Map.groupBy(sorted, (m) => m.space)].map(([space, all]) => {
    const temperature = all.find((m) => m.kind === "temperature") ?? null,
      humidity = all.find((m) => m.kind === "humidity") ?? null;
    return {
      space,
      name: house.spaces.find((s) => s.id === space)?.name ?? t("panel.outdoors"),
      element: (temperature ?? humidity)!.element,
      temperature,
      humidity: humidity?.value ?? null,
    };
  });
}

/** Those of the room, or of the level; where nothing measures, those of the whole house. */
export function indoorAt(all: Indoor[], house: House, { level, space }: Place): Indoor[] {
  const levels = new Map(house.spaces.map((s) => [s.id, s.level])),
    here = all.filter((c) => (space ? c.space === space : c.space !== null && levels.get(c.space) === level));
  return here.length ? here : all;
}

export function indoorText({ name, temperature, humidity }: Indoor): Message {
  if (!temperature) return { key: "indoor.humidity", values: { name, humidity: Math.round(humidity ?? 0) } };
  const values = { name, value: Math.round(temperature.value * 10) / 10, unit: temperature.unit };
  return humidity === null
    ? { key: "indoor.temperature", values }
    : { key: "indoor.both", values: { ...values, humidity: Math.round(humidity) } };
}
