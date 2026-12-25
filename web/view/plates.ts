import * as THREE from "three";
import type { Arrangement } from "../../shared/edits.ts";
import type { Pose, Size } from "../../shared/placement.ts";
import { toScene } from "../lib/geometry.ts";
import type { LevelMesh } from "./levelMesh.ts";
import { seeThroughMaterial, solidMaterial, sunShadowMaterial } from "./materials.ts";
import { plateShape } from "./plateShape.ts";
import type { Hit } from "./raycast.ts";
import { nearestHit } from "./raycast.ts";

type Plate = Arrangement["plates"][number];
interface Drawn {
  plate: Plate;
  mesh: THREE.Mesh;
  /** The point of the wall it takes its light from. */
  wall: Hit | null;
}
const LIGHT = ["lightFrom", "lightTo"] as const;

/** Wall plates that the model does not have, on one level. Their light is that of the wall around them. */
export function createPlates(level: LevelMesh) {
  const drawn = new Map<string, Drawn>();

  function build(plate: Plate): THREE.Mesh {
    const { points, normals, colors } = plateShape(plate.size, plate.kinds),
      n = points.length / 3,
      geometry = new THREE.BufferGeometry();
    const attribute = (name: string, array: Float32Array | Uint8Array, size: number, normalized = false) =>
      geometry.setAttribute(name, new THREE.BufferAttribute(array, size, normalized));
    attribute("position", new Float32Array(points), 3);
    attribute("normal", new Float32Array(normals), 3);
    attribute("color", new Float32Array(colors), 3);
    attribute("anchor", new Float32Array(n * 4), 4);
    attribute("sky", new Uint8Array(n), 1, true);
    for (const name of LIGHT) attribute(name, new Uint8Array(n * 4), 4, true);
    const mesh = new THREE.Mesh(geometry, solidMaterial);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.customDepthMaterial = sunShadowMaterial;
    mesh.frustumCulled = false;
    return mesh;
  }
  function stand({ plate: { pose, size }, mesh }: Drawn) {
    const {
      file: { scale, center },
    } = level;
    // the shape starts from the lower left corner against the wall: here that corner goes to its place
    mesh.matrixAutoUpdate = false;
    const across = localAxis(pose, 1, 0),
      away = localAxis(pose, 0, -1),
      corner = new THREE.Vector3(...toScene(pose.x, pose.y, pose.z))
        .addScaledVector(across, -size[0] / 200)
        .addScaledVector(away, -size[1] / 200);
    mesh.matrix
      .makeBasis(across.multiplyScalar(0.01), new THREE.Vector3(0, 0.01, 0), away.multiplyScalar(0.01))
      .setPosition(corner);
    mesh.matrixWorldNeedsUpdate = true;
    // the whole plate shows and hides with its base, as the objects of the model do
    const base = toScene(pose.x, pose.y, pose.z).map((v, i) => (v - center[i]!) / scale),
      anchor = mesh.geometry.getAttribute("anchor") as THREE.BufferAttribute;
    for (let i = 0; i < anchor.count; i++) anchor.setXYZW(i, base[0]!, base[1]!, base[2]!, 0);
    anchor.needsUpdate = true;
  }

  /** The wall right behind the middle of the plate. */
  function wallBehind({ pose, size }: Plate) {
    const away = localAxis(pose, 0, -1),
      from = new THREE.Vector3(...toScene(pose.x, pose.y, pose.z + size[2] / 2)).addScaledVector(away, 0.02);
    return nearestHit(level, from.toArray(), away.clone().negate().toArray(), () => true, { far: 0.3, glass: false });
  }
  /** After every change of the light on the level. */
  function light() {
    for (const { mesh, wall } of drawn.values()) {
      const blend = (a: ArrayLike<number>, size: number, j: number) =>
        wall ? wall.vertices.reduce((sum, v, i) => sum + a[v * size + j]! * wall.weights[i]!, 0) : 0;
      const sky = mesh.geometry.getAttribute("sky") as THREE.BufferAttribute;
      (sky.array as Uint8Array).fill(blend(level.sky, 1, 0));
      sky.needsUpdate = true;
      for (const name of LIGHT) {
        const values = [0, 1, 2, 3].map((j) => blend(level[name].array, 4, j)),
          a = mesh.geometry.getAttribute(name) as THREE.BufferAttribute;
        for (let i = 0; i < a.array.length; i++) a.array[i] = values[i % 4]!;
        a.needsUpdate = true;
      }
    }
  }
  function remove(id: string) {
    const d = drawn.get(id)!;
    level.group.remove(d.mesh);
    d.mesh.geometry.dispose();
    drawn.delete(id);
  }

  function arrange(plates: Plate[], seenThrough: ReadonlySet<string>) {
    const wanted = new Map(plates.map((p) => [p.id, p])),
      shapeOf = ({ size, kinds }: { size: Size; kinds: string[] }) => [...size, ...kinds].join();
    for (const [id, { plate }] of drawn) {
      const next = wanted.get(id);
      if (!next || shapeOf(next) !== shapeOf(plate)) remove(id);
    }
    for (const plate of plates) {
      const before = drawn.get(plate.id);
      if (before && JSON.stringify(before.plate.pose) === JSON.stringify(plate.pose)) continue;
      const d: Drawn = { plate, mesh: before?.mesh ?? build(plate), wall: wallBehind(plate) };
      drawn.set(plate.id, d);
      stand(d);
      level.group.add(d.mesh);
    }
    for (const [id, { mesh }] of drawn) {
      const through = seenThrough.has(id);
      mesh.material = through ? seeThroughMaterial : solidMaterial;
      mesh.castShadow = !through;
      mesh.renderOrder = through ? 2 : 0;
    }
    light();
  }
  const caster = new THREE.Raycaster();
  return {
    arrange,
    light,
    /** The plate along that line, and how far. */
    hit(ray: THREE.Ray) {
      caster.ray = ray;
      return [...drawn]
        .flatMap(([id, { mesh }]) => {
          mesh.updateWorldMatrix(true, false);
          return caster.intersectObject(mesh).map((h) => ({ id, t: h.distance }));
        })
        .sort((a, b) => a.t - b.t)[0];
    },
    pointOf(id: string): [number, number, number] | null {
      const plate = drawn.get(id)?.plate;
      return plate ? toScene(plate.pose.x, plate.pose.y, plate.pose.z + plate.size[2] / 2) : null;
    },
    dispose: () => [...drawn.keys()].forEach(remove),
  };
}
export type Plates = ReturnType<typeof createPlates>;

/** A direction of the object, u along its width and v along its depth, as it is in the scene. */
function localAxis({ rotation }: Pose, u: number, v: number) {
  const a = (rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return new THREE.Vector3(u * c - v * s, 0, -(u * s + v * c));
}
