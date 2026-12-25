import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { WebSocket } from "ws";
import { WebSocketServer } from "ws";
import type { FakeAccount } from "./fakeAccounts.ts";
import { fakeAccounts } from "./fakeAccounts.ts";

/** A small Home Assistant: the messages the app uses, shaped as in core 2026.12. Run it by hand with `npm run fake-home`. */
export interface FakeEntity {
  state: string;
  attributes?: Record<string, unknown>;
  /** Not in the registry: a device written by hand in YAML. */
  unregistered?: boolean;
  area?: string;
  device?: string;
  category?: "config" | "diagnostic";
  hidden?: boolean;
  /** For a scene: the states it gives. */
  gives?: Record<string, string>;
}
interface Setup {
  port?: number;
  token?: string;
  entities?: Record<string, FakeEntity>;
  areas?: Record<string, { name: string; floor?: string }>;
  floors?: Record<string, string>;
  devices?: Record<string, { name: string; area?: string; parent?: string }>;
  /** Who can sign in, by id. */
  accounts?: Record<string, FakeAccount>;
}
interface Call {
  domain: string;
  service: string;
  data: Record<string, unknown>;
  entities: string[];
}

/** What a sensor said, and what the recorder keeps of it for each hour or day: times as the real one gives them. */
export interface Asked {
  type: string;
  start_time: string;
  end_time: string;
  period?: "hour" | "day";
}
type Recorded = (entity: string, asked: Asked) => object[];

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
/** Six seconds of a test card, cut as Home Assistant cuts the video of a camera. */
const PIECES = [0, 1, 2],
  VIDEO: Record<string, string> = {
    "master_playlist.m3u8": '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=60000,CODECS="avc1.4d400d"\nplaylist.m3u8\n',
    "playlist.m3u8": `#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:2\n#EXT-X-MAP:URI="init.mp4"\n${PIECES.map((n) => `#EXTINF:2.0,\n./segment/${n}.m4s\n`).join("")}#EXT-X-ENDLIST\n`,
  };
const videoFile = (name: string) =>
  VIDEO[name] ?? readFileSync(new URL(`demo-video/${name.replace("segment/", "")}`, import.meta.url));

export async function fakeHome({
  port = 0,
  token = "test-token",
  entities: start = {},
  areas = {},
  floors = {},
  devices = {},
  accounts = {},
}: Setup = {}) {
  const entities = new Map(Object.entries(start)),
    ids = new Map([...entities.keys()].map((e) => [e, `registry-${e}`])),
    subscribers = new Map<WebSocket, { states?: number; events: Map<string, number> }>(),
    calls: Call[] = [],
    auth = fakeAccounts(accounts),
    /** Who is on each line; null for the app itself. */
    users = new WeakMap<WebSocket, string | null>();
  const home = {
    url: "",
    token,
    calls,
    auth,
    logins: 0,
    pictures: 0,
    /** What the camera answers: change it to try the failures. */
    camera: { status: 200, type: "image/jpeg", body: JPEG, delay: 0 },
    /** The part of its video's address that nobody else may know; null for a camera without video. */
    video: "video-secret" as string | null,
    /** Files of the video that were asked, with their query. */
    watched: [] as string[],
    /** Seconds in lu. */
    history: (() => []) as Recorded,
    /** Milliseconds in start and end. */
    statistics: (() => []) as Recorded,
    asked: [] as Asked[],
    /** The next command fails with this message. */
    reject: "",
    /** The line drops while the next command is being answered. */
    cut: false,
    /** Commands are accepted but never answered. */
    slow: false,
    /** Alive on the network, but answers nothing. */
    mute: false,
    /** Restarting: nobody gets in. */
    down: false,
    set(entity: string, state: string, attributes?: Record<string, unknown>) {
      const old = entities.get(entity);
      entities.set(entity, { ...old, state, attributes: attributes ?? old?.attributes ?? {} });
      send(
        old ? { c: { [entity]: { "+": { s: state, a: attributes ?? {}, lc: now() } } } } : { a: compressed(entity) },
      );
    },
    remove(entity: string) {
      entities.delete(entity);
      ids.delete(entity);
      send({ r: [entity] });
      event("entity_registry_updated", { action: "remove", entity_id: entity });
    },
    rename(old: string, entity: string) {
      entities.set(entity, entities.get(old)!);
      ids.set(entity, ids.get(old)!);
      entities.delete(old);
      ids.delete(old);
      send({ r: [old] });
      send({ a: compressed(entity) });
      event("entity_registry_updated", { action: "update", entity_id: entity, old_entity_id: old, changes: {} });
    },
    /** Removed and paired again: the same name, another id. */
    remake(entity: string) {
      ids.set(entity, "made-again");
      event("entity_registry_updated", { action: "create", entity_id: entity });
    },
    /** Two entities exchange their names. */
    swap(a: string, b: string) {
      const [stateA, idA] = [entities.get(a)!, ids.get(a)!];
      entities.set(a, entities.get(b)!).set(b, stateA);
      ids.set(a, ids.get(b)!).set(b, idA);
      send({ a: { ...compressed(a), ...compressed(b) } });
      event("entity_registry_updated", { action: "update", entity_id: b, old_entity_id: a, changes: {} });
    },
    /** The line drops. */
    drop() {
      for (const socket of sockets.clients) socket.terminate();
    },
    async close() {
      home.drop();
      sockets.close();
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };

  const now = () => Date.now() / 1000;
  const compressed = (entity: string) => {
    const { state, attributes = {} } = entities.get(entity)!;
    return { [entity]: { s: state, a: { friendly_name: entity, ...attributes }, c: "ctx", lc: now() } };
  };
  const send = (data: object) => {
    for (const [socket, { states }] of subscribers)
      if (states && !home.mute) socket.send(JSON.stringify({ id: states, type: "event", event: data }));
  };
  const event = (event_type: string, data: object) => {
    for (const [socket, { events }] of subscribers) {
      const id = events.get(event_type);
      if (id && !home.mute) socket.send(JSON.stringify({ id, type: "event", event: { event_type, data } }));
    }
  };

  const registry: Record<string, () => unknown> = {
    "config/entity_registry/list": () =>
      [...entities]
        .filter(([, e]) => !e.unregistered)
        .map(([entity_id, e]) => ({
          id: ids.get(entity_id) ?? `registry-${entity_id}`,
          entity_id,
          name: null,
          original_name: entity_id,
          platform: "fake",
          unique_id: entity_id,
          area_id: e.area ?? null,
          device_id: e.device ?? null,
          entity_category: e.category ?? null,
          hidden_by: e.hidden ? "user" : null,
          disabled_by: null,
          options: { lock: { default_code: "secret-code" } },
        })),
    "config/device_registry/list": () =>
      Object.entries(devices).map(([id, d]) => ({
        id,
        name: d.name,
        name_by_user: null,
        area_id: d.area ?? null,
        parent_device_id: d.parent ?? null,
      })),
    "config/area_registry/list": () =>
      Object.entries(areas).map(([area_id, a]) => ({ area_id, name: a.name, floor_id: a.floor ?? null })),
    "config/floor_registry/list": () => Object.entries(floors).map(([floor_id, name]) => ({ floor_id, name })),
  };

  /** What a well-behaved device does with a command. */
  function obey({ domain, service, data, entities: targets }: Call) {
    for (const entity of targets) {
      const e = entities.get(entity);
      if (!e || e.state === "unavailable") continue; // as the real one: it says nothing
      const a = { ...e.attributes };
      let state = e.state;
      if (domain !== "scene" && (service === "turn_on" || service === "turn_off")) {
        state = service === "turn_on" ? "on" : "off";
        const modes = (a.supported_color_modes as string[] | undefined) ?? [];
        if (domain === "light" && modes.some((m) => m !== "onoff")) {
          if (state === "off") Object.assign(a, { brightness: null, color_mode: null });
          else {
            if (typeof data.brightness_pct === "number") a.brightness = Math.round(data.brightness_pct * 2.55);
            a.brightness ??= 255;
            if (data.color_temp_kelvin)
              Object.assign(a, { color_mode: "color_temp", color_temp_kelvin: data.color_temp_kelvin });
            else if (data.rgb_color) Object.assign(a, { color_mode: "rgb", rgb_color: data.rgb_color });
            else a.color_mode ??= modes[0];
          }
        }
      } else if (domain === "cover") {
        const to =
          service === "open_cover" ? 100 : service === "close_cover" ? 0 : (data.position as number | undefined);
        if (to !== undefined) {
          state = to ? "open" : "closed";
          if ("current_position" in a) a.current_position = to;
        }
      } else if (domain === "scene") {
        state = new Date().toISOString();
        for (const [other, value] of Object.entries(e.gives ?? {})) home.set(other, value);
      } else if (domain === "lock") state = `${service}ed`;
      else if (service === "volume_set") a.volume_level = data.volume_level;
      else if (service === "volume_mute") a.is_volume_muted = data.is_volume_muted;
      else if (service === "select_source") a.source = data.source;
      else if (service === "media_play" || service === "media_pause")
        state = service === "media_play" ? "playing" : "paused";
      else if (service === "set_temperature") a.temperature = data.temperature;
      else if (service === "set_hvac_mode") state = data.hvac_mode as string;
      home.set(entity, state, a);
    }
  }

  const server = createServer(async (request, response) => {
    if (home.down) return void request.socket.destroy();
    if (await auth.answer(request, response)) return;
    const [, secret, file] = request.url?.match(/^\/api\/hls\/([^/]+)\/(.+)$/) ?? [];
    if (file) {
      if (secret !== home.video) return void response.writeHead(404).end();
      home.watched.push(file);
      return void response.end(videoFile(file.split("?")[0]!));
    }
    const entity = request.url?.match(/^\/api\/camera_proxy\/(.+)$/)?.[1];
    if (!entity || !entities.has(entity)) return void response.writeHead(404).end();
    if (request.headers.authorization !== `Bearer ${token}`) return void response.writeHead(401).end();
    home.pictures++;
    const { status, type, body, delay } = home.camera;
    await new Promise((done) => setTimeout(done, delay));
    response.writeHead(status, { "content-type": type }).end(body);
  });
  const sockets = new WebSocketServer({ server, path: "/api/websocket", perMessageDeflate: true });
  sockets.on("connection", (socket) => {
    socket.on("error", () => {});
    if (home.down) return socket.terminate();
    setTimeout(() => home.mute || subscribers.has(socket) || socket.terminate(), 100); // whoever does not say who they are, as after 10 s in the real one
    socket.on("close", () => subscribers.delete(socket));
    socket.send(JSON.stringify({ type: "auth_required", ha_version: "2026.12.3" }));
    socket.on("message", (raw) => {
      if (home.mute) return;
      const m = JSON.parse(String(raw));
      const answer = (result: unknown) =>
        socket.send(JSON.stringify({ id: m.id, type: "result", success: true, result }));
      const refuse = (code: string, message: string) =>
        socket.send(JSON.stringify({ id: m.id, type: "result", success: false, error: { code, message } }));
      if (m.type === "auth") {
        home.logins++;
        const user = m.access_token === token ? null : auth.userOf(m.access_token),
          good = user !== null || m.access_token === token;
        users.set(socket, user);
        socket.send(JSON.stringify({ type: good ? "auth_ok" : "auth_invalid", ha_version: "2026.12.3" }));
        auth.failures = good ? 0 : auth.failures + 1;
        if (good) subscribers.set(socket, { events: new Map() });
        else socket.close();
        return;
      }
      const mine = subscribers.get(socket);
      if (!mine) return socket.close();
      if (m.type === "ping") return socket.send(JSON.stringify({ id: m.id, type: "pong" }));
      if (m.type === "supported_features") return answer(null);
      if (m.type === "auth/current_user") {
        const id = users.get(socket) ?? "app",
          account = accounts[id];
        return answer({
          id,
          name: account?.name ?? "App",
          is_owner: false,
          is_admin: account?.admin ?? false,
          credentials: [],
          mfa_modules: [],
        });
      }
      if (m.type === "subscribe_events") {
        mine.events.set(m.event_type, m.id);
        return answer(null);
      }
      if (m.type === "subscribe_entities") {
        mine.states = m.id;
        answer(null);
        const all = Object.assign({}, ...[...entities.keys()].map(compressed));
        return socket.send(JSON.stringify({ id: m.id, type: "event", event: { a: all } }));
      }
      if (m.type === "call_service") {
        const targets = [m.target?.entity_id ?? []].flat() as string[],
          call = { domain: m.domain, service: m.service, data: m.service_data ?? {}, entities: targets };
        calls.push(call);
        if (home.reject) {
          refuse("home_assistant_error", home.reject);
          home.reject = "";
          return;
        }
        if (home.cut) return socket.terminate();
        obey(call);
        if (!home.slow) answer({ context: { id: "ctx", parent_id: null, user_id: null } });
        return;
      }
      if (m.type === "camera/stream") {
        if (home.video) return answer({ url: `/api/hls/${home.video}/master_playlist.m3u8` });
        return refuse("start_stream_failed", `${m.entity_id} does not support play stream service`);
      }
      const recorded = {
        "history/history_during_period": [m.entity_ids, home.history],
        "recorder/statistics_during_period": [m.statistic_ids, home.statistics],
      }[m.type as string] as [string[], Recorded] | undefined;
      if (recorded) {
        home.asked.push(m);
        if (home.slow) return;
        const [wanted, rows] = recorded,
          all = wanted.map((entity) => [entity, rows(entity, m)] as const);
        // nothing at all for what was never recorded
        return answer(Object.fromEntries(all.filter(([, r]) => r.length)));
      }
      const list = registry[m.type];
      if (list) answer(list());
      else refuse("unknown_command", "Unknown command.");
    });
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  home.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return home;
}
export type FakeHome = Awaited<ReturnType<typeof fakeHome>>;
