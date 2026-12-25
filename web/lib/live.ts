import type { Action, Control, ControlKind, Device, Live } from "../../shared/devices.ts";
import type { Self } from "../../shared/people.ts";
import { ask } from "./api.ts";

const SILENCE = 60_000; // the server speaks at least every 25 s
const AGAIN = 5_000;

interface Listeners {
  onSnapshot: (live: Live) => void;
  onChange: (news: Partial<Live>) => void;
  onPeople: (self: Self) => void;
  onReachable: (reachable: boolean) => void;
}
/** Listens to the house while the page is in front; returns how to stop. When the house is another one, the page opens again. */
export function watchHouse(edition: string, { onSnapshot, onChange, onPeople, onReachable }: Listeners) {
  let source: EventSource | null = null,
    timer: ReturnType<typeof setTimeout> | undefined;
  const close = () => {
    clearTimeout(timer);
    source?.close();
    source = null;
  };
  const again = () => {
    close();
    onReachable(false);
    timer = setTimeout(async () => {
      // whether somebody still has to sign in shows only here: the stream cannot tell
      await ask("/api/health", { cache: "no-store" }).catch(() => {});
      open();
    }, AGAIN);
  };
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(again, SILENCE);
  };
  function open() {
    close();
    if (document.hidden) return;
    const s = new EventSource("/api/events");
    source = s;
    const on = (event: string, act: (data: string) => void) =>
      s.addEventListener(event, (e) => {
        heard();
        act((e as MessageEvent<string>).data);
      });
    on("snapshot", (data) => {
      onReachable(true);
      const live: Live = JSON.parse(data);
      if (live.edition === edition) return onSnapshot(live);
      (document.activeElement as HTMLElement | null)?.blur(); // what is being written is saved
      setTimeout(() => location.reload(), 1000); // whoever imported it gets a moment to read the answer
    });
    on("change", (data) => onChange(JSON.parse(data)));
    on("people", (data) => onPeople(JSON.parse(data)));
    on("ping", () => {});
    s.onerror = () => {
      if (s.readyState === EventSource.CLOSED) again();
      else onReachable(false); // it is already trying again by itself
    };
    heard();
  }
  document.addEventListener("visibilitychange", open);
  addEventListener("pagehide", close);
  addEventListener("pageshow", open);
  open();
  return () => {
    close();
    document.removeEventListener("visibilitychange", open);
    removeEventListener("pagehide", close);
    removeEventListener("pageshow", open);
  };
}

/** Values just chosen by the person, shown until the house confirms them. */
export type Drafts = Readonly<Record<string, Partial<Record<ControlKind, boolean | number | string>>>>;

export function withDraft(drafts: Drafts, key: string, action: Action): Drafts {
  if (!("value" in action)) return drafts;
  const kept = { ...drafts[key] };
  // a white tone and a colour exclude each other
  if (action.kind === "kelvin") delete kept.color;
  if (action.kind === "color") delete kept.kelvin;
  const turnsOn = ["brightness", "kelvin", "color"].includes(action.kind);
  return { ...drafts, [key]: { ...kept, ...(turnsOn && { power: true }), [action.kind]: action.value } };
}
export function withoutDraft(drafts: Drafts, key: string): Drafts {
  const { [key]: _, ...rest } = drafts;
  return rest;
}
export function applyDrafts(devices: Live["devices"], drafts: Drafts): Live["devices"] {
  const entries = Object.entries(drafts).flatMap(([key, draft]): [string, Device][] => {
    const device = devices[key];
    if (!device?.control?.available) return [];
    const { control } = device;
    // a white tone and a colour exclude each other
    const value = (c: Control) =>
      c.kind in draft
        ? { ...c, value: draft[c.kind] }
        : (c.kind === "color" && "kelvin" in draft) || (c.kind === "kelvin" && "color" in draft)
          ? { ...c, value: null }
          : c;
    return [
      [
        key,
        {
          ...device,
          control: {
            ...control,
            on: "power" in draft ? (draft.power as boolean) : control.on,
            // the house has not answered yet: its words are still the ones of before
            ...("power" in draft &&
              draft.power !== control.on && { text: { key: draft.power ? "device.on" : "device.off" } as const }),
            controls: control.controls.map(value) as Control[],
          },
        },
      ],
    ];
  });
  return entries.length ? { ...devices, ...Object.fromEntries(entries) } : devices;
}
