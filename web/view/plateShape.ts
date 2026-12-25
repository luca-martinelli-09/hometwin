import type { ModuleKind } from "../../shared/edits.ts";
import type { Size } from "../../shared/placement.ts";

/** Along the wall, up, away from it: centimetres from the lower left corner of the plate. */
type Point = [number, number, number];
export interface PlateShape {
  points: number[];
  normals: number[];
  colors: number[];
}
const EDGE = "#a58a5c",
  PLATE = "#33261f",
  MODULE = "#e9e6df",
  HOLE = "#0c0c0c",
  METAL = "#b9b2a2",
  MODULE_WIDTH = 2.4,
  GAP = 0.15;

const rgb = (hex: string, tint = 1) => [1, 3, 5].map((i) => (Number.parseInt(hex.slice(i, i + 2), 16) / 255) * tint);

/** A wall plate as the generator draws it (generator/shapes.py, plate), only with straight edges. */
export function plateShape([width, , height]: Size, kinds: ModuleKind[]): PlateShape {
  const shape: PlateShape = { points: [], normals: [], colors: [] };
  function face(corners: Point[], normal: Point, color: number[]) {
    for (let i = 1; i < corners.length - 1; i++)
      for (const p of [corners[0]!, corners[i]!, corners[i + 1]!]) {
        shape.points.push(...p);
        shape.normals.push(...normal);
        shape.colors.push(...color);
      }
  }
  /** An outline, seen from the front, raised from one distance of the wall to another. */
  function raised(outline: [number, number][], from: number, to: number, color: number[]) {
    face(
      outline.map(([a, h]): Point => [a, h, to]),
      [0, 0, 1],
      color,
    );
    outline.forEach(([a, h], i) => {
      const [b, k] = outline[(i + 1) % outline.length]!,
        l = Math.hypot(b - a, k - h) || 1;
      face(
        [
          [a, h, from],
          [b, k, from],
          [b, k, to],
          [a, h, to],
        ],
        [(k - h) / l, (a - b) / l, 0],
        color,
      );
    });
  }
  const box = (a0: number, h0: number, a1: number, h1: number, from: number, to: number, color: number[]) =>
    raised(
      [
        [a0, h0],
        [a1, h0],
        [a1, h1],
        [a0, h1],
      ],
      from,
      to,
      color,
    );
  const round = (a: number, h: number, r: number, from: number, to: number, color: number[]) =>
    raised(
      Array.from({ length: 12 }, (_, i): [number, number] => [
        a + r * Math.cos((i * Math.PI) / 6),
        h + r * Math.sin((i * Math.PI) / 6),
      ]),
      from,
      to,
      color,
    );

  box(0, 0, width, height, 0, 0.5, rgb(EDGE));
  box(width * 0.025, height * 0.04, width * 0.975, height * 0.96, 0.5, 0.8, rgb(PLATE));
  const tall = Math.min(4.5, height * 0.62),
    left = (width - MODULE_WIDTH * kinds.length) / 2,
    low = (height - tall) / 2,
    middle = height / 2;
  kinds.forEach((kind, i) => {
    const a0 = left + i * MODULE_WIDTH + GAP,
      a1 = left + (i + 1) * MODULE_WIDTH - GAP,
      a = (a0 + a1) / 2;
    if (kind === "phone") {
      round(a, middle, MODULE_WIDTH / 2 - GAP, 0.8, 1.6, rgb(PLATE, 0.97));
      return;
    }
    box(a0, low, a1, low + tall, 0.7, kind === "key" ? 1.35 : 1.2, kind === "blank" ? rgb(PLATE, 0.92) : rgb(MODULE));
    if (kind === "key") box(a0 + GAP, middle, a1 - GAP, low + tall - 0.2, 1.2, 1.55, rgb(MODULE, 0.95));
    if (kind === "socket") for (const h of [-1.05, 0, 1.05]) round(a, middle + h, 0.28, 1.2, 1.24, rgb(HOLE));
    if (kind === "tv") round(a, middle, 0.5, 1.2, 1.9, rgb(METAL));
  });
  return shape;
}
