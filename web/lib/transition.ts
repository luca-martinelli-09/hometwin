import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";

const wantsStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let running = 0,
  arriving: Animation | undefined;

/**
 * Another arrangement of the page: from what one sees now to what comes next, the styles say how each part moves.
 * Meanwhile the browser lets nothing be touched, so it is only for when the house and the panel change place.
 * At once for who asked for less motion, in a browser that cannot, and under a dialog, which has its own way of leaving.
 */
export function smoothly(change: () => void) {
  if (!document.startViewTransition || wantsStill() || document.querySelector("dialog[open]")) return change();
  arriving?.finish(); // moved twice at once, in Chrome it can no longer be touched
  const { ready, finished } = document.startViewTransition(() => flushSync(change));
  running++;
  ready.catch(() => {}); // another change came in the meantime, or the page is hidden: this one is already done
  void finished.finally(() => running--);
}

/** What the browser has already shown, as Safari does under the finger: nothing comes in again. */
export function atOnce(change: () => void) {
  running++;
  try {
    flushSync(change);
  } finally {
    running--;
  }
}

/** Something else inside a part that stays where it is: it comes in, and can be used at once. */
export function useArrival(key: string) {
  const part = useRef<HTMLDivElement>(null),
    last = useRef(key);
  useLayoutEffect(() => {
    if (last.current === key) return;
    last.current = key;
    if (wantsStill() || running) return; // for the same reason
    arriving = part.current!.animate(
      { opacity: [0, 1], translate: ["0 12px", "0 0"] },
      { duration: 250, easing: "cubic-bezier(0.05, 0.7, 0.1, 1)" },
    );
  }, [key]);
  return part;
}
