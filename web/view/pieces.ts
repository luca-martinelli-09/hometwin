import type { Pose } from "../../shared/placement.ts";
import { handAngle } from "../lib/clock.ts";
import { toScene } from "../lib/geometry.ts";
import type { LevelMesh } from "./levelMesh.ts";
import { SEE_THROUGH_FLAG } from "./materials.ts";

/** Where a piece of the model goes; "gone" when it is not to be seen. */
export type Motion = { from: Pose; to: Pose } | "gone";
type Point = [number, number, number];

/** The same turn and shift for a point of the scene, in metres. */
export function movePoint([x, y, z]: Point, { from, to }: Exclude<Motion, "gone">): Point {
  const [fx, fy, fz] = toScene(from.x, from.y, from.z),
    [tx, ty, tz] = toScene(to.x, to.y, to.z),
    [dx, dz] = turned(x - fx, z - fz, to.rotation - from.rotation);
  return [tx + dx, y - fy + ty, tz + dz];
}
/** Anticlockwise on the plan, where y goes up and z of the scene down. */
function turned(x: number, z: number, degrees: number): [number, number] {
  const a = (degrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [x * c + z * s, z * c - x * s];
}

/** Clockwise for who sees the axis come towards them. */
function clockwise(v: Point, [x, y, z]: Point, degrees: number): Point {
  const a = (-degrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    along = (v[0] * x + v[1] * y + v[2] * z) * (1 - c);
  return [
    v[0] * c + (y * v[2] - z * v[1]) * s + x * along,
    v[1] * c + (z * v[0] - x * v[2]) * s + y * along,
    v[2] * c + (x * v[1] - y * v[0]) * s + z * along,
  ];
}

interface Original {
  start: number;
  positions: Int16Array;
  normals: Int8Array;
  anchors: Float32Array;
}
/** Moves pieces of a level, takes them away and lets one see through them, by writing their vertices again, always from the original ones. */
export function createPieces(mesh: LevelMesh) {
  const originals = new Map<string, Original[]>(),
    applied = new Map<string, { motion: Motion | undefined; seeThrough: boolean }>(),
    { pieces, scale, center } = mesh.file,
    { position, normal, anchor } = mesh.shape;

  const originalOf = (id: string) => {
    let kept = originals.get(id);
    if (!kept) {
      kept = pieces[id]!.map(([start, n]) => ({
        start,
        positions: position.array.slice(start * 3, (start + n) * 3) as Int16Array,
        normals: normal.array.slice(start * 3, (start + n) * 3) as Int8Array,
        anchors: anchor.array.slice(start * 4, (start + n) * 4) as Float32Array,
      }));
      originals.set(id, kept);
    }
    return kept;
  };
  const inFile = (metres: Point) => metres.map((v, i) => (v - center[i]!) / scale) as Point;
  const inScene = (a: ArrayLike<number>, i: number, unit: number) =>
    [0, 1, 2].map((j) => (a[i + j]! / unit) * scale + center[j]!) as Point;

  function write(o: Original, motion: Motion | undefined, seeThrough: boolean) {
    const n = o.positions.length / 3,
      P = o.positions.slice(),
      N = o.normals.slice(),
      A = o.anchors.slice();
    if (seeThrough) for (let i = 3; i < A.length; i += 4) A[i]! += SEE_THROUGH_FLAG;
    if (motion === "gone") for (let i = 0; i < P.length; i++) P[i] = P[i % 3]!;
    else if (motion) {
      const isIn = (point: Point) => point.every((v) => Math.abs(v) <= 1),
        degrees = motion.to.rotation - motion.from.rotation;
      for (let i = 0; i < n; i++) {
        const p = inFile(movePoint(inScene(o.positions, i * 3, 32767), motion));
        // a balcony chair in the garden: the level of the balcony does not reach there
        if (!isIn(p)) return write(o, "gone", false);
        const a = inFile(movePoint(inScene(o.anchors, i * 4, 1), motion)),
          [nx, nz] = turned(N[i * 3]!, N[i * 3 + 2]!, degrees);
        for (let j = 0; j < 3; j++) {
          P[i * 3 + j] = Math.round(p[j]! * 32767);
          A[i * 4 + j] = a[j]!;
        }
        N[i * 3] = Math.round(nx);
        N[i * 3 + 2] = Math.round(nz);
      }
    }
    for (const [attribute, values, size] of [
      [position, P, 3],
      [normal, N, 3],
      [anchor, A, 4],
    ] as const) {
      attribute.array.set(values, o.start * size);
      attribute.addUpdateRange(o.start * size, values.length);
      attribute.needsUpdate = true;
    }
  }

  const hands = (mesh.file.hands ?? []).map((hand) => ({
    ...hand,
    atTwelve: originalOf(hand.element).find((o) => o.start === hand.vertices[0])!,
  }));
  /** Turns the hands of the clocks: their original is where they are at this hour. minutes: from midnight. */
  function setClock(minutes: number) {
    for (const { element, moves, atTwelve, pivot, axis } of hands) {
      const angle = handAngle(moves, minutes),
        positions = atTwelve.positions.slice(),
        normals = atTwelve.normals.slice();
      for (let i = 0; i < positions.length; i += 3) {
        const from = inScene(atTwelve.positions, i, 32767).map((v, j) => v - pivot[j]!) as Point,
          turned = clockwise(from, axis, angle).map((v, j) => v + pivot[j]!) as Point,
          normal = [0, 1, 2].map((j) => atTwelve.normals[i + j]!) as Point;
        positions.set(
          inFile(turned).map((v) => Math.round(v * 32767)),
          i,
        );
        normals.set(clockwise(normal, axis, angle).map(Math.round), i);
      }
      const now = { ...atTwelve, positions, normals },
        state = applied.get(element);
      originals.set(
        element,
        originalOf(element).map((o) => (o.start === now.start ? now : o)),
      );
      write(now, state?.motion, state?.seeThrough ?? false);
    }
  }

  /** What is not in the list goes back to its place. */
  function arrange(motions: ReadonlyMap<string, Motion>, seenThrough: ReadonlySet<string>) {
    for (const id of new Set([...applied.keys(), ...motions.keys(), ...seenThrough])) {
      const next = { motion: motions.get(id), seeThrough: seenThrough.has(id) },
        isAsMade = !next.motion && !next.seeThrough;
      if (!pieces[id] || JSON.stringify(applied.get(id)) === JSON.stringify(isAsMade ? undefined : next)) continue;
      for (const o of originalOf(id)) write(o, next.motion, next.seeThrough);
      if (isAsMade) applied.delete(id);
      else applied.set(id, next);
    }
  }
  return {
    arrange,
    setClock,
    /** Where a point that belongs to a piece is now. */
    follow(id: string, point: Point): Point {
      const motion = applied.get(id)?.motion;
      return motion && motion !== "gone" ? movePoint(point, motion) : point;
    },
  };
}
export type Pieces = ReturnType<typeof createPieces>;
