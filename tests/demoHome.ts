import { readFileSync } from "node:fs";
import type { Asked, FakeEntity } from "./fakeHome.ts";
import { fakeHome } from "./fakeHome.ts";

/** A Home Assistant with a bit of everything, to try the app without touching the real house: `npm run fake-home`. */
const entity = (name: string, state: string, area: string | null, attributes: object = {}): FakeEntity => ({
  state,
  attributes: { friendly_name: name, ...attributes },
  ...(area && { area }),
});
const entities: Record<string, FakeEntity> = {
  "light.lampadario_cucina": entity("Lampadario cucina", "off", "cucina", {
    supported_color_modes: ["color_temp"],
    min_color_temp_kelvin: 2200,
    max_color_temp_kelvin: 6500,
    brightness: null,
  }),
  "light.striscia_led": entity("Striscia LED", "on", "camera", {
    supported_color_modes: ["rgb", "color_temp"],
    color_mode: "rgb",
    rgb_color: [122, 77, 255],
    brightness: 128,
    min_color_temp_kelvin: 2000,
    max_color_temp_kelvin: 6500,
  }),
  "switch.luce_atrio": entity("Relè luce atrio", "off", "atrio"),
  "switch.presa_frigorifero": entity("Presa frigorifero", "on", "cucina"),
  "switch.presa_forno": entity("Presa forno", "off", "cucina"),
  "switch.apriporta": entity("Apriporta", "off", null),
  "switch.presa_raspberry": entity("Presa Raspberry", "on", "studio"),
  "switch.termocoperta": entity("Termocoperta", "off", "camera"),
  "sensor.presa_frigorifero_potenza": entity("Potenza frigorifero", "84.2", "cucina", { unit_of_measurement: "W" }),
  "climate.termostato": entity("Termostato soggiorno", "heat", "soggiorno", {
    supported_features: 1,
    current_temperature: 20.4,
    temperature: 21,
    min_temp: 7,
    max_temp: 30,
    target_temp_step: 0.5,
    hvac_modes: ["off", "heat"],
    hvac_action: "idle",
  }),
  "cover.tapparella_cucina": entity("Tapparella cucina", "open", "cucina", {
    supported_features: 15,
    device_class: "shutter",
    current_position: 100,
  }),
  "cover.portone_garage": entity("Portone garage", "closed", "garage", {
    supported_features: 3,
    device_class: "garage",
  }),
  "weather.casa": entity("Casa", "rainy", null, {
    temperature: 7.4,
    temperature_unit: "°C",
    cloud_coverage: 90,
    wind_speed: 12,
    wind_speed_unit: "km/h",
    wind_bearing: 80,
  }),
  "camera.balcone": entity("Telecamera balcone", "idle", "esterno"),
  "media_player.televisore": entity("Televisore soggiorno", "off", "soggiorno", {
    device_class: "tv",
    supported_features: 1 | 4 | 8 | 16 | 32 | 128 | 256 | 2048 | 16384,
    volume_level: 0.3,
    is_volume_muted: false,
    source: "HDMI 1",
    source_list: ["HDMI 1", "HDMI 2", "Netflix"],
  }),
  "media_player.google_home": entity("Google Home", "playing", "camera", {
    device_class: "speaker",
    supported_features: 1 | 4 | 8 | 16 | 32 | 16384,
    volume_level: 0.4,
    is_volume_muted: false,
    media_title: "Radio",
  }),
  "switch.presa_scrivania": entity("Presa scrivania", "on", "camera", { device_class: "outlet" }),
  "switch.ciabatta_caricatore": entity("Caricatore", "off", "camera", { device_class: "outlet" }),
  "light.ciabatta_lampada": entity("Lampada della ciabatta", "off", "camera", { supported_color_modes: ["onoff"] }),
  "sensor.misuratore_forno_potenza": entity("Consumo forno", "1840", "cucina", {
    unit_of_measurement: "W",
    device_class: "power",
    state_class: "measurement",
  }),
  "sensor.misuratore_forno_energia": entity("Energia forno", "312.4", "cucina", {
    unit_of_measurement: "kWh",
    device_class: "energy",
    state_class: "total_increasing",
  }),
  "sensor.luce_cucina": entity("Luminosità cucina", "240", "cucina", {
    unit_of_measurement: "lx",
    device_class: "illuminance",
    state_class: "measurement",
  }),
  "binary_sensor.contatto_porta": entity("Contatto porta", "off", "cucina", { device_class: "door" }),
  "sensor.temperatura_cucina": entity("Temperatura cucina", "19.8", "cucina", {
    unit_of_measurement: "°C",
    device_class: "temperature",
  }),
  "sensor.umidita_cucina": entity("Umidità cucina", "52", "cucina", {
    unit_of_measurement: "%",
    device_class: "humidity",
  }),
  "scene.film": {
    ...entity("Serata film", "unknown", "soggiorno", { entity_id: ["light.striscia_led"] }),
    gives: { "light.striscia_led": "on" },
  },
  "scene.buongiorno": {
    ...entity("Buongiorno", "unknown", "cucina", { entity_id: ["light.lampadario_cucina", "switch.luce_atrio"] }),
    gives: { "light.lampadario_cucina": "on", "switch.luce_atrio": "on" },
  },
  "scene.esco": {
    ...entity("Esco in auto", "unknown", "garage", { entity_id: ["cover.portone_garage"] }),
    gives: { "cover.portone_garage": "open" },
  },
  // two people with an account and one without; the phones are seen by the app, by the router and by Bluetooth
  "person.anna": entity("Anna Verdi", "home", null, {
    user_id: "anna",
    device_trackers: ["device_tracker.telefono_anna"],
  }),
  "person.bruno": entity("Bruno", "home", null, {
    user_id: "bruno",
    device_trackers: ["device_tracker.telefono_bruno"],
  }),
  "person.carla": entity("Carla", "not_home", null, { user_id: null, device_trackers: [] }),
  "device_tracker.telefono_anna": {
    ...entity("Telefono di Anna", "home", null, { source_type: "bluetooth_le" }),
    device: "telefono-anna",
  },
  "sensor.telefono_anna_area": {
    ...entity("Telefono di Anna, area", "Cucina", null, { area_id: "cucina", area_name: "Cucina" }),
    device: "telefono-anna",
  },
  "device_tracker.telefono_bruno": entity("Telefono di Bruno", "home", null, { source_type: "gps" }),
  "device_tracker.bruno_wifi": entity("Bruno-smartphone", "home", null, {
    source_type: "router",
    connected_to: "Ripetitore camera",
  }),
  "device_tracker.stampante": entity("Stampante", "home", null, { source_type: "router", connected_to: "FRITZ!Box" }),
  "light.guasta": entity("Lampada senza corrente", "unavailable", "cucina", { supported_color_modes: ["onoff"] }),
};

const HOUR = 3_600_000,
  DAY = 24 * HOUR;
/** An oven used at one and at eight in the evening; everything else goes up and down with the day. The light has no memory. */
function valueAt(entity: string, at: number) {
  const time = new Date(at),
    hour = time.getHours() + time.getMinutes() / 60;
  if (entity.includes("forno")) return hour % 12 > 8 || (hour > 13 && hour < 14) ? 1900 + 300 * Math.sin(hour * 40) : 2;
  return 19 + 2 * Math.sin(((hour - 9) / 24) * 2 * Math.PI);
}
const remembers = (entity: string) => entity !== "sensor.luce_cucina";
function history(entity: string, { start_time, end_time }: Asked) {
  const from = Date.parse(start_time),
    step = 5 * 60_000;
  return Array.from({ length: remembers(entity) ? (Date.parse(end_time) - from) / step : 0 }, (_, i) => ({
    s: valueAt(entity, from + i * step).toFixed(1),
    lu: (from + i * step) / 1000,
  }));
}
function statistics(entity: string, { start_time, end_time, period }: Asked) {
  const step = period === "hour" ? HOUR : DAY,
    first = new Date(start_time);
  first.setHours(period === "hour" ? first.getHours() : 0, 0, 0, 0);
  const count = remembers(entity) ? Math.floor((Date.parse(end_time) - first.getTime()) / step) : 0;
  return Array.from({ length: count }, (_, i) => {
    const start = first.getTime() + i * step,
      values = Array.from({ length: 48 }, (_, n) => valueAt(entity, start + (n * step) / 48)),
      mean = values.reduce((a, b) => a + b) / values.length;
    if (entity.endsWith("energia")) return { start, end: start + step, change: ((mean / 1000) * step) / HOUR };
    return { start, end: start + step, mean, min: Math.min(...values), max: Math.max(...values) };
  });
}

export async function demoHome(port: number, token: string) {
  const home = await fakeHome({
    port,
    token,
    entities,
    accounts: { anna: { name: "Anna Verdi", admin: true }, bruno: { name: "Bruno" } },
    areas: {
      cucina: { name: "Cucina", floor: "primo" },
      soggiorno: { name: "Soggiorno", floor: "primo" },
      atrio: { name: "Atrio", floor: "primo" },
      camera: { name: "Camera", floor: "primo" },
      studio: { name: "Studio", floor: "primo" },
      garage: { name: "Garage", floor: "sotto" },
      esterno: { name: "Giardino" },
    },
    floors: { primo: "Primo piano", sotto: "Seminterrato" },
  });
  Object.assign(home, { history, statistics });
  home.camera = { ...home.camera, body: readFileSync(new URL("demo-camera.jpg", import.meta.url)) };
  return home;
}

if (import.meta.main) {
  const token = process.env.HA_TOKEN ?? "demo",
    home = await demoHome(Number(process.env.HA_PORT ?? 8123), token);
  process.stdout.write(`Finto Home Assistant: HA_URL=${home.url} HA_TOKEN=${token}\n`);
}
