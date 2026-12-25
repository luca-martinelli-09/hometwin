import * as THREE from "three";
import { expect, test } from "vitest";
import type { Pose } from "../shared/placement.ts";
import { handAngle } from "../web/lib/clock.ts";
import type { LevelMesh } from "../web/view/levelMesh.ts";
import { createPieces } from "../web/view/pieces.ts";

const at = (hours: number, minutes = 0) => hours * 60 + minutes;

test("the hands turn as on a real clock", () => {
  expect(handAngle("hour", at(3))).toBe(90);
  expect(handAngle("minute", at(3))).toBe(0);
  // at half past three the hour hand is halfway to the four
  expect(handAngle("hour", at(15, 30))).toBe(105);
  expect(handAngle("minute", at(15, 30))).toBe(180);
  expect(handAngle("hour", at(0))).toBe(0);
  expect(handAngle("hour", at(21))).toBe(270);
});

/** A clock whose centre is 1 m up, looking towards +z: a vertex of the case, then the middle and the tip of the two hands, 10 and 20 cm long. */
function clockMesh(withHands = true) {
  const whole = (metres: number[]) => metres.map((v) => Math.round((v / 2) * 32767));
  const points = [
    [0, 1.3, 0],
    [0, 1, 0],
    [0, 1.1, 0],
    [0, 1, 0],
    [0, 1.2, 0],
  ];
  const hand = (moves: "hour" | "minute", start: number) => ({
    element: "clock",
    moves,
    vertices: [start, 2],
    pivot: [0, 1, 0],
    axis: [0, 0, 1],
  });
  const position = new THREE.BufferAttribute(new Int16Array(points.flatMap(whole)), 3, true);
  return {
    file: {
      center: [0, 0, 0],
      scale: 2,
      pieces: {
        clock: [
          [0, 1],
          [1, 2],
          [3, 2],
        ],
      },
      ...(withHands && { hands: [hand("hour", 1), hand("minute", 3)] }),
    },
    shape: {
      position,
      normal: new THREE.BufferAttribute(new Int8Array(points.flatMap(() => [0, 0, 127])), 3, true),
      anchor: new THREE.BufferAttribute(new Float32Array(points.length * 4), 4),
    },
  } as unknown as LevelMesh;
}
const pointOf = (mesh: LevelMesh, vertex: number) =>
  Array.from(mesh.shape.position.array.slice(vertex * 3, vertex * 3 + 3), (v) => Number(((v / 32767) * 2).toFixed(2)));
const [CASE, MIDDLE, HOUR, MINUTE] = [0, 1, 2, 4];

test("three o'clock points to the right of who looks at the dial, and the case stays still", () => {
  const mesh = clockMesh(),
    pieces = createPieces(mesh);
  pieces.setClock(at(3));
  expect(pointOf(mesh, HOUR)).toEqual([0.1, 1, 0]);
  expect(pointOf(mesh, MINUTE)).toEqual([0, 1.2, 0]);
  expect(pointOf(mesh, CASE)).toEqual([0, 1.3, 0]);
  // each time from twelve o'clock, not from where the hand was
  pieces.setClock(at(9, 30));
  expect(pointOf(mesh, MINUTE)).toEqual([0, 0.8, 0]);
  pieces.setClock(at(0));
  expect(pointOf(mesh, HOUR)).toEqual([0, 1.1, 0]);
});

test("a clock that was moved keeps telling the time, and so does one back in its place", () => {
  const mesh = clockMesh(),
    pieces = createPieces(mesh),
    from: Pose = { x: 0, y: 0, z: 0, rotation: 0 },
    // turned a quarter: what was towards +x is now towards -z
    to: Pose = { x: 100, y: 0, z: 0, rotation: 90 };
  pieces.setClock(at(3));
  pieces.arrange(new Map([["clock", { from, to }]]), new Set());
  expect(pointOf(mesh, HOUR)).toEqual([1, 1, -0.1]);
  pieces.setClock(at(9));
  expect(pointOf(mesh, HOUR)).toEqual([1, 1, 0.1]);
  pieces.arrange(new Map(), new Set());
  expect(pointOf(mesh, HOUR)).toEqual([-0.1, 1, 0]);
});

test("a clock that was taken away does not come back at the next minute", () => {
  const mesh = clockMesh(),
    pieces = createPieces(mesh);
  pieces.setClock(at(3));
  pieces.arrange(new Map([["clock", "gone" as const]]), new Set());
  pieces.setClock(at(3, 1));
  // the two ends of the hand in one point: nothing is drawn
  expect(pointOf(mesh, HOUR)).toEqual(pointOf(mesh, MIDDLE));
});

test("a house made before the clocks had hands still opens", () => {
  const mesh = clockMesh(false);
  expect(() => createPieces(mesh).setClock(at(3))).not.toThrow();
  expect(pointOf(mesh, HOUR)).toEqual([0, 1.1, 0]);
});
