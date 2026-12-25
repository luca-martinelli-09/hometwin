import type { Placement } from "./housePackage.ts";

/** Where an object really is: centre of its footprint on the house plan, height of its base, degrees. Centimetres. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  rotation: number;
}
/** Width along the wall, depth away from it, height. */
export type Size = [width: number, depth: number, height: number];
/** From the left corner of the stretch, seen from inside the room, to the right one. */
export interface WallLine {
  id: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const lengthOf = (w: WallLine) => Math.hypot(w.x1 - w.x0, w.y1 - w.y0);
const direction = (w: WallLine) => {
  const l = lengthOf(w) || 1;
  return [(w.x1 - w.x0) / l, (w.y1 - w.y0) / l] as const;
};
const turn = (degrees: number) => ((degrees % 360) + 360) % 360;
/** Degrees between two directions, 0-180. */
const between = (a: number, b: number) => Math.abs(turn(a - b + 180) - 180);

/** floor: height of the room's floor. wall: the one the placement is measured from. */
export function poseOf(p: Placement, [width, depth]: Size, floor: number, wall?: WallLine): Pose {
  if (p.kind === "free") return { x: p.x, y: p.y, z: floor + p.z, rotation: turn(p.rotation) };
  const [ux, uy] = direction(wall!),
    along = p.s + width / 2,
    away = p.offset + depth / 2;
  return {
    x: wall!.x0 + ux * along + uy * away,
    y: wall!.y0 + uy * along - ux * away,
    z: floor + p.z,
    rotation: turn((Math.atan2(uy, ux) * 180) / Math.PI),
  };
}

/** The same place measured from one wall, whatever way the object is turned. */
export function fromWall(pose: Pose, [width, depth]: Size, floor: number, wall: WallLine) {
  const [ux, uy] = direction(wall),
    x = pose.x - wall.x0,
    y = pose.y - wall.y0;
  return {
    kind: "wall" as const,
    wall: wall.id,
    s: x * ux + y * uy - width / 2,
    z: pose.z - floor,
    offset: x * uy - y * ux - depth / 2,
  };
}

/** Measured from the wall behind it when it stands parallel to one, as with a tape measure; otherwise from the plan of the house. */
export function settle(pose: Pose, size: Size, floor: number, walls: WallLine[]): Placement {
  const behind = walls
    .filter((w) => {
      const [ux, uy] = direction(w);
      return between(pose.rotation, (Math.atan2(uy, ux) * 180) / Math.PI) < 0.1;
    })
    .map((w) => ({ p: fromWall(pose, size, floor, w), length: lengthOf(w) }))
    .filter(({ p, length }) => p.offset > -1 && p.s + size[0] / 2 >= 0 && p.s + size[0] / 2 <= length)
    .sort((a, b) => a.p.offset - b.p.offset)[0];
  return behind?.p ?? { kind: "free", x: pose.x, y: pose.y, z: pose.z - floor, rotation: pose.rotation };
}

/** Where something ends up when what it stands on goes from one place to another. */
export function carried(pose: Pose, from: Pose, to: Pose): Pose {
  const angle = ((to.rotation - from.rotation) * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle),
    x = pose.x - from.x,
    y = pose.y - from.y;
  return {
    x: to.x + x * c - y * s,
    y: to.y + x * s + y * c,
    z: pose.z + to.z - from.z,
    rotation: turn(pose.rotation + to.rotation - from.rotation),
  };
}

export const samePose = (a: Pose, b: Pose) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.05 && between(a.rotation, b.rotation) < 0.05;

/** Corners of the footprint. */
export function footprint({ x, y, rotation }: Pose, [width, depth]: Size): [number, number][] {
  const a = (rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [
    [-width / 2, -depth / 2],
    [width / 2, -depth / 2],
    [width / 2, depth / 2],
    [-width / 2, depth / 2],
  ].map(([u, v]) => [x + u! * c - v! * s, y + u! * s + v! * c]);
}
/** Its centre is over that furniture, whatever its height. */
export const standsOn = (pose: Pose, base: Pose, size: Size) => {
  const { x, y } = carried(pose, base, { x: 0, y: 0, z: 0, rotation: 0 });
  return Math.abs(x) <= size[0] / 2 && Math.abs(y) <= size[1] / 2;
};
/** It stands at the top of that furniture. The box of a worktop with an edge is a little higher than the worktop. */
export const restsOn = (pose: Pose, base: Pose, size: Size) => {
  const height = pose.z - base.z;
  return height > 5 && height > size[2] - 6 && height < size[2] + 2 && standsOn(pose, base, size);
};
