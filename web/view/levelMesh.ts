import * as THREE from "three";
import type { Moves } from "../lib/clock.ts";
import { glassMaterial, seeThroughMaterial, solidMaterial, sunShadowMaterial } from "./materials.ts";

/** [offset in bytes, count] of a column in the binary file. */
type Column = [number, number];
type Ranges = [number, number][];
/** Hand of a clock, made at twelve o'clock. axis: from the dial towards who reads it. */
interface Hand {
  element: string;
  moves: Moves;
  /** One of the ranges of its element. */
  vertices: [start: number, count: number];
  pivot: [number, number, number];
  axis: [number, number, number];
}
/** What an object shows while it is on. */
export interface Effect {
  element: string;
  kind: "screen" | "fire";
  /** A box: its bottom left corner at the back for who looks at it, then where its width, its depth and its height end. */
  corners: [corner: Corner, right: Corner, out: Corner, up: Corner];
}
type Corner = [x: number, y: number, z: number];
/** model/level-N.json, written by generator/export_package.py. */
export interface LevelFile {
  vertices: number;
  center: [number, number, number];
  scale: number;
  positions: Column;
  normals: Column;
  colors: Column;
  anchors: Column;
  sky: Column;
  solid: Column;
  glass: Column;
  spaces: Record<string, Ranges>;
  /** Vertices of each element: used to move it. */
  pieces: Record<string, Ranges>;
  /** Not in the houses made before the clocks told the time. */
  hands?: Hand[];
  /** Not in the houses made before the fires burned. */
  effects?: Effect[];
  lights: Record<
    string,
    { start: number; weights: Column; max: number; point: [number, number, number]; bulb: Column }
  >;
  windows: Record<string, Column>;
}
export interface LampWeights {
  start: number;
  max: number;
  point: [number, number, number];
  weights: Uint8Array;
  bulb: Uint32Array;
}
export interface LevelMesh {
  file: LevelFile;
  group: THREE.Group;
  positions: Int16Array;
  solid: Uint32Array;
  glass: Uint32Array;
  /** Draws only the triangles that parts.ts gives it. */
  seeThrough: THREE.Mesh;
  /** What changes when a piece is moved. */
  shape: Record<"position" | "normal" | "anchor", THREE.BufferAttribute>;
  sky: Uint8Array;
  lightFrom: THREE.BufferAttribute;
  lightTo: THREE.BufferAttribute;
  lamps: Map<string, LampWeights>;
  windows: [space: string, vertices: Uint32Array][];
}

async function download(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
}

export async function loadLevel(version: string, level: number): Promise<LevelMesh> {
  const url = `/model/${version}/level-${level}`;
  const [file, buffer] = await Promise.all([
    download(`${url}.json`).then((r) => r.json() as Promise<LevelFile>),
    download(`${url}.bin`).then((r) => r.arrayBuffer()),
  ]);
  const u8 = ([at, n]: Column) => new Uint8Array(buffer, at, n),
    u32 = ([at, n]: Column) => new Uint32Array(buffer, at, n);
  const positions = new Int16Array(buffer, ...file.positions),
    solid = u32(file.solid),
    panes = u32(file.glass),
    sky = u8(file.sky),
    geometry = new THREE.BufferGeometry();
  geometry.setAttribute("color", new THREE.BufferAttribute(u8(file.colors), 3, true));
  geometry.setAttribute("sky", new THREE.BufferAttribute(sky, 1, true));
  // the anchor's x, y, z are in 32767ths like the position; its fourth value is a whole number
  const packed = new Int16Array(buffer, ...file.anchors),
    anchors = new Float32Array(packed.length);
  for (let i = 0; i < packed.length; i++) anchors[i] = i % 4 === 3 ? packed[i]! : packed[i]! / 32767; // Float32Array.from is 20 times slower
  const shape = {
    position: new THREE.BufferAttribute(positions, 3, true),
    normal: new THREE.BufferAttribute(new Int8Array(buffer, ...file.normals), 3, true),
    anchor: new THREE.BufferAttribute(anchors, 4),
  };
  for (const [name, a] of Object.entries(shape)) geometry.setAttribute(name, a);
  const lightColumn = (name: string) => {
    const a = new THREE.BufferAttribute(new Uint8Array(file.vertices * 4), 4, true).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const lightFrom = lightColumn("lightFrom"),
    lightTo = lightColumn("lightTo");
  const glass = new THREE.BufferGeometry(), // same vertices, other triangles
    through = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geometry.attributes)) {
    glass.setAttribute(name, a);
    through.setAttribute(name, a);
  }
  geometry.setIndex(new THREE.BufferAttribute(solid, 1));
  glass.setIndex(new THREE.BufferAttribute(panes, 1));

  const group = new THREE.Group(),
    solidMesh = new THREE.Mesh(geometry, solidMaterial),
    glassMesh = new THREE.Mesh(glass, glassMaterial),
    seeThrough = new THREE.Mesh(through, seeThroughMaterial);
  solidMesh.castShadow = solidMesh.receiveShadow = true;
  solidMesh.customDepthMaterial = sunShadowMaterial;
  glassMesh.renderOrder = 1;
  seeThrough.renderOrder = 2;
  seeThrough.visible = false;
  for (const m of [solidMesh, glassMesh, seeThrough]) {
    m.scale.setScalar(file.scale);
    m.position.set(...file.center);
    m.frustumCulled = false;
  }
  group.add(solidMesh, glassMesh, seeThrough);
  group.visible = false;
  return {
    file,
    group,
    positions,
    solid,
    glass: panes,
    seeThrough,
    shape,
    sky,
    lightFrom,
    lightTo,
    lamps: new Map(
      Object.entries(file.lights).map(([id, l]) => [
        id,
        { start: l.start, max: l.max, point: l.point, weights: u8(l.weights), bulb: u32(l.bulb) },
      ]),
    ),
    windows: Object.entries(file.windows).map(([space, w]) => [space, u32(w)]),
  };
}

/** Red, green, blue (linear) and lumens of a lamp that is on. */
export type LampLight = [number, number, number, number];
// brings the watts used while baking to the lumens of the lamps
const LUMENS_PER_UNIT = 2066;

export interface MixOptions {
  night: boolean;
  outside: boolean;
  space: string | null;
  spaceOf: ReadonlyMap<string, string | null>;
  full: number;
}

/** Adds up the lamps that are on into the vertices. fade: how far the previous change had got, 0-1. */
export function mixLights(
  mesh: LevelMesh,
  lights: ReadonlyMap<string, LampLight>,
  fade: number,
  { night, outside, space, spaceOf, full }: MixOptions,
) {
  const count = mesh.file.vertices,
    sum = new Float32Array(count * 3),
    to = mesh.lightTo.array as Uint8Array,
    from = mesh.lightFrom.array as Uint8Array;
  const strength = (night ? 1.6 : 0.7) * (outside ? 3 : 1); // from afar the outdoor lamps would get lost
  if (fade >= 1) from.set(to);
  else for (let i = 0; i < from.length; i++) from[i]! += (to[i]! - from[i]!) * fade;
  for (const [id, [r, g, b, lumen]] of lights) {
    const lamp = mesh.lamps.get(id);
    if (!lamp) continue;
    const { weights, bulb } = lamp,
      f = (lamp.max * lumen * strength) / LUMENS_PER_UNIT / 65025;
    for (let i = 0, j = lamp.start * 3; i < weights.length; i++, j += 3) {
      const w = weights[i]!;
      if (!w) continue;
      const q = w * w * f;
      sum[j]! += r * q;
      sum[j + 1]! += g * q;
      sum[j + 2]! += b * q;
    }
    for (const i of bulb) {
      sum[i * 3] = r * 3;
      sum[i * 3 + 1] = g * 3;
      sum[i * 3 + 2] = b * 3;
    }
  }
  for (const [room, vertices] of mesh.windows) {
    // from outside the windows light up with their room
    const c = [0, 0, 0];
    for (const [id, [r, g, b, lumen]] of lights)
      if (spaceOf.get(id) === room)
        [r, g, b].forEach((q, j) => {
          c[j]! += (q * lumen) / 900;
        });
    if (!c.some((q) => q > 0)) continue;
    const m = Math.max(1, ...c) / (night ? 1.6 : 0.5);
    for (const i of vertices) for (let j = 0; j < 3; j++) sum[i * 3 + j] = c[j]! / m;
  }
  const rest = space ? 40 : 255; // the other rooms stay in the dark
  for (let i = 0, j = 0, q = 0; i < count; i++) {
    for (let h = 0; h < 3; h++) to[q++] = Math.min(255, Math.sqrt(sum[j++]! / full) * 255);
    to[q++] = rest;
  }
  if (space)
    for (const [start, n] of mesh.file.spaces[space] ?? []) for (let i = start; i < start + n; i++) to[i * 4 + 3] = 255;
  mesh.lightTo.needsUpdate = mesh.lightFrom.needsUpdate = true;
}
