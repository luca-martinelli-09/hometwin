import { expect, test } from "vitest";
import type { View } from "../web/lib/steps.ts";
import { moveTo } from "../web/lib/steps.ts";

const LEVEL: View = {
    place: { level: 3, space: null },
    panel: false,
    sky: false,
    editing: false,
    item: null,
    finding: false,
    dialogs: 0,
  },
  CELLAR = { ...LEVEL, place: { level: 1, space: null } },
  KITCHEN = { ...LEVEL, place: { level: 3, space: "kitchen" } },
  LIVING = { ...LEVEL, place: { level: 3, space: "living" } };

/** The history after these views, one after the other, as the browser would keep it. */
function after(first: View, ...others: View[]) {
  let trail = [first];
  for (const now of others) {
    let move = moveTo(trail, now);
    for (let turns = 0; move.kind !== "stay"; turns++) {
      if (turns === 3) throw new Error("it never settles");
      trail =
        move.kind === "push"
          ? [...trail, now]
          : move.kind === "replace"
            ? [...trail.slice(0, -1), now]
            : trail.slice(0, -move.steps);
      move = moveTo(trail, now);
    }
  }
  return trail;
}

test("every place is a step, also when one was already there", () => {
  expect(after(LEVEL, KITCHEN, LIVING)).toEqual([LEVEL, KITCHEN, LIVING]);
  expect(after(LEVEL, CELLAR, LEVEL)).toEqual([LEVEL, CELLAR, LEVEL]);
  expect(after(LEVEL, LEVEL)).toEqual([LEVEL]);
});

test("closing something is going back, not one more step", () => {
  expect(after(LEVEL, KITCHEN, LEVEL)).toEqual([LEVEL]);
  expect(after(LEVEL, KITCHEN, LIVING, LEVEL)).toEqual([LEVEL]);
  for (const open of [{ sky: true }, { panel: true }, { finding: true }, { editing: true }, { dialogs: 1 }])
    expect(after(LEVEL, { ...LEVEL, ...open }, LEVEL)).toEqual([LEVEL]);
  const account = { ...LEVEL, dialogs: 1 };
  expect(after(LEVEL, account, { ...LEVEL, dialogs: 2 }, account)).toEqual([LEVEL, account]);
});

test("what was open is not a step to go back to from the next place", () => {
  expect(after(LEVEL, { ...LEVEL, finding: true }, KITCHEN)).toEqual([LEVEL, KITCHEN]);
  expect(after(LEVEL, { ...LEVEL, finding: true }, { ...KITCHEN, dialogs: 1 }, KITCHEN)).toEqual([LEVEL, KITCHEN]);
  expect(after(LEVEL, { ...LEVEL, panel: true }, { ...KITCHEN, panel: true }, KITCHEN)).toEqual([LEVEL, KITCHEN]);
});

test("the editor is left as a whole", () => {
  const list = { ...KITCHEN, editing: true },
    table = { ...list, item: "table" },
    chair = { ...list, item: "chair" };
  expect(after(KITCHEN, list, table, chair)).toEqual([KITCHEN, list, table, chair]);
  expect(after(KITCHEN, list, table, chair, list)).toEqual([KITCHEN, list]);
  expect(after(KITCHEN, list, table, chair, KITCHEN)).toEqual([KITCHEN]);
  expect(after(KITCHEN, list, table, { ...LIVING, editing: true }, LIVING)).toEqual([KITCHEN, LIVING]);
});

test("the first step stays, even if it had something open", () => {
  const panel = { ...LEVEL, panel: true };
  expect(after(panel, LEVEL)).toEqual([panel, LEVEL]);
  expect(after(panel, { ...KITCHEN, panel: true }, KITCHEN)).toEqual([panel, KITCHEN]);
});

test("a page read again finds what it no longer has open", () => {
  expect(moveTo([LEVEL, { ...LEVEL, dialogs: 1 }], LEVEL)).toEqual({ kind: "back", steps: 1 });
});
