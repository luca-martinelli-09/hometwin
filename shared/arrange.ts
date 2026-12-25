import type { Arrangement } from "./edits.ts";
import type { Pose, Size } from "./placement.ts";
import { carried, restsOn, samePose, standsOn } from "./placement.ts";

/** An object with the place where it is now. */
export interface Standing {
  id: string;
  supportedBy: string | null;
  size: Size;
  pose: Pose;
  /** False for what is part of the building, or fixed to it. */
  movable: boolean;
  /** Of a wall plate: those stay on their wall. */
  modules: readonly unknown[];
}

/** Whether one is on the other: the model says so, or it was put there. Two fixed things only touch: a landing above a ceiling lamp. */
export const isOn = (one: Standing, base: Standing) =>
  one.supportedBy === base.id
    ? standsOn(one.pose, base.pose, base.size)
    : (one.movable || base.movable) &&
      !one.modules.length &&
      !base.modules.length &&
      restsOn(one.pose, base.pose, base.size);
/** What goes with an object when it moves: what stands on it, and what stands on that. */
export function followersOf(id: string, all: Standing[]): Standing[] {
  const known = new Map(all.map((s) => [s.id, s])),
    found = [id];
  for (const base of found) {
    const b = known.get(base);
    if (!b) continue;
    for (const s of all) if (!found.includes(s.id) && isOn(s, b)) found.push(s.id);
  }
  return found.slice(1).map((f) => known.get(f)!);
}

/** The house as it would be with an object, and what stands on it, in another place. */
export function rearranged(a: Arrangement, moving: Standing, followers: Standing[], to: Pose): Arrangement {
  const next = new Map([moving, ...followers].map((s) => [s.id, carried(s.pose, moving.pose, to)])),
    drawn = new Set(a.plates.map((p) => p.id)),
    before = new Map(a.moved.map((m) => [m.id, m.from])),
    all = [moving, ...followers];
  return {
    gone: a.gone,
    hidden: a.hidden,
    relight: a.relight,
    plates: a.plates.map((p) => ({ ...p, pose: next.get(p.id) ?? p.pose })),
    moved: [
      ...a.moved.filter((m) => !next.has(m.id)),
      ...all.flatMap((s) => {
        const from = before.get(s.id) ?? s.pose,
          pose = next.get(s.id)!;
        return drawn.has(s.id) || samePose(from, pose) ? [] : [{ id: s.id, from, to: pose }];
      }),
    ],
  };
}
