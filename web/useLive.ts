import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Action, Connection, Live, Target } from "../shared/devices.ts";
import { targetKey } from "../shared/devices.ts";
import type { Self } from "../shared/people.ts";
import { request } from "./lib/api.ts";
import { t } from "./lib/language.ts";
import type { Drafts } from "./lib/live.ts";
import { applyDrafts, watchHouse, withDraft, withoutDraft } from "./lib/live.ts";

const SETTLE = 2_000; // after the answer, devices may still report the old value for a moment
const PAUSE = 300;

/** A value that leaves when the finger stops. */
interface Waiting {
  kind: Action["kind"];
  timer: ReturnType<typeof setTimeout>;
  go: () => Promise<void>;
}

/** The real devices: their state, and the commands to them. */
export function useLive(edition: string, onProblem: (message: string) => void, onPeople: (self: Self) => void) {
  // null: nobody has told yet what is on
  const [live, setLive] = useState<Omit<Live, "edition" | "connection"> & { connection: Connection | null }>({
      revision: 0,
      connection: null,
      devices: {},
      shortcuts: [],
      weather: null,
    }),
    [reachable, setReachable] = useState(true),
    [drafts, setDrafts] = useState<Drafts>({}),
    waiting = useRef(new Map<string, Waiting>()),
    // the answer to an older command must not take away the value chosen after it
    count = useRef(0),
    newest = useRef(new Map<string, number>());

  useEffect(
    () =>
      watchHouse(edition, {
        onSnapshot: setLive,
        onChange: (news) => setLive((l) => ({ ...l, ...news, devices: { ...l.devices, ...news.devices } })),
        onPeople,
        onReachable: setReachable,
      }),
    [edition, onPeople],
  );

  /** Shows a value without sending it; returns its turn. */
  const draft = useCallback((targets: Target[], action: Action) => {
    const turn = ++count.current;
    for (const key of targets.map(targetKey)) {
      newest.current.set(key, turn);
      setDrafts((d) => withDraft(d, key, action));
    }
    return turn;
  }, []);
  /** Back to what the house says: with a turn, only if nothing was chosen after it. */
  const forget = useCallback((targets: Target[], turn?: number) => {
    for (const key of targets.map(targetKey)) {
      if (turn !== undefined && newest.current.get(key) !== turn) continue;
      if (turn === undefined) {
        clearTimeout(waiting.current.get(key)?.timer);
        waiting.current.delete(key);
      }
      setDrafts((d) => withoutDraft(d, key));
    }
  }, []);
  const post = useCallback(
    async (targets: Target[], action: Action, turn: number, confirmed = false) => {
      try {
        await request("POST", "/api/command", { targets, ...action, confirmed });
        setTimeout(() => forget(targets, turn), SETTLE);
      } catch (error) {
        forget(targets, turn);
        onProblem((error as Error).message);
      }
    },
    [forget, onProblem],
  );
  /** Takes away what is waiting for the finger to stop; of another kind, it leaves now. */
  const settle = useCallback(async (key: string, kind: Action["kind"]) => {
    const before = waiting.current.get(key);
    clearTimeout(before?.timer);
    waiting.current.delete(key);
    if (before && before.kind !== kind) await before.go();
  }, []);
  const send = useCallback(
    async (targets: Target[], action: Action, confirmed = false) => {
      const turn = draft(targets, action);
      // one after the other: a tone that arrives after "off" would turn the lamp on again
      await Promise.all(targets.map((t) => settle(targetKey(t), action.kind)));
      await post(targets, action, turn, confirmed);
    },
    [draft, settle, post],
  );
  /** For what moves under the finger: it is sent when it stops for a moment. */
  const adjust = useCallback(
    (target: Target, action: Action) => {
      const key = targetKey(target),
        turn = draft([target], action);
      void settle(key, action.kind);
      const go = () => {
        waiting.current.delete(key);
        return post([target], action, turn);
      };
      waiting.current.set(key, { kind: action.kind, timer: setTimeout(go, PAUSE), go });
    },
    [draft, settle, post],
  );

  const devices = useMemo(() => applyDrafts(live.devices, drafts), [live.devices, drafts]);
  const notice = !reachable
    ? t("notice.server")
    : live.connection === "connecting"
      ? t("notice.connecting")
      : live.connection === "refused"
        ? t("notice.refused")
        : null;
  return {
    revision: live.revision,
    connection: live.connection,
    notice,
    devices,
    shortcuts: live.shortcuts,
    // what was said before the line was lost gets old
    weather: reachable ? live.weather : null,
    draft,
    forget,
    send,
    adjust,
  };
}
