import type { Place } from "./lights.ts";
import { placeHash } from "./lights.ts";

/** What one is looking at, as far as going back is concerned. */
export interface View {
  place: Place;
  /** It counts only on a phone, where the panel hides the house. */
  panel: boolean;
  sky: boolean;
  editing: boolean;
  /** In the editor, the object being changed. */
  item: string | null;
  finding: boolean;
  /** How many dialogs are open, one over the other. */
  dialogs: number;
}
export type Move = { kind: "stay" } | { kind: "push" } | { kind: "replace" } | { kind: "back"; steps: number };

const keyOf = ({ place, panel, sky, editing, item, finding, dialogs }: View) =>
  JSON.stringify([placeHash(place), panel, sky, editing, item, finding, dialogs]);
export const sameView = (a: View, b: View) => keyOf(a) === keyOf(b);

/** Something that was open in that step no longer is: nobody wants to go back there. */
const isLeft = (step: View, now: View) =>
  step.dialogs > now.dialogs ||
  (step.finding && !now.finding) ||
  (step.sky && !now.sky) ||
  (step.panel && !now.panel) ||
  (step.editing && !now.editing) ||
  (step.item !== null && now.item === null) ||
  (step.place.space !== null && now.place.space === null && step.place.level === now.place.level);

/** What to do with the history, whose last step is the page as it was, now that the page is like this. */
export function moveTo(trail: readonly View[], now: View): Move {
  const last = trail.length - 1;
  let at = last;
  while (at > 0 && isLeft(trail[at]!, now)) at--;
  const left = last - at;
  if (sameView(trail[at]!, now)) return left ? { kind: "back", steps: left } : { kind: "stay" };
  if (!left) return { kind: "push" };
  // the first of the steps that are left becomes this one
  return left === 1 ? { kind: "replace" } : { kind: "back", steps: left - 1 };
}
