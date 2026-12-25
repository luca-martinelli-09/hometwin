import { expect, test } from "vitest";
import type { Pose, Size, WallLine } from "../shared/placement.ts";
import { carried, footprint, fromWall, poseOf, samePose, settle, standsOn } from "../shared/placement.ts";

// a room of 400 x 300, floor at 155: each wall from its left corner seen from inside
const south: WallLine = { id: "south", x0: 400, y0: 0, x1: 0, y1: 0 },
  east: WallLine = { id: "east", x0: 400, y0: 300, x1: 400, y1: 0 },
  north: WallLine = { id: "north", x0: 0, y0: 300, x1: 400, y1: 300 },
  walls = [south, east, north],
  desk: Size = [120, 60, 75];

test("a wall placement becomes a point on the plan, inside the room", () => {
  expect(poseOf({ kind: "wall", wall: "south", s: 50, z: 10, offset: 5 }, desk, 155, south)).toEqual({
    x: 400 - 50 - 60,
    y: 5 + 30,
    z: 165,
    rotation: 180,
  });
  const e = poseOf({ kind: "wall", wall: "east", s: 0, z: 0, offset: 0 }, desk, 155, east);
  expect([e.x, e.y, e.rotation].map(Math.round)).toEqual([370, 240, 270]);
});

test("what stands parallel to a wall is measured from it, and comes back the same", () => {
  for (const w of walls) {
    const p = { kind: "wall" as const, wall: w.id, s: 42.5, z: 3, offset: 13 },
      back = settle(poseOf(p, desk, 155, w), desk, 155, walls);
    expect(back).toMatchObject({ kind: "wall", wall: w.id });
    for (const k of ["s", "z", "offset"] as const) expect((back as typeof p)[k]).toBeCloseTo(p[k], 6);
  }
});

test("what is turned stays free, and so does what is beyond the wall", () => {
  const turned: Pose = { x: 200, y: 150, z: 155, rotation: 30 };
  expect(settle(turned, desk, 155, walls)).toEqual({ kind: "free", x: 200, y: 150, z: 0, rotation: 30 });
  expect(settle({ ...turned, y: -60, rotation: 180 }, desk, 155, walls).kind).toBe("free");
  expect(settle({ ...turned, x: 900, rotation: 180 }, desk, 155, walls).kind).toBe("free");
});

test("what stands on something follows it, turning around its centre", () => {
  const from: Pose = { x: 100, y: 100, z: 0, rotation: 0 },
    to: Pose = { x: 200, y: 50, z: 10, rotation: 90 },
    p = carried({ x: 130, y: 100, z: 75, rotation: 10 }, from, to);
  expect(p.x).toBeCloseTo(200);
  expect(p.y).toBeCloseTo(80);
  expect(p).toMatchObject({ z: 85, rotation: 100 });
  expect(samePose(carried(p, to, from), { x: 130, y: 100, z: 75, rotation: 10 })).toBe(true);
  expect(standsOn({ x: 130, y: 100, z: 75, rotation: 10 }, from, desk)).toBe(true);
  expect(standsOn({ x: 100, y: 140, z: 75, rotation: 0 }, from, desk)).toBe(false);
});

test("a full turn is the same place", () => {
  const p: Pose = { x: 1, y: 2, z: 3, rotation: 0 };
  expect(samePose(p, { ...p, rotation: 359.99 })).toBe(true);
  expect(samePose(p, { ...p, x: 1.2 })).toBe(false);
});

test("the footprint and the distance from a chosen wall", () => {
  expect(footprint({ x: 100, y: 100, z: 0, rotation: 90 }, desk).map((c) => c.map(Math.round))).toEqual([
    [130, 40],
    [130, 160],
    [70, 160],
    [70, 40],
  ]);
  expect(fromWall({ x: 200, y: 200, z: 155, rotation: 0 }, desk, 155, north)).toMatchObject({
    s: 140,
    offset: 70,
    z: 0,
  });
});
