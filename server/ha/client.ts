import type { Connection as Socket } from "home-assistant-js-websocket";
import {
  callService,
  createConnection,
  createLongLivedTokenAuth,
  ERR_INVALID_AUTH,
  getEntityStatesStore,
  isConnectionLost,
} from "home-assistant-js-websocket";
import { z } from "zod";
import type { Connection } from "../../shared/devices.ts";
import type { MessageKey } from "../../shared/message.ts";
import type { EntityState } from "./deviceState.ts";

/** The only file that knows the token. */
interface Options {
  url: string;
  token: string;
  log: Record<"info" | "warn" | "error", (data: unknown, message?: string) => void>;
  retryEvery?: number;
  connectTimeout?: number;
  pingEvery?: number;
  pingTimeout?: number;
  callTimeout?: number;
  pictureEvery?: number;
}
export interface Entity {
  id: string;
  /** Survives a rename; null for entities written by hand in YAML. */
  registryId: string | null;
  name: string;
  area: string | null;
  device: string | null;
  deviceId: string | null;
  category: "config" | "diagnostic" | null;
  hidden: boolean;
}
export interface Service {
  domain: string;
  service: string;
  data: Record<string, unknown>;
}
export interface Question {
  type: string;
  [field: string]: unknown;
}
export interface Picture {
  type: string;
  body: Buffer;
  /** When it last changed: some cameras keep giving the same old picture. */
  since: Date;
}
/** null: everything may have changed. */
type Listener = (changed: ReadonlySet<string> | null) => void;
export interface HomeAssistant {
  readonly connection: Connection;
  readonly areas: { id: string; name: string; floor: string | null }[];
  readonly floors: { id: string; name: string }[];
  state(entity: string): EntityState | undefined;
  entities(): Entity[];
  call(service: Service, targets: string[]): Promise<void>;
  /** A question that changes nothing. */
  ask(message: Question): Promise<unknown>;
  picture(entity: string): Promise<Picture>;
  video(entity: string, file: string, signal: AbortSignal): Promise<Buffer | null>;
  onChange(listener: Listener): void;
  close(): void;
}

export class HomeError extends Error {
  /** unsure: it may have run, and nobody can tell. */
  reason: "offline" | "rejected" | "unsure";
  /** Our own words, when Home Assistant has none. */
  detail: MessageKey | undefined;
  constructor(reason: HomeError["reason"], message: string, detail?: MessageKey) {
    super(message);
    this.reason = reason;
    this.detail = detail;
  }
}

const nobody = () => Promise.reject(new HomeError("offline", "Home Assistant is not configured"));
/** The app without Home Assistant. */
export const NO_HOME: HomeAssistant = {
  connection: "off",
  areas: [],
  floors: [],
  state: () => undefined,
  entities: () => [],
  call: nobody,
  ask: nobody,
  picture: nobody,
  video: nobody,
  onChange() {},
  close() {},
};

// only these fields are kept: the full entity list also holds the codes of the locks
const id = z.string(),
  maybe = z.string().nullish();
const LISTS = {
  entity: z.array(
    z.object({
      id,
      entity_id: id,
      name: maybe,
      original_name: maybe,
      area_id: maybe,
      device_id: maybe,
      entity_category: z.enum(["config", "diagnostic"]).nullish().catch(null),
      hidden_by: maybe,
    }),
  ),
  device: z.array(z.object({ id, name: maybe, name_by_user: maybe, area_id: maybe, parent_device_id: maybe })),
  area: z.array(z.object({ area_id: id, name: id, floor_id: maybe })),
  floor: z.array(z.object({ floor_id: id, name: id })),
};
type Lists = { [K in keyof typeof LISTS]: z.infer<(typeof LISTS)[K]> };
const EMPTY: Lists = { entity: [], device: [], area: [], floor: [] };
const REGISTRY_CHANGES = ["entity", "device", "area", "floor"].map((r) => `${r}_registry_updated`);

export function connectHome({
  url,
  token,
  log,
  retryEvery = 3_000,
  connectTimeout = 20_000,
  pingEvery = 30_000,
  pingTimeout = 15_000, // a busy Home Assistant can take more than 10
  callTimeout = 10_000,
  pictureEvery = 4_000,
}: Options): HomeAssistant {
  let connection: Connection = "connecting",
    socket: Socket | null = null,
    states: ReadonlyMap<string, EntityState> = new Map(),
    lists = EMPTY,
    closed = false,
    warned = false,
    reading = 0;
  let retry: NodeJS.Timeout | undefined, settle: NodeJS.Timeout | undefined, pinging: NodeJS.Timeout | undefined;
  const listeners = new Set<Listener>();

  // an error thrown inside a callback of the library would end the process
  const tell: Listener = (changed) => {
    for (const listener of listeners)
      try {
        listener(changed);
      } catch (error) {
        log.error(error, "A listener of Home Assistant failed");
      }
  };
  const become = (next: Connection) => {
    if (next !== connection) log.info(`Home Assistant: ${next}`);
    connection = next;
    tell(null);
  };
  /** Trying a refused token again could make Home Assistant ban this address. */
  const refused = () => {
    log.error("Home Assistant refuses the token. Correct HA_TOKEN and start again.");
    become("refused");
  };

  async function readLists() {
    const mine = ++reading,
      from = socket;
    if (!from) return;
    try {
      const entries = await Promise.all(
        Object.entries(LISTS).map(async ([name, schema]) => [
          name,
          schema.parse(await from.sendMessagePromise({ type: `config/${name}_registry/list` })),
        ]),
      );
      if (mine !== reading) return;
      lists = Object.fromEntries(entries) as Lists;
      tell(null);
    } catch (error) {
      if (!isConnectionLost(error)) log.error(error, "Rooms and names of Home Assistant cannot be read");
    }
  }

  /** The library does not notice a line that went silent. */
  function watch(s: Socket) {
    pinging = setInterval(() => {
      if (!s.connected) return;
      let answered = false;
      s.ping().then(
        () => {
          answered = true;
        },
        () => {
          answered = true; // the line closed: the library already knows
        },
      );
      setTimeout(() => {
        if (answered || closed) return;
        log.warn("Home Assistant does not answer: connecting again");
        s.reconnect(true);
      }, pingTimeout).unref();
    }, pingEvery);
  }

  async function start() {
    const attempt = createConnection({ auth: createLongLivedTokenAuth(url, token), setupRetry: 0 });
    let deadline: NodeJS.Timeout | undefined;
    try {
      // the library waits forever for a server that accepts the line and then says nothing
      const s = await Promise.race([
        attempt,
        new Promise<never>((_, reject) => {
          deadline = setTimeout(() => reject(new Error("no answer")), connectTimeout);
        }),
      ]);
      if (closed) return s.close();
      socket = s;
      warned = false;
      // connecting again is done here, with the same deadline, and not by the library
      s.addEventListener("disconnected", () => {
        s.close();
        clearInterval(pinging);
        become("connecting");
        retry = setTimeout(start, retryEvery);
      });
      const store = getEntityStatesStore(s, { batchUpdates: true });
      store.subscribe((all, { replace, changed }) => {
        states = all;
        if (replace) become("online");
        else tell(new Set(changed.keys()));
      });
      void readLists();
      for (const type of REGISTRY_CHANGES)
        s.subscribeEvents(() => {
          clearTimeout(settle);
          settle = setTimeout(readLists, 300); // they come in groups
        }, type).catch((error) => {
          if (!isConnectionLost(error)) log.warn(error, `No news about ${type}`);
        });
      watch(s);
    } catch (reason) {
      attempt.then(
        (late) => late.close(),
        () => {},
      );
      if (closed) return;
      if (reason === ERR_INVALID_AUTH) return refused();
      if (!warned) log.warn({ reason }, "Home Assistant cannot be reached: trying again until it answers");
      warned = true;
      retry = setTimeout(start, retryEvery);
    } finally {
      clearTimeout(deadline);
    }
  }
  void start();

  function entities(): Entity[] {
    const registry = new Map(lists.entity.map((e) => [e.entity_id, e])),
      devices = new Map(lists.device.map((d) => [d.id, d]));
    return [...states.values()].map(({ entity_id, attributes }) => {
      const e = registry.get(entity_id),
        device = devices.get(e?.device_id ?? ""),
        parent = devices.get(device?.parent_device_id ?? "");
      return {
        id: entity_id,
        registryId: e?.id ?? null,
        name: String(attributes.friendly_name || e?.name || e?.original_name || entity_id),
        area: e?.area_id ?? device?.area_id ?? parent?.area_id ?? null,
        device: device?.name_by_user ?? device?.name ?? null,
        deviceId: e?.device_id ?? null,
        category: e?.entity_category ?? null,
        hidden: !!e?.hidden_by,
      };
    });
  }

  /** Never repeated: a command cut short may already have run. Without an answer in time, the states will tell. */
  async function call({ domain, service, data }: Service, targets: string[]) {
    if (connection !== "online" || !socket) throw new HomeError("offline", "Home Assistant is not connected");
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((done) => {
      timer = setTimeout(done, callTimeout);
    });
    try {
      await Promise.race([callService(socket, domain, service, data, { entity_id: targets }), late]);
    } catch (error) {
      if (isConnectionLost(error)) throw new HomeError("unsure", "The line dropped during the command");
      const { message } = error as { message?: string };
      throw new HomeError("rejected", message ?? "", message ? undefined : "error.homeNoReason");
    } finally {
      clearTimeout(timer);
    }
  }

  async function ask(message: Question): Promise<unknown> {
    const offline = () => new HomeError("offline", "Home Assistant is not connected");
    if (connection !== "online" || !socket) throw offline();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new HomeError("rejected", "No answer in time", "error.homeSlow")), callTimeout);
    });
    try {
      return await Promise.race([socket.sendMessagePromise(message), late]);
    } catch (error) {
      if (error instanceof HomeError) throw error;
      if (isConnectionLost(error)) throw offline();
      throw new HomeError("rejected", (error as { message?: string }).message ?? "");
    } finally {
      clearTimeout(timer);
    }
  }

  const pictures = new Map<string, { at: number; picture: Promise<Picture> }>(),
    latest = new Map<string, Picture>();
  async function takePicture(entity: string): Promise<Picture> {
    const r = await fetch(`${url}/api/camera_proxy/${entity}`, {
      headers: { authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(12_000), // Home Assistant gives up after 10
    });
    const type = r.headers.get("content-type")?.split(";")[0] ?? "";
    if (!r.ok || !/^image\/(jpe?g|png|webp)$/.test(type)) {
      await r.body?.cancel();
      log.warn({ entity, status: r.status, type }, "The camera gives no picture");
      throw new HomeError("rejected", "The camera gives no picture", "error.homeNoPicture");
    }
    const body = Buffer.from(await r.arrayBuffer()),
      last = latest.get(entity),
      picture = { type, body, since: last?.body.equals(body) ? last.since : new Date() };
    latest.set(entity, picture);
    return picture;
  }
  /** Everyone who is looking gets the same picture. */
  function picture(entity: string) {
    if (connection !== "online") return Promise.reject(new HomeError("offline", "Home Assistant is not connected"));
    const last = pictures.get(entity);
    if (last && Date.now() - last.at < pictureEvery) return last.picture;
    const entry = {
      at: Number.POSITIVE_INFINITY, // still on its way
      picture: takePicture(entity).finally(() => {
        entry.at = Date.now();
      }),
    };
    pictures.set(entity, entry);
    return entry.picture;
  }

  const videos = new Map<string, string>();
  /** Where Home Assistant prepares the video of a camera. The address opens it to anybody: it stays here. */
  async function startVideo(entity: string) {
    if (connection !== "online" || !socket) throw new HomeError("offline", "Home Assistant is not connected");
    let path: unknown;
    try {
      ({ url: path } = await socket.sendMessagePromise<{ url: unknown }>({
        type: "camera/stream",
        entity_id: entity,
        format: "hls",
      }));
    } catch (error) {
      if (isConnectionLost(error)) throw new HomeError("offline", "The line dropped");
      log.warn({ entity, reason: (error as { message?: string }).message }, "The camera gives no video");
    }
    const [, folder] = (typeof path === "string" && /^(\/api\/hls\/[\w-]+\/)master_playlist\.m3u8$/.exec(path)) || [];
    if (!folder) throw new HomeError("rejected", "The camera gives no video", "error.homeNoVideo");
    videos.set(entity, `${url}${folder}`);
  }
  /** One of the files of the video; null when it is no longer there, or nobody waits for it any more. The first one starts the video. */
  async function video(entity: string, file: string, signal: AbortSignal): Promise<Buffer | null> {
    if (file === "master_playlist.m3u8") await startVideo(entity);
    const folder = videos.get(entity);
    if (!folder) return null;
    try {
      const r = await fetch(`${folder}${file}`, {
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), // a camera that was asleep takes its time
      });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      await r.body?.cancel();
      return null;
    } catch (error) {
      if (signal.aborted) return null;
      log.warn({ entity, reason: (error as Error).name }, "The video of the camera stopped");
      throw new HomeError("rejected", "The camera gives no video", "error.homeNoVideo");
    }
  }

  return {
    get connection() {
      return connection;
    },
    get areas() {
      return lists.area.map((a) => ({ id: a.area_id, name: a.name, floor: a.floor_id ?? null }));
    },
    get floors() {
      return lists.floor.map((f) => ({ id: f.floor_id, name: f.name }));
    },
    state: (entity: string) => states.get(entity),
    entities,
    call,
    ask,
    picture,
    video,
    onChange(listener: Listener) {
      listeners.add(listener);
    },
    close() {
      closed = true;
      for (const t of [retry, settle, pinging]) clearTimeout(t);
      socket?.close();
    },
  };
}
