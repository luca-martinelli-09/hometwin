import type { Pose, Size } from "../../shared/placement.ts";

export type Point = [number, number];

/** House plan (cm, z upwards) -> scene (m, y upwards). */
export const toScene = (x: number, y: number, z: number): [number, number, number] => [x / 100, z / 100, -y / 100];

export function contains([x, y]: Point, polygon: Point[]) {
  let inside = false;
  polygon.forEach(([ax, ay], i) => {
    const [bx, by] = polygon.at(i - 1)!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  });
  return inside;
}

export function centroid(polygon: Point[]): Point {
  let area = 0,
    x = 0,
    y = 0;
  polygon.forEach(([x0, y0], i) => {
    const [x1, y1] = polygon[(i + 1) % polygon.length]!,
      k = x0 * y1 - x1 * y0;
    area += k;
    x += (x0 + x1) * k;
    y += (y0 + y1) * k;
  });
  return [x / (3 * area), y / (3 * area)];
}

/** Where the box of an object is met coming from that direction of the scene; just outside it, or the object would hide itself. */
export function faceTowards({ x, y, z, rotation }: Pose, [width, depth, height]: Size, eye: readonly number[]) {
  const n = Math.hypot(...eye),
    [dx, dy, dz] = [eye[0]! / n, -eye[2]! / n, eye[1]! / n],
    a = (rotation * Math.PI) / 180,
    along = Math.abs(dx * Math.cos(a) + dy * Math.sin(a)),
    away = Math.abs(dy * Math.cos(a) - dx * Math.sin(a)),
    k = 2 + Math.min(width / 2 / along, depth / 2 / away, height / 2 / Math.abs(dz));
  return toScene(x + dx * k, y + dy * k, z + height / 2 + dz * k);
}

/** Centimetres: thinner than this, from behind there is nothing to see. */
const FLAT = 5;
/** Whether from behind a wall cut at this height the middle of what stands against it cannot be seen, looking down so steeply. */
export const isHiddenByWall = (gap: number, middle: number, wall: number, steepness: number) =>
  gap < FLAT || wall - middle > gap * steepness;
/** How much to go around, in radians, to have in front what is on a wall turned by so many degrees; 0 when it is already seen well. */
export function turnToFront(eye: number, rotation: number): number {
  const front = (rotation * Math.PI) / 180,
    off = Math.atan2(Math.sin(eye - front), Math.cos(eye - front));
  return Math.abs(off) <= Math.PI / 3 ? 0 : (Math.sign(off) * Math.PI) / 4 - off;
}
