import * as THREE from "three";
import { expect, test } from "vitest";
import type { Linkable } from "../shared/api.ts";
import type { Device } from "../shared/devices.ts";
import { isFire, withFires } from "../web/lib/devices.ts";
import { parseLightState } from "../web/lib/lights.ts";
import { createEffects } from "../web/view/effects.ts";
import type { Effect, LevelMesh } from "../web/view/levelMesh.ts";
import { uniforms } from "../web/view/materials.ts";

const FIRE: Effect = {
  element: "den/fireplace",
  kind: "fire",
  corners: [
    [1, 0.5, 2],
    [2, 0.5, 2],
    [1, 0.5, 2.5],
    [1, 1.3, 2],
  ],
};
/** One level with a fireplace of one vertex, whose base is on the floor. */
function level(effects?: Effect[]) {
  return {
    file: { center: [0, 0, 0], scale: 2, pieces: { "den/fireplace": [[1, 1]] }, ...(effects && { effects }) },
    group: new THREE.Group(),
    shape: { anchor: new THREE.BufferAttribute(new Float32Array([9, 9, 9, 0, 0.5, 0.1, 1, 0]), 4) },
    lightTo: new THREE.BufferAttribute(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 255]), 4, true),
  } as unknown as LevelMesh;
}
const here = (_: string, point: [number, number, number]) => point;
const boxOf = (mesh: LevelMesh) => mesh.group.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

test("the fire is in its place, and only while the fireplace is on", () => {
  const mesh = level([FIRE]),
    effects = createEffects(mesh, here);
  effects.arrange(new Set());
  expect(boxOf(mesh)?.visible ?? false).toBe(false);
  effects.turnOn(new Set(["den/fireplace"]));
  const box = boxOf(mesh);
  expect(box.visible).toBe(true);
  // the box of one metre a side ends where the corners say
  expect(
    new THREE.Vector3(1, 1, 1)
      .applyMatrix4(box.matrix)
      .toArray()
      .map((v) => +v.toFixed(6)),
  ).toEqual([2, 1.3, 2.5]);
  expect(box.material.uniforms.uBase!.value.y).toBeCloseTo(0.2);
  effects.turnOn(new Set());
  expect(box.visible).toBe(false);
});

test("the fire goes along with a fireplace that is moved, and goes out with one that is hidden or taken away", () => {
  const mesh = level([FIRE]);
  let shift = 0;
  const effects = createEffects(mesh, (_, [x, y, z]) => [x + shift, y, z]);
  effects.turnOn(new Set(["den/fireplace"]));
  shift = 3;
  effects.arrange(new Set());
  expect(new THREE.Vector3().applyMatrix4(boxOf(mesh).matrix).x).toBe(4);
  effects.arrange(new Set(["den/fireplace"]));
  expect(boxOf(mesh).visible).toBe(false);
  effects.arrange(new Set());
  expect(boxOf(mesh).visible).toBe(true);
});

test("the marker goes over the middle of what is seen, also after it was moved", () => {
  const effects = createEffects(level([FIRE]), (_, [x, y, z]) => [x + 1, y, z]);
  expect(effects.middleOf("den/fireplace")![0]).toBeCloseTo(2.5);
  expect(effects.middleOf("den/table")).toBeNull();
});

test("it lights what is in front of it, and nothing when it is out", () => {
  const mesh = level([FIRE]),
    effects = createEffects(mesh, here),
    [fire, other] = uniforms.uFires.value;
  effects.turnOn(new Set(["den/fireplace"]));
  effects.glow(null);
  expect(fire!.w).toBeGreaterThan(0.5);
  expect(fire!.x).toBeCloseTo(1.5);
  expect(uniforms.uFireWays.value[0]!.toArray()).toEqual([0, 0, 1]);
  expect(other!.w).toBe(0);
  effects.turnOn(new Set());
  effects.glow(null);
  expect(fire!.w).toBe(0);
});

test("it is as dim as the rooms one is not looking at", () => {
  const mesh = level([FIRE]),
    effects = createEffects(mesh, here);
  effects.turnOn(new Set(["den/fireplace"]));
  expect(boxOf(mesh).material.uniforms.uDim!.value).toBe(1);
  (mesh.lightTo.array as Uint8Array)[7] = 0;
  effects.light();
  expect(boxOf(mesh).material.uniforms.uDim!.value).toBeCloseTo(0.42);
});

test("a house made before the fires has none", () => {
  const mesh = level(),
    effects = createEffects(mesh, here);
  effects.turnOn(new Set(["den/fireplace"]));
  effects.arrange(new Set());
  effects.light();
  expect(mesh.group.children).toEqual([]);
  expect(effects.isBurning()).toBe(false);
});

const thing = (id: string, ifcClass: string, ifcType: string): Linkable => ({
  id,
  space: "den",
  name: id,
  ifcClass,
  ifcType,
  sockets: [],
});
const stove = thing("hallway/stove", "IfcSpaceHeater", "NOTDEFINED");
const linked = (on: boolean): Device => ({
  control: { available: true, on, text: { key: "device.on" }, controls: [], confirm: [], camera: false, measures: [] },
  readings: [],
});

test("a radiator is not a fire", () => {
  expect(isFire(stove)).toBe(true);
  expect(isFire(thing("den/radiator", "IfcSpaceHeater", "RADIATOR"))).toBe(false);
});

test("a fire nobody commands is lit in the drawing; a linked one does what its device says", () => {
  const off = withFires({}, [stove], [], "online")[stove.id]!.control!;
  expect([off.on, off.controls]).toEqual([false, [{ kind: "power", value: false }]]);
  expect(withFires({}, [stove], [stove.id], "off")[stove.id]!.control!.on).toBe(true);
  expect(withFires({ [stove.id]: linked(false) }, [stove], [stove.id], "online")[stove.id]!.control!.on).toBe(false);
  // whether it is linked is not known yet
  expect(withFires({}, [stove], [stove.id], null)).toEqual({});
});

test("a thermometer on the stove stays beside its fire", () => {
  const readings = [
    { id: 1, name: "Tubo", kind: "temperature", text: { key: "device.on" as const }, measures: [], chart: true },
  ];
  const device = withFires({ [stove.id]: { control: null, readings } }, [stove], [stove.id], "online")[stove.id]!;
  expect(device.readings).toEqual(readings);
  expect(device.control!.on).toBe(true);
});

test("the browser remembers which fires are lit", () => {
  const text = JSON.stringify({ on: [stove.id, "gone/stove"], settings: {} });
  expect(parseLightState(text, [stove])).toEqual({ on: [stove.id], settings: {} });
});
