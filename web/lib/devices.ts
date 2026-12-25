import type { House, Linkable } from "../../shared/api.ts";
import type { Action, Connection, Device, Target } from "../../shared/devices.ts";
import { opensHouse, targetKey } from "../../shared/devices.ts";
import type { IconName } from "../ui/Icon.tsx";
import { iconOf, iconOfEntity } from "./icons.ts";
import { t } from "./language.ts";
import type { Place } from "./lights.ts";
import { numberedName } from "./lights.ts";

export { iconOf };

/** What can be linked on its own: an object, or each socket of a plate. */
export interface Part {
  target: Target;
  name: string;
  icon: IconName;
  /** Something can be plugged there, also a power strip. */
  outlet?: boolean;
  /** Name of the socket, for a device of a power strip. */
  socket?: string;
}

/** Outdoors is seen with the whole house; a level shows only its rooms. */
export const devicesAt = (house: House, { level, space }: Place) =>
  house.devices.filter((d) => (space ? d.space === space : level === 0 && d.space === null));

export function partsOf(device: Linkable, all: Linkable[]): Part[] {
  const name = numberedName(device, all),
    outlet = device.sockets.length > 0 || device.ifcClass === "IfcOutlet",
    icon = device.sockets.length ? "plug" : iconOf(device),
    one = device.sockets.length === 1;
  // a mixed plate has keys too: only its socket is linked
  if (device.sockets.length > 1 || device.ifcClass === "IfcSwitchingDevice")
    return device.sockets.map((module, i) => ({
      target: { element: device.id, module },
      name: one ? name : t("socket.name", { name, n: i + 1 }),
      icon,
      outlet,
    }));
  return [{ target: { element: device.id, module: null }, name, icon, outlet }];
}

/** Where a power strip is linked, each of its devices in the place of the socket. */
export function withStrips(parts: Part[], devices: Record<string, Pick<Device, "own">>): Part[] {
  const strips = Map.groupBy(
    Object.entries(devices).filter(([, d]) => d.own),
    ([key]) => key.replace(/@.*$/, ""),
  );
  return parts.flatMap((part) => {
    const key = targetKey(part.target);
    const mine = (strips.get(key) ?? []).map(
      ([own, { own: who }]): Part => ({
        target: own === key ? part.target : { ...part.target, plugged: own.slice(key.length + 1) },
        name: who!.name,
        icon: iconOfEntity(who!.kind),
        socket: part.name,
      }),
    );
    // without a first device the socket may still have its sensors
    return mine.some((p) => !p.target.plugged) ? mine : [part, ...mine];
  });
}

/** A stove or a fireplace: nobody commands it from afar, so it can be lit in the drawing, like a lamp that is not linked. */
export const isFire = ({ ifcClass, ifcType }: Pick<Linkable, "ifcClass" | "ifcType">) =>
  `${ifcClass} ${ifcType}` === "IfcSpaceHeater NOTDEFINED";
/** Adds the fires that no device commands, with what a sensor linked to them says. lit: those one has turned on here. */
export function withFires(
  devices: Record<string, Device>,
  fires: Linkable[],
  lit: readonly string[],
  connection: Connection | null,
): Record<string, Device> {
  if (connection === null) return devices; // perhaps it is linked: nobody knows yet
  const drawn = fires
    .filter((f) => !devices[f.id]?.control)
    .map(({ id }): [string, Device] => {
      const on = lit.includes(id);
      return [
        id,
        {
          control: {
            available: true,
            on,
            text: { key: on ? "fire.on" : "fire.off" },
            controls: [{ kind: "power", value: on }],
            confirm: [],
            camera: false,
            measures: [],
          },
          readings: devices[id]?.readings ?? [],
        },
      ];
    });
  return drawn.length ? { ...devices, ...Object.fromEntries(drawn) } : devices;
}

/** The server refuses these without a confirmation: the page asks first. */
export const needsAsking = (device: Device | undefined, action: Action) =>
  device?.control?.confirm.includes(action.kind) ?? false;

/** What Home Assistant or the network of the house may be plugged into. */
const MAY_CUT_OFF = ["IfcCommunicationsAppliance", "IfcOutlet", "IfcSwitchingDevice"];
/** object: null for a lamp. on: what the device is now. */
export function question(
  name: string,
  action: Action,
  object: Pick<Linkable, "ifcClass" | "ifcType"> | null = null,
  on: boolean | null = null,
): { title: string; yes: string; text?: string } {
  const operate = { title: t("ask.operate", { name }), yes: t("yes.operate") };
  if (action.kind === "power" || action.kind === "mode") {
    if (object && opensHouse(object)) return operate;
    if (action.value === false || action.value === "off")
      return {
        ...{ title: t("ask.turnOff", { name }), yes: t("yes.turnOff") },
        ...(object && MAY_CUT_OFF.includes(object.ifcClass) && { text: t("ask.turnOffWarning") }),
      };
    // from heating to cooling
    return action.kind === "mode" && on ? operate : { title: t("ask.turnOn", { name }), yes: t("yes.turnOn") };
  }
  if (action.kind === "position" && action.value > 0 && action.value < 100)
    return { title: t("ask.position", { name, percent: action.value }), yes: t("yes.position") };
  if (action.kind === "unlock") return { title: t("ask.unlock", { name }), yes: t("move.unlock") };
  if (action.kind === "lock") return { title: t("ask.lock", { name }), yes: t("move.lock") };
  if (action.kind === "close" || (action.kind === "position" && action.value === 0))
    return { title: t("ask.close", { name }), yes: t("move.close") };
  return { title: t("ask.open", { name }), yes: t("move.open") };
}
