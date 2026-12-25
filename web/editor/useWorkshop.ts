import { useCallback, useEffect, useRef, useState } from "react";
import type { House } from "../../shared/api.ts";
import type { Edit, Workshop } from "../../shared/edits.ts";
import { request } from "../lib/api.ts";

/** What was just written is there at once: the next change, that may leave before the answer, starts from it. */
export function expected(workshop: Workshop, edit: Edit): Workshop {
  if (edit.kind !== "describe" && edit.kind !== "plate") return workshop;
  const { kind: _, element, ...written } = edit;
  return { ...workshop, items: workshop.items.map((i) => (i.id === element ? { ...i, ...written } : i)) };
}

const undo = (id: number) => request<unknown>("POST", `/api/edits/${id}/undo`);

/** Everything the editor changes. Each change is saved at once; then the house is read again, here and in the other open pages. */
export function useWorkshop({
  house,
  onHouse,
  active,
  revision,
  onProblem,
}: {
  house: House;
  onHouse: (house: House) => void;
  active: boolean;
  /** Of the house on the server: when it grows, somebody changed something. */
  revision: number;
  onProblem: (message: string) => void;
}) {
  const [workshop, setWorkshop] = useState<Workshop | null>(null),
    [failed, setFailed] = useState<string | null>(null),
    shown = useRef(onHouse),
    // changes leave one after the other; what is read before the last one is already old
    queue = useRef<Promise<unknown>>(Promise.resolve()),
    pending = useRef(0),
    turn = useRef(0);
  shown.current = onHouse;
  /** Both together, or for a moment the house would not be the one that is being changed. */
  const load = useCallback(async () => {
    const mine = turn.current;
    setFailed(null);
    try {
      const [items, next] = await Promise.all([
        active ? request<Workshop>("GET", "/api/edits") : null,
        request<House>("GET", "/api/house"),
      ]);
      if (mine !== turn.current) return;
      if (items) setWorkshop((w) => (w && w.revision > items.revision ? w : items));
      shown.current(next);
    } catch (e) {
      setFailed((e as Error).message);
    }
  }, [active]);
  const isOld = revision > house.revision || (active && (workshop?.revision ?? -1) < house.revision);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a newer revision is another thing to read
  useEffect(() => {
    if (isOld && !pending.current) void load();
  }, [isOld, revision, load]);

  /** Returns what the server answered, or null when it refused. */
  const change = useCallback(
    <T>(work: () => Promise<T>): Promise<T | null> => {
      turn.current++;
      pending.current++;
      const answer = queue.current.then(async () => {
        try {
          return await work();
        } catch (e) {
          onProblem((e as Error).message);
          return null;
        } finally {
          if (!--pending.current) await load();
        }
      });
      queue.current = answer;
      return answer;
    },
    [load, onProblem],
  );
  return {
    workshop,
    failed,
    load,
    /** The id of what was changed, or null when it could not be. */
    apply: useCallback(
      (edit: Edit) => {
        setWorkshop((w) => w && expected(w, edit));
        return change(() => request<string>("POST", "/api/edits", edit));
      },
      [change],
    ),
    undo: useCallback((id: number) => change(() => undo(id)), [change]),
    /** The last one when its turn comes: what was just changed may not have been saved yet. */
    undoLast: useCallback(
      () =>
        change(async () => {
          const { changes } = await request<Workshop>("GET", "/api/edits"),
            last = changes.find((c) => c.state === "done");
          if (last) await undo(last.id);
        }),
      [change],
    ),
  };
}
