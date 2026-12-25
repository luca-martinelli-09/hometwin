import * as THREE from "three";
import type { Arrangement } from "../../shared/edits.ts";
import { createEffects } from "./effects.ts";
import type { LevelMesh } from "./levelMesh.ts";
import { uniforms } from "./materials.ts";
import type { Motion } from "./pieces.ts";
import { createPieces } from "./pieces.ts";
import { createPlates } from "./plates.ts";
import { nearestHit } from "./raycast.ts";

type Point = [number, number, number];
const HIGH_BASE = 0.9; // as in materials.ts: what starts higher than this follows the cut of the walls

/** As the material does: how high the walls reach over a point of the ground. */
function cutHeight(x: number, z: number) {
  const { x: ax, y: az, z: start, w: depth } = uniforms.uCutAxis.value,
    { x: floor, y: far, z: near } = uniforms.uCut.value,
    k = Math.min(1, Math.max(0, (x * ax + z * az - start) / depth));
  return floor + near + (far - near) * k;
}

/** The objects of one level of the model: whose vertices they are, where they are now, and the plates added to them. */
export function createParts(mesh: LevelMesh, isHere: (space: string | null) => boolean) {
  const pieces = createPieces(mesh),
    plates = createPlates(mesh),
    effects = createEffects(mesh, pieces.follow),
    { scale, center, pieces: ranges } = mesh.file,
    owners = Object.entries(ranges)
      .flatMap(([id, list]) => list.map(([start, count]) => ({ id, start, end: start + count })))
      .sort((a, b) => a.start - b.start);
  let gone = new Set<string>(),
    seenThrough = "";

  function ownerOf(vertex: number) {
    let low = 0,
      high = owners.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1,
        o = owners[middle]!;
      if (vertex < o.start) high = middle - 1;
      else if (vertex >= o.end) low = middle + 1;
      else return o.id;
    }
    return null;
  }
  const { array: anchors } = mesh.shape.anchor;
  /** False for what the material does not draw: above the cut, or standing on nothing visible. */
  function isDrawn(vertex: number, x: number, y: number, z: number) {
    const i = vertex * 4,
      cut = Math.round(anchors[i + 3]!) % 4 > 0;
    if (cut) return y <= cutHeight(x, z);
    const [bx, by, bz] = [0, 1, 2].map((j) => anchors[i + j]! * scale + center[j]!) as Point;
    return !(by > uniforms.uCut.value.x + HIGH_BASE && by >= cutHeight(bx, bz));
  }

  /** Gives the triangles of these objects to the mesh one sees through: the other two leave them out. */
  function seeThrough(ids: string[]) {
    if (seenThrough === ids.join()) return;
    seenThrough = ids.join();
    const chosen = new Uint8Array(mesh.file.vertices);
    for (const id of ids) for (const [start, count] of ranges[id] ?? []) chosen.fill(1, start, start + count);
    const triangles = [mesh.solid, mesh.glass].flatMap((I) => {
      const found: number[] = [];
      for (let i = 0; i < I.length; i += 3) if (chosen[I[i]!]) found.push(I[i]!, I[i + 1]!, I[i + 2]!);
      return found;
    });
    mesh.seeThrough.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(triangles), 1));
    mesh.seeThrough.visible = triangles.length > 0;
  }

  return {
    arrange({ moved, gone: away, hidden, plates: drawn }: Arrangement) {
      gone = new Set(away);
      const through = new Set(hidden);
      pieces.arrange(
        new Map<string, Motion>([
          ...moved.map(({ id, from, to }) => [id, { from, to }] as const),
          ...away.map((id) => [id, "gone"] as const),
        ]),
        through,
      );
      seeThrough(hidden);
      effects.arrange(new Set([...away, ...hidden]));
      plates.arrange(
        drawn.filter((p) => isHere(p.space)),
        through,
      );
    },
    setClock: pieces.setClock,
    light() {
      plates.light();
      effects.light();
    },
    turnOn: effects.turnOn,
    glow: effects.glow,
    isBurning: effects.isBurning,
    /** The object that one sees along that line; null for a wall, or nothing. */
    elementAt(ray: THREE.Ray) {
      const { origin: o, direction: d } = ray,
        hit = nearestHit(mesh, o.toArray(), d.toArray(), (vertex, t) =>
          isDrawn(vertex, o.x + d.x * t, o.y + d.y * t, o.z + d.z * t),
        ),
        plate = plates.hit(ray);
      if (plate && plate.t < (hit?.t ?? Number.POSITIVE_INFINITY)) return plate.id;
      return hit && ownerOf(hit.vertices[0]);
    },
    /** Height of what is under a point of the scene, not counting some objects; null when there is nothing. */
    heightUnder([x, y, z]: Point, ids: ReadonlySet<string>) {
      const hit = nearestHit(mesh, [x, y, z], [0, -1, 0], (vertex) => !ids.has(ownerOf(vertex) ?? ""));
      return hit && y - hit.t;
    },
    lampPoint(id: string): Point | null {
      const lamp = mesh.lamps.get(id);
      return lamp && !gone.has(id) ? pieces.follow(id, lamp.point) : null;
    },
    hasEffect: (id: string) => effects.middleOf(id) !== null,
    /** Middle of an element, from the box around its vertices; over what is seen when it is on, if there is something. */
    elementPoint(id: string): Point | null {
      const plate = plates.pointOf(id);
      if (plate || gone.has(id) || !ranges[id]) return plate;
      const low = [Infinity, Infinity, Infinity],
        high = [-Infinity, -Infinity, -Infinity];
      for (const [start, count] of ranges[id])
        for (let i = start * 3; i < (start + count) * 3; i++) {
          const axis = i % 3;
          low[axis] = Math.min(low[axis]!, mesh.positions[i]!);
          high[axis] = Math.max(high[axis]!, mesh.positions[i]!);
        }
      const seen = effects.middleOf(id);
      if (seen) return [seen[0], (high[1]! / 32767) * scale + center[1]!, seen[2]];
      return [0, 1, 2].map((a) => ((low[a]! + high[a]!) / 2 / 32767) * scale + center[a]!) as Point;
    },
    dispose() {
      plates.dispose();
      effects.dispose();
    },
  };
}
export type LevelParts = ReturnType<typeof createParts>;
