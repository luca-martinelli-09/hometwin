import { randomUUID } from "node:crypto";
import type { Device, DeviceState, Live, Reading } from "../../shared/devices.ts";
import { targetKey } from "../../shared/devices.ts";
import type { Edits } from "../edits.ts";
import type { Shortcuts } from "../shortcuts.ts";
import type { HomeAssistant } from "./client.ts";
import { describeEntity, domainOf, hasHistory } from "./deviceState.ts";
import type { HaLinks } from "./links.ts";
import { weatherOf } from "./weather.ts";

/** Order of the readings: what is looked at most comes first, the health of the sensor last. */
const ORDER = [
  "power",
  "energy",
  "temperature",
  "humidity",
  "illuminance",
  null,
  "voltage",
  "current",
  "battery",
  "signal_strength",
];
const orderOf = ({ kind }: Reading) => {
  const known = ORDER.indexOf(kind);
  return known < 0 ? ORDER.indexOf(null) : known;
};
const WAITING: DeviceState = {
  available: false,
  on: null,
  text: { key: "device.waiting" },
  controls: [],
  confirm: [],
  camera: false,
  measures: [],
};
type Listener = (kind: "snapshot" | "change", live: Partial<Live>) => void;
export type HaLive = ReturnType<typeof createLive>;

/** The state of everything that is linked, for whoever is watching. */
export function createLive(home: HomeAssistant, links: HaLinks, shortcuts: Shortcuts, edits: Edits) {
  const listeners = new Set<Listener>();
  let edition = randomUUID();
  const tell: Listener = (kind, live) => {
    for (const listener of listeners) listener(kind, live);
  };

  type Row = ReturnType<HaLinks["rows"]>[number];
  /** In a power strip a meter belongs to the thing that is the same device in Home Assistant; by the id of its link. */
  function ownersOf(strips: Row[]) {
    const meters = strips.filter((r) => r.role === "reading"),
      ids = new Map(meters.length ? home.entities().map((e) => [e.id, e.deviceId]) : []);
    return new Map(
      meters.flatMap((m) => {
        const owner = strips.find(
          (r) => r.role !== "reading" && targetKey(r) === targetKey(m) && ids.get(r.entity) === ids.get(m.entity),
        );
        return owner && ids.get(m.entity) ? [[m.id, owner] as const] : [];
      }),
    );
  }

  /** All devices, or only those with one of the given entities. */
  function devices(changed?: ReadonlySet<string>) {
    if (home.connection === "off") return {};
    const rows = links.rows();
    if (changed && !rows.some((r) => changed.has(r.entity))) return {};
    const shared = new Set(rows.filter((r) => r.role === "plugged").map(targetKey)),
      owners = ownersOf(rows.filter((r) => shared.has(targetKey(r)))),
      keyOf = (r: (typeof rows)[number]) => {
        const row = owners.get(r.id) ?? r;
        return targetKey(row.role === "plugged" ? { ...row, plugged: row.entity } : row);
      },
      wanted = changed && new Set(rows.filter((r) => changed.has(r.entity)).map(keyOf)),
      found: Record<string, Device> = {};
    for (const row of rows) {
      const key = keyOf(row);
      if (wanted && !wanted.has(key)) continue;
      found[key] ??= { control: null, readings: [] };
      const entity = home.state(row.entity),
        state = home.connection === "online" ? describeEntity(entity, row.ask) : WAITING,
        name = String(entity?.attributes.friendly_name ?? row.entity),
        kind = entity?.attributes.device_class;
      if (row.role === "reading")
        found[key].readings.push({
          id: row.id,
          name,
          kind: typeof kind === "string" ? kind : null,
          text: state.text,
          measures: state.measures,
          chart: hasHistory(entity),
        });
      else {
        // the pictures are asked for by socket: only its first device can be a camera
        found[key].control = row.role === "plugged" ? { ...state, camera: false } : state;
        if (shared.has(targetKey(row)))
          found[key].own = { name, kind: [domainOf(row.entity), kind].filter(Boolean).join(".") };
      }
    }
    for (const device of Object.values(found)) device.readings.sort((a, b) => orderOf(a) - orderOf(b));
    return found;
  }
  const now = (): Live => ({
    edition,
    revision: edits.revision(),
    connection: home.connection,
    devices: devices(),
    shortcuts: shortcuts.all(),
    weather: weatherOf(home),
  });

  home.onChange((changed) => {
    // scenes travel with the quick accesses, only in a snapshot
    if (changed && ![...changed].some((id) => domainOf(id) === "scene")) {
      const some = devices(changed),
        news: Partial<Live> = {
          ...(Object.keys(some).length > 0 && { devices: some }),
          ...([...changed].some((id) => domainOf(id) === "weather") && { weather: weatherOf(home) }),
        };
      if (Object.keys(news).length) tell("change", news);
      return;
    }
    links.followRenames();
    tell("snapshot", now());
  });
  links.onChange(() => tell("snapshot", now()));
  shortcuts.onChange(() => tell("snapshot", now()));
  edits.onChange(() => {
    links.followRenames(); // undoing may bring back the names of then
    tell("snapshot", now());
  });

  return {
    now,
    get edition() {
      return edition;
    },
    /** Another house was imported. */
    reload() {
      edition = randomUUID();
      links.followRenames(); // a copy may have the names of long ago
      tell("snapshot", now());
    },
    listen(listener: Listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
