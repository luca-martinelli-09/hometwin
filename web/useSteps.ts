import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Place } from "./lib/lights.ts";
import { placeHash } from "./lib/lights.ts";
import type { View } from "./lib/steps.ts";
import { moveTo, sameView } from "./lib/steps.ts";
import { closeDialogs, countDialogs, watchDialogs } from "./ui/openDialogs.ts";

type Shown = Omit<View, "dialogs">;
/** As many as Chrome keeps for a page; each one carries all those before it. */
const LONGEST = 50;
const LOST = 1_000; // ms after which a step that was asked for is no longer there
interface Options {
  /** Shows the page as it was. isShown: the browser has already moved it there, as Safari does under the finger. */
  restore: (to: Shown, isShown: boolean) => void;
  /** What the address says, when it was written by hand. */
  placeNow: () => Place;
  /** What one would see now going back to that step: a room may be gone, the phone may have been turned. */
  asNow: (step: Shown) => Shown;
}

/**
 * Every place and everything that opens is a step in the history of the browser, so that going back undoes the last
 * one instead of leaving the app. The history cannot be read, except for the step one is on: each carries the trail.
 */
export function useSteps(shown: Shown, options: Options) {
  const view: View = { ...shown, dialogs: useSyncExternalStore(watchDialogs, countDialogs) },
    latest = useRef({ view, options }),
    trail = useRef<View[]>([]),
    /** Going back takes a moment: until it is done nothing else is written. */
    moving = useRef(0);
  latest.current = { view, options };

  const write = (how: "pushState" | "replaceState", steps: View[], address?: string) => {
    trail.current = steps.slice(-LONGEST);
    history[how]({ trail: trail.current }, "", address);
  };
  const arrived = () => {
    clearTimeout(moving.current);
    moving.current = 0;
  };
  const go = (steps: number) => {
    moving.current = window.setTimeout(() => {
      arrived();
      write("replaceState", [latest.current.view], placeHash(latest.current.view.place));
    }, LOST);
    history.go(steps);
  };
  const asNow = (step: View): View => ({ ...step, ...latest.current.options.asNow(step) });
  const settle = () => {
    if (moving.current) return;
    const { view } = latest.current,
      move = moveTo(trail.current.map(asNow), asNow(view)),
      hash = placeHash(view.place),
      // an address without a place opens the one chosen in the settings, and stays so until one goes elsewhere
      address = hash === placeHash(trail.current.at(-1)!.place) ? undefined : hash;
    if (move.kind === "back") go(-move.steps);
    else if (move.kind === "push") write("pushState", [...trail.current, view], address);
    else if (move.kind === "replace") write("replaceState", [...trail.current.slice(0, -1), view], address);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: what they use is always the latest
  useEffect(() => {
    const onPop = ({ state, hasUAVisualTransition: isShown }: PopStateEvent) => {
      const { options } = latest.current,
        view = asNow(latest.current.view),
        before = trail.current.length;
      if (state?.trail) trail.current = state.trail;
      else write("replaceState", [...trail.current, { ...view, place: options.placeNow(), item: null }]);
      if (moving.current) {
        arrived();
        return settle();
      }
      (document.activeElement as HTMLElement | null)?.blur(); // a field is saved when it is left
      const to = asNow(trail.current.at(-1)!);
      if (!closeDialogs(to.dialogs, isShown)) return go(1);
      if (!sameView({ ...to, dialogs: 0 }, { ...view, dialogs: 0 })) options.restore(to, isShown);
      else if (view.dialogs === to.dialogs && trail.current.length < before)
        history.back(); // nobody would see it
      else if (view.dialogs <= to.dialogs) settle(); // forward, to a dialog that is not opened again
    };
    addEventListener("popstate", onPop);
    // the page may have been read again: the steps of before are still there
    if (history.state?.trail) trail.current = history.state.trail;
    else write("replaceState", [latest.current.view]);
    return () => removeEventListener("popstate", onPop);
  }, []);
  useEffect(settle);
}
