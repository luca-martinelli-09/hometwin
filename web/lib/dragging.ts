import type { Item, Wall } from "../../shared/edits.ts";
import type { Placement } from "../../shared/housePackage.ts";
import type { Pose, Size } from "../../shared/placement.ts";
import { footprint, fromWall, lengthOf, poseOf, restsOn, settle, standsOn } from "../../shared/placement.ts";
import type { Point } from "./geometry.ts";
import { contains } from "./geometry.ts";

/** A room, or the outdoors: outline null, no walls, floor at zero. */
export interface Room {
  floor: number;
  height: number;
  outline: Point[] | null;
  walls: Wall[];
}
export const OUTDOORS: Room = { floor: 0, height: 10_000, outline: null, walls: [] };
/** An object that has a size and a place, with where it really is. */
export interface Placed extends Item {
  size: Size;
  placement: Placement;
  pose: Pose;
  /** Where the model has it. */
  homePose: Pose | null;
}

/** Centimetres, z upwards. */
interface Ray {
  from: readonly [number, number, number];
  towards: readonly [number, number, number];
}
const STEP = 0.5,
  /** Closer than this to a wall, it leans on it. */
  MAGNET = 3,
  /** Pushed into a wall by no more than this, it comes back out. */
  PUSH = 60,
  /** Nothing is put down on top of a wardrobe. */
  HIGHEST_TOP = 130;

const round = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(2));
/** To the half centimetre while dragging, to the millimetre when it is typed. */
export const rounded = (p: Placement, step = 0.1): Placement =>
  p.kind === "wall"
    ? { ...p, s: round(p.s, step), z: round(p.z, step), offset: round(p.offset, step) }
    : { ...p, x: round(p.x, step), y: round(p.y, step), z: round(p.z, step), rotation: round(p.rotation, 0.1) };

export const poseIn = (room: Room, placement: Placement, size: Size): Pose =>
  poseOf(
    placement,
    size,
    room.floor,
    room.walls.find((w) => placement.kind === "wall" && w.id === placement.wall),
  );
export const straightWalls = (room: Room) => room.walls.filter((w) => !w.curved);

/** Out of the walls, and against the ones that are near. */
function lean(pose: Pose, size: Size, room: Room): Pose {
  let next = pose;
  for (const w of straightWalls(room)) {
    const length = lengthOf(w),
      ux = (w.x1 - w.x0) / length,
      uy = (w.y1 - w.y0) / length,
      corners = footprint(next, size).map(([x, y]) => [
        (x - w.x0) * ux + (y - w.y0) * uy,
        (x - w.x0) * uy - (y - w.y0) * ux,
      ]),
      along = corners.map((c) => c[0]!),
      away = Math.min(...corners.map((c) => c[1]!)),
      beside = Math.min(length, Math.max(...along)) - Math.max(0, Math.min(...along)) > 1;
    if (beside && away < MAGNET && away > -PUSH) next = { ...next, x: next.x - uy * away, y: next.y + ux * away };
  }
  return next;
}

/** Every object that is in the house now, with its real place. */
export function placed(items: Item[], roomOf: (space: string | null) => Room): Placed[] {
  return items.flatMap((i) => {
    if (i.removed || !i.size || !i.placement) return [];
    const { size, placement } = i,
      room = roomOf(i.space);
    return [
      { ...i, size, placement, pose: poseIn(room, placement, size), homePose: i.home && poseIn(room, i.home, size) },
    ];
  });
}

/** Height of what is under the object: the floor, or the top of the furniture there. */
export function restingHeight(item: Placed, pose: Pose, room: Room, others: Placed[]): number {
  const home = item.homePose,
    supports = others.filter(
      (o) => o.id === item.supportedBy || (home && o.homePose && restsOn(home, o.homePose, o.size)),
    );
  if (!item.supportedBy && !supports.length) return item.pose.z; // on the floor, or hanging: it keeps its height
  // the box of a desk with a shelf is higher than its top: the model knows how high things stand on it
  const still = supports.find((o) => o.homePose && standsOn(pose, o.pose, o.size));
  if (home && still) return home.z + still.pose.z - still.homePose!.z;
  const tops = others
    .filter((o) => standsOn(pose, o.pose, o.size))
    .map((o) => o.pose.z + o.size[2])
    .filter((top) => top - room.floor <= HIGHEST_TOP);
  return Math.max(room.floor, ...tops);
}

/** Whether a line of sight passes through the box of the object, or so near that a finger meant it. angle: how wide a finger is from there, in radians. */
export function isNear({ pose, size }: Placed, { from, towards }: Ray, angle: number) {
  const a = (pose.rotation * Math.PI) / 180,
    onAxes = (x: number, y: number, z: number) =>
      [x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a), z] as const,
    eye = onAxes(from[0] - pose.x, from[1] - pose.y, from[2] - pose.z - size[2] / 2),
    way = onAxes(...towards),
    least = Math.hypot(...eye) * angle;
  let near = 0,
    far = Number.POSITIVE_INFINITY;
  for (const i of [0, 1, 2] as const) {
    const half = Math.max(size[i] / 2, least),
      ends = [(-half - eye[i]) / (way[i] || 1e-9), (half - eye[i]) / (way[i] || 1e-9)];
    near = Math.max(near, Math.min(...ends));
    far = Math.min(far, Math.max(...ends));
  }
  return near <= far;
}

const isInside = (pose: Pose, room: Room) => !room.outline || contains([pose.x, pose.y], room.outline);

/** Furniture slides on the floor under the finger. others: what does not move with it. */
export function takeFurniture(item: Placed, room: Room, others: Placed[]) {
  const start = item.pose,
    height = start.z + item.size[2] / 2;
  const onPlane = ({ from, towards }: Ray): Point | null => {
    if (towards[2] > -0.05) return null; // it looks up, or almost flat
    const t = (height - from[2]) / towards[2];
    return [from[0] + towards[0] * t, from[1] + towards[1] * t];
  };
  return (first: Ray) => {
    const taken = onPlane(first);
    return (now: Ray): Pose | null => {
      const at = onPlane(now);
      if (!taken || !at) return null;
      const free = { ...start, x: start.x + at[0] - taken[0], y: start.y + at[1] - taken[1] },
        leaning = lean(free, item.size, room);
      if (!isInside(leaning, room)) return null;
      const placed = settle(
        { ...leaning, z: restingHeight(item, leaning, room, others) },
        item.size,
        room.floor,
        straightWalls(room),
      );
      return poseIn(room, rounded(placed, STEP), item.size);
    };
  };
}

/** A wall plate slides on the walls that face who looks. */
export function takePlate(item: Placed, room: Room) {
  const [width, , height] = item.size,
    offset = item.placement.kind === "wall" ? item.placement.offset : 0;
  /** Where the line of sight meets a wall: distance from the eye, along the wall, above the floor. */
  const onWall = ({ from, towards }: Ray, w: Wall) => {
    const length = lengthOf(w),
      ux = (w.x1 - w.x0) / length,
      uy = (w.y1 - w.y0) / length,
      towardsWall = towards[0] * uy - towards[1] * ux;
    if (towardsWall > -0.02) return null; // seen from behind, or almost along it
    const t = ((w.x0 - from[0]) * uy - (w.y0 - from[1]) * ux) / towardsWall,
      s = (from[0] + towards[0] * t - w.x0) * ux + (from[1] + towards[1] * t - w.y0) * uy,
      z = from[2] + towards[2] * t - room.floor;
    return t > 0 ? { w, t, s, z, length } : null;
  };
  /** null: it is seen from behind its wall. */
  return (first: Ray) => {
    const { placement } = item,
      own = room.walls.find((w) => placement.kind === "wall" && w.id === placement.wall),
      taken = own && onWall(first, own),
      held =
        taken && placement.kind === "wall"
          ? { s: placement.s - taken.s, z: placement.z - taken.z }
          : { s: -width / 2, z: -height / 2 };
    if (own && !taken) return null;
    return (now: Ray): Pose | null => {
      const seen = straightWalls(room)
          .map((w) => onWall(now, w))
          .filter((h) => h !== null),
        hit = seen
          .filter((h) => h.s >= 0 && h.s <= h.length && h.z >= 0 && h.z <= room.height)
          .sort((a, b) => a.t - b.t)[0];
      if (!hit || hit.length < width) return null;
      const within = (v: number, highest: number) => Math.min(highest, Math.max(0, v));
      return poseIn(
        room,
        rounded(
          {
            kind: "wall",
            wall: hit.w.id,
            s: within(hit.s + held.s, hit.length - width),
            z: within(hit.z + held.z, room.height - height),
            offset,
          },
          STEP,
        ),
        item.size,
      );
    };
  };
}

/** What to save for a place: a plate stays on a wall, furniture is measured from the wall behind it. */
export function placementAt(item: Placed, pose: Pose, room: Room): Placement {
  if (item.modules.length && item.placement.kind === "wall") {
    const wall = straightWalls(room).find((w) => {
      const p = fromWall(pose, item.size, room.floor, w);
      return Math.abs(p.offset) < 5 && p.s > -1 && p.s + item.size[0] < lengthOf(w) + 1 && sameWay(pose, w);
    });
    if (wall) return rounded(fromWall(pose, item.size, room.floor, wall));
  }
  return rounded(settle(pose, item.size, room.floor, straightWalls(room)));
}
const sameWay = (pose: Pose, w: Wall) => {
  const a = (pose.rotation * Math.PI) / 180;
  return Math.cos(a) * (w.x1 - w.x0) + Math.sin(a) * (w.y1 - w.y0) > 0.99 * lengthOf(w);
};
