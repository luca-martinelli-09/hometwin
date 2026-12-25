import type { Placement } from "../../shared/housePackage.ts";
import type { Pose, Size } from "../../shared/placement.ts";
import { footprint, lengthOf } from "../../shared/placement.ts";
import type { Placed, Room } from "./dragging.ts";
import { poseIn, straightWalls } from "./dragging.ts";
import type { Point } from "./geometry.ts";
import { contains } from "./geometry.ts";

export interface Warnings {
  /** Ids of what it touches. */
  touches: string[];
  /** Ids of the doors it is in the way of. */
  doors: string[];
  leavesRoom: boolean;
}
export const isFine = (w: Warnings) => !w.touches.length && !w.doors.length && !w.leavesRoom;

const MARGIN = 1, // cm: the boxes are a little larger than what is inside them
  FLAT = 3, // carpets and strips: things stand on them
  DOOR_ROOM = 60,
  STEP = 20;

const extent = (points: Point[], [ax, ay]: Point) => {
  const k = points.map(([x, y]) => x * ax + y * ay);
  return [Math.min(...k), Math.max(...k)] as const;
};
const sides = (P: Point[]): Point[] =>
  P.slice(0, 2).map(([x, y], i) => {
    const [u, v] = P[i + 1]!,
      n = Math.hypot(u - x, v - y) || 1;
    return [(u - x) / n, (v - y) / n];
  });
/** Two rectangles on the plan. */
function overlap(A: Point[], B: Point[]) {
  return [...sides(A), ...sides(B)].every((axis) => {
    const [a0, a1] = extent(A, axis),
      [b0, b1] = extent(B, axis);
    return Math.min(a1, b1) - Math.max(a0, b0) > MARGIN;
  });
}
interface Box {
  plan: Point[];
  low: number;
  high: number;
}
const boxOf = (pose: Pose, size: Size): Box => ({
  plan: footprint(pose, size),
  low: pose.z,
  high: pose.z + size[2],
});
const touching = (a: Box, b: Box) =>
  Math.min(a.high, b.high) - Math.max(a.low, b.low) > MARGIN && overlap(a.plan, b.plan);

function leaves(high: number, size: Size, pose: Pose, { outline, floor, height }: Room) {
  if (!outline) return false;
  const smaller = footprint(pose, [Math.max(0.1, size[0] - 2 * MARGIN), Math.max(0.1, size[1] - 2 * MARGIN), size[2]]);
  return (
    high > floor + height + MARGIN ||
    smaller.some((p) => !contains(p, outline)) ||
    outline.some((p) => contains(p, smaller))
  );
}

/** What is not right with an object in that place. ignored: what moves with it, and what it stands on. */
export function warningsAt(item: Placed, pose: Pose, room: Room, others: Placed[], ignored: ReadonlySet<string>) {
  const at = (p: Pose, around: Placed[]): Warnings => {
    const box = boxOf(p, item.size),
      near = around.filter((o) => o.id !== item.id && !ignored.has(o.id) && o.id !== item.supportedBy),
      isRug = (size: Size, pose: Pose) => pose.z - room.floor + size[2] <= FLAT,
      flat = isRug(item.size, p);
    // what stands on something it touches says nothing more
    const idsOf = (list: Placed[]) =>
      list.filter((o) => !list.some((base) => base.id === o.supportedBy)).map((o) => o.id);
    return {
      touches: idsOf(
        near.filter(
          (o) => !flat && !isRug(o.size, o.pose) && o.ifcClass !== "IfcDoor" && touching(box, boxOf(o.pose, o.size)),
        ),
      ),
      doors: idsOf(
        near.filter(
          (o) =>
            !flat &&
            o.ifcClass === "IfcDoor" &&
            touching(box, boxOf(o.pose, [o.size[0], o.size[1] + 2 * DOOR_ROOM, o.size[2]])),
        ),
      ),
      leavesRoom: leaves(box.high, item.size, p, room),
    };
  };
  const now = at(pose, others);
  if (!item.homePose) return now;
  // the model has chairs under tables and doors against wardrobes: that is how the house is
  const before = at(
    item.homePose,
    others.flatMap((o) => (o.homePose ? [{ ...o, pose: o.homePose }] : [])),
  );
  return {
    touches: now.touches.filter((i) => !before.touches.includes(i)),
    doors: now.doors.filter((i) => !before.doors.includes(i)),
    leavesRoom: now.leavesRoom && !before.leavesRoom,
  };
}

/** A free stretch of wall for a new plate: on the longest wall, as near as possible to its middle. */
export function freeSpot(size: Size, height: number, room: Room, others: Placed[]): Placement | null {
  const walls = straightWalls(room)
    .filter((w) => lengthOf(w) >= size[0])
    .sort((a, b) => lengthOf(b) - lengthOf(a));
  const spots = walls.flatMap((w) => {
    const middle = Math.round((lengthOf(w) - size[0]) / 2);
    return Array.from(
      { length: Math.ceil(middle / STEP) * 2 + 1 },
      (_, i) => middle + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * STEP,
    )
      .filter((s) => s >= 0 && s + size[0] <= lengthOf(w))
      .map((s): Placement => ({ kind: "wall", wall: w.id, s, z: height, offset: 0 }));
  });
  const isClear = (p: Placement, taken: Size) => {
    const box = boxOf(poseIn(room, p, taken), taken);
    return !others.some((o) =>
      touching(box, boxOf(o.pose, o.ifcClass === "IfcDoor" ? [o.size[0], o.size[1] + 40, o.size[2]] : o.size)),
    );
  };
  // on a bare wall, or at least not behind something
  const bare: Size = [size[0], 30, room.height];
  return spots.find((p) => isClear({ ...p, z: 0 }, bare)) ?? spots.find((p) => isClear(p, size)) ?? spots[0] ?? null;
}
