import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { House, Space } from "../../shared/api.ts";
import type { Arrangement } from "../../shared/edits.ts";
import { contains, faceTowards, isHiddenByWall, toScene, turnToFront } from "../lib/geometry.ts";
import type { Place } from "../lib/lights.ts";
import type { Rgb, Sky } from "../lib/sky.ts";
import type { LampLight, LevelMesh } from "./levelMesh.ts";
import { loadLevel, mixLights } from "./levelMesh.ts";
import {
  CUT_HIGH,
  CUT_LOW,
  FULL,
  glassMaterial,
  seeThroughMaterial,
  solidMaterial,
  sunShadowMaterial,
  uniforms,
} from "./materials.ts";
import type { Outline } from "./outline.ts";
import { createOutline } from "./outline.ts";
import type { LevelParts } from "./parts.ts";
import { createParts } from "./parts.ts";
import type { Grip } from "./pointer.ts";
import { createPointer } from "./pointer.ts";
import { nearestHit } from "./raycast.ts";

export interface Air {
  sky: Sky;
  sun: Rgb;
  night: boolean;
  leaves: number;
  autumn: number;
  /** What the clocks of the house show: minutes from midnight. */
  minutes: number;
}
interface Options {
  /** After each picture. */
  onFrame: () => void;
  /** The view has stopped moving. */
  onRest: () => void;
  onSpaceClick: (space: string | null) => void;
  onElementClick: (element: string) => void;
}
interface Shown {
  mesh: LevelMesh;
  parts: LevelParts;
  bounds: THREE.Box3 /** some of its points, enough to frame it, balconies included */;
  extent: THREE.Vector3[];
}
const v3 = (p: [number, number, number]) => new THREE.Vector3(...p);
const minMax = (v: number[]) => [Math.min(...v), Math.max(...v)] as const;

/** The house. Light from lamps and sky is already baked into the vertices: here the lamps that are on are added up. Draws only when something changes. */
const UP = new THREE.Vector3(0, 1, 0);
/** An object is seen from this many times its size, but not from closer than this many metres. */
const AROUND = 5,
  NEAREST = 5;
/** Pictures per second while a fire burns: enough for the flames, and a phone stays cool. */
const FLAMES = 20;
const STILL_FLAME = 2; // the moment of a good one, for who wants no motion

export function createHouseView(area: HTMLElement, house: House, options: Options) {
  const { onFrame, onRest, onSpaceClick, onElementClick } = options;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  const sharp = Math.min(devicePixelRatio, 2);
  let pixelRatio = sharp;
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.NeutralToneMapping;
  Object.assign(renderer.shadowMap, { enabled: true, autoUpdate: false, type: THREE.PCFSoftShadowMap });
  const canvas = renderer.domElement,
    scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(28, 1, 1, 400),
    controls = new OrbitControls(camera, canvas);
  area.prepend(canvas);
  Object.assign(controls, {
    enableDamping: true,
    dampingFactor: 0.12,
    minDistance: 4,
    maxDistance: 130,
    maxPolarAngle: 1.3,
    zoomToCursor: true,
    screenSpacePanning: false,
  });
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.04;
  sun.shadow.bias = -0.0006;
  scene.add(sun, sun.target);

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const spaceOf = new Map(house.lights.map((l) => [l.id, l.space])),
    spaces = new Map(house.spaces.map((s) => [s.id, s]));
  const spacesOn = (level: number) => house.spaces.filter((s) => s.level === level);
  const floorOf = (level: number) => (house.levels.find((l) => l.id === level)?.z ?? 0) / 100;
  const loaded = new Map<number, Promise<LevelMesh>>(),
    ready = new Map<number, LevelParts>();
  /** place is what one sees; asked may still be downloading. */
  let shown: Shown | null = null,
    place: Place = { level: 0, space: null },
    asked = place,
    lights: ReadonlyMap<string, LampLight> = new Map(),
    air: Air | null = null,
    arrangement = house.arrangement,
    /** The objects that are on. */
    active: ReadonlySet<string> = new Set(),
    /** What answers to a touch, in the place that is shown. */
    touchable: (id: string) => boolean = () => false,
    disposed = false;

  function load(level: number) {
    let mesh = loaded.get(level);
    if (!mesh) {
      mesh = loadLevel(house.modelVersion, level).then((m) => {
        const parts = createParts(m, (space) => (space ? spaces.get(space)?.level : 0) === level);
        parts.arrange(arrangement);
        parts.turnOn(active);
        if (air) parts.setClock(air.minutes);
        scene.add(m.group);
        ready.set(level, parts);
        return m;
      });
      mesh.catch(() => loaded.delete(level)); // the next attempt downloads it again
      loaded.set(level, mesh);
    }
    return mesh;
  }

  // --- light
  let fadeStart = 0;
  function mix() {
    if (!shown) return;
    mixLights(shown.mesh, lights, uniforms.uFade.value, {
      night: air?.night ?? false,
      outside: place.level === 0,
      space: place.space,
      spaceOf,
      full: FULL,
    });
    shown.parts.light();
    uniforms.uFade.value = 0;
    fadeStart = performance.now();
    requestFrame();
  }
  function setLights(next: ReadonlyMap<string, LampLight>) {
    lights = next;
    mix();
  }
  function applyAir() {
    if (!air) return;
    const { sky, night } = air,
      [r, g, b] = sky.zenith.map((v, i) => (v + sky.horizon[i]!) / 2) as Rgb,
      top = Math.max(r, g, b);
    // at night some moonlight is left: the house can always be read and the lamps stand out
    const day = new THREE.Color(r / top, g / top, b / top)
      .lerp(new THREE.Color(1, 1, 1), 0.72)
      .multiplyScalar(0.92 * sky.veil);
    uniforms.uSkyLight.value.setRGB(0.27, 0.34, 0.52).lerp(day, sky.day);
    sun.color.setRGB(...(sky.moon ? ([0.55, 0.68, 1] as Rgb) : sky.sunColor));
    sun.intensity = Math.PI * (sky.moon ? 0.13 : 0.225 * sky.sunLight);
    const towards = sky.moon
      ? new THREE.Vector3(-0.45, 0.75, 0.48)
      : new THREE.Vector3(air.sun[0], Math.max(0.2, air.sun[1]), air.sun[2]);
    sun.position.copy(sun.target.position).addScaledVector(towards.normalize(), 60);
    uniforms.uSnow.value = place.level === 0 ? sky.snow : 0;
    uniforms.uLeaves.value = air.leaves;
    uniforms.uAutumn.value = air.autumn;
    uniforms.uSection.value.setStyle(night ? "#565b64" : "#c9d0da");
    renderer.shadowMap.needsUpdate = true;
    requestFrame();
  }
  function setAir(next: Air) {
    const nightChanged = next.night !== air?.night;
    if (next.minutes !== air?.minutes) for (const parts of ready.values()) parts.setClock(next.minutes);
    air = next;
    if (!shown) return;
    applyAir();
    if (nightChanged) mix();
  }

  // --- framing
  interface Pose {
    position: THREE.Vector3;
    target: THREE.Vector3;
  }
  let flight: { from: Pose; to: Pose; start: number } | null = null,
    /** Where one looked from before an object was shown closer; null after moving the house by hand. */
    before: Pose | null = null,
    /** The object shown closer. */
    revealed: Outline | null = null;
  const poseNow = (): Pose => ({ position: camera.position.clone(), target: controls.target.clone() });
  /** Where to look from so that the place fills the picture. */
  function bestPose(): Pose {
    const { level, space } = place,
      outside = level === 0,
      room = space ? spaces.get(space) : undefined;
    const outline = (s: Space, heights: number[]) =>
      s.outline.flatMap(([x, y]) => heights.map((z) => v3(toScene(x, y, z))));
    const points = room
      ? outline(room, [room.z, room.z + 110])
      : outside
        ? house.spaces
            .filter((s) => s.storey === "first-floor" || s.storey === "ground-floor")
            .flatMap((s) => outline(s, [0, 700]))
        : shown!.extent;
    const target = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3());
    const towards = (outside ? new THREE.Vector3(0.88, 0.5, -0.1) : new THREE.Vector3(-0.42, 1.12, 0.62)).normalize(),
      probe = new THREE.PerspectiveCamera(camera.fov, camera.aspect),
      t = Math.tan((camera.fov * Math.PI) / 360);
    const right = new THREE.Vector3(towards.z, 0, -towards.x).normalize(),
      forward = new THREE.Vector3(-towards.x, 0, -towards.z).normalize();
    // centre what is seen and come closer until it fills the picture: the perspective is mild, a few rounds are enough
    let d = 40;
    for (let i = 0; i < 8; i++) {
      probe.position.copy(target).addScaledVector(towards, d);
      probe.lookAt(target);
      probe.updateMatrixWorld();
      const q = points.map((p) => p.clone().project(probe)),
        [x0, x1] = minMax(q.map((k) => k.x)),
        [y0, y1] = minMax(q.map((k) => k.y));
      target
        .addScaledVector(right, ((x0 + x1) / 2) * d * t * camera.aspect)
        .addScaledVector(forward, (((y0 + y1) / 2) * d * t) / towards.y);
      d *= Math.max((x1 - x0) / (outside ? 1.5 : 1.72), (y1 - y0) / (outside ? 1.3 : 1.5));
    }
    return { position: target.clone().addScaledVector(towards, Math.min(120, Math.max(d, 9))), target };
  }
  function recenter(now = false) {
    if (!shown) return;
    before = null;
    fly(bestPose(), now);
  }
  function fly(to: Pose, now = false) {
    if (now || still.matches) {
      camera.position.copy(to.position);
      controls.target.copy(to.target);
      controls.update();
      flight = null;
    } else flight = { to, from: poseNow(), start: performance.now() };
    requestFrame();
  }
  /** Brings an object to where it is well seen, if it is not already; null goes back. */
  function reveal(one: Outline | null, now = false) {
    revealed = one;
    if (!one) {
      if (before) fly(before);
      before = null;
      return;
    }
    const { position, target } = flight?.to ?? poseNow(),
      { x, y, z } = one.pose,
      point = v3(toScene(x, y, z + one.size[2] / 2)),
      eye = position.clone().sub(target),
      middle = (point.y - floorOf(place.level)) * 100,
      hidden = one.gap !== null && isHiddenByWall(one.gap, middle, CUT_LOW * 100, eye.y / Math.hypot(eye.x, eye.z)),
      turn = hidden ? turnToFront(Math.atan2(eye.x, eye.z), one.pose.rotation) : 0,
      distance = Math.min(eye.length(), Math.max(NEAREST, (Math.max(...one.size) / 100) * AROUND));
    const seen = camera.clone();
    seen.position.copy(position);
    seen.lookAt(target);
    seen.updateMatrixWorld();
    const p = point.clone().project(seen);
    if (!turn && distance > eye.length() * 0.7 && Math.abs(p.x) < 0.7 && p.y > -0.7 && p.y < 0.35) return; // higher up there is the haze
    before ??= { position, target };
    const near = eye.applyAxisAngle(UP, turn).setLength(distance);
    fly({ position: point.clone().add(place.level ? near : clearOf(one, near)), target: point }, now);
  }
  /** Outdoors a parapet or a tree may be in between: from there it is looked at from higher up, or from another side. */
  function clearOf({ pose, size }: Outline, eye: THREE.Vector3) {
    const { x, y, z } = pose,
      point = v3(toScene(x, y, z + size[2] / 2)),
      around = Math.atan2(eye.x, eye.z);
    for (const steep of [Math.asin(eye.y / eye.length()), 0.85, 1.2])
      for (const turn of [0, 0.8, -0.8, 1.6, -1.6, Math.PI]) {
        const flat = Math.cos(steep),
          a = around + turn,
          from = new THREE.Vector3(Math.sin(a) * flat, Math.sin(steep), Math.cos(a) * flat).multiplyScalar(
            eye.length(),
          );
        if (!isHidden(faceTowards(pose, size, from.toArray()), point.clone().add(from).toArray())) return from;
      }
    return eye;
  }
  function cutWalls() {
    if (place.level === 0) {
      uniforms.uCut.value.set(0, 1e6, 1e6);
      uniforms.uShadowCut.value = 1e6;
      return;
    }
    const v = controls.target.clone().sub(camera.position),
      n = Math.hypot(v.x, v.z) || 1,
      x = v.x / n,
      z = v.z / n,
      { min, max } = shown!.bounds;
    const [near, far] = minMax([min.x, max.x].flatMap((a) => [min.z, max.z].map((c) => a * x + c * z)));
    const above = THREE.MathUtils.smoothstep(-v.y / v.length(), 0.85, 0.98); // seen from the top all the walls get the same height
    uniforms.uCut.value.set(floorOf(place.level), CUT_HIGH, THREE.MathUtils.lerp(CUT_LOW, CUT_HIGH, above));
    uniforms.uCutAxis.value.set(x, z, near, far - near);
    uniforms.uShadowCut.value = CUT_LOW;
  }

  function measure(mesh: LevelMesh, level: number): Omit<Shown, "parts"> {
    const bounds = new THREE.Box3(),
      top = floorOf(level) + CUT_LOW,
      { scale, center } = mesh.file,
      extent: THREE.Vector3[] = [];
    for (const s of spacesOn(level || 3)) for (const [x, y] of s.outline) bounds.expandByPoint(v3(toScene(x, y, s.z)));
    for (let i = 0; i < mesh.positions.length; i += 1200) {
      // one vertex now and then is enough
      const [x, y, z] = [0, 1, 2].map((j) => (mesh.positions[i + j]! / 32767) * scale + center[j]!) as Rgb;
      extent.push(new THREE.Vector3(x, Math.min(y, top), z));
    }
    return { mesh, bounds, extent };
  }
  /** False when another place was chosen in the meantime. */
  async function show(next: Place) {
    asked = next;
    const mesh = await load(next.level);
    if (disposed || asked !== next) return false;
    place = next;
    const first = !shown,
      changed = shown?.mesh !== mesh;
    if (changed) {
      if (shown) shown.mesh.group.visible = false;
      shown = { ...measure(mesh, next.level), parts: ready.get(next.level)! };
      mesh.group.visible = true;
      const outside = next.level === 0,
        center = shown.bounds.getCenter(new THREE.Vector3()),
        r = outside ? 26 : shown.bounds.getSize(new THREE.Vector3()).length() / 2 + 2;
      solidMaterial.alphaToCoverage = !outside;
      solidMaterial.needsUpdate = true; // smooth edge on the cut walls
      uniforms.uCenter.value.set(...mesh.file.center);
      uniforms.uScale.value = mesh.file.scale;
      uniforms.uEdge.value.set(center.x, center.z, outside ? 25 : 1e5, outside ? 36 : 1e6);
      sun.target.position.copy(center);
      Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 130 });
      sun.shadow.camera.updateProjectionMatrix();
      applyAir();
      uniforms.uFade.value = 1;
    }
    mix();
    if (changed) {
      (mesh.lightFrom.array as Uint8Array).set(mesh.lightTo.array as Uint8Array);
      shown!.parts.light();
    }
    recenter(first);
    if (changed && flight) {
      // the new level appears from slightly further away: one sees that the level changed
      const { to } = flight;
      flight.from = { position: to.position.clone().add(new THREE.Vector3(0, 5, 0)), target: to.target.clone() };
      camera.position.copy(flight.from.position);
      controls.target.copy(to.target);
    }
    return true;
  }

  // --- drawing
  let waiting = false,
    previous = 0,
    slow = 0;
  function requestFrame() {
    if (!waiting && !disposed) {
      waiting = true;
      requestAnimationFrame(draw);
    }
  }
  function draw(t: number) {
    waiting = false;
    if (!shown || disposed || !area.clientWidth) return;
    let moving = false;
    if (uniforms.uFade.value < 1) {
      uniforms.uFade.value = still.matches ? 1 : Math.min(1, Math.max(0, t - fadeStart) / 380);
      moving = uniforms.uFade.value < 1;
    }
    if (flight) {
      const { from, to, start } = flight,
        k = Math.min(1, Math.max(0, t - start) / 650),
        e = 1 - (1 - k) ** 4;
      camera.position.lerpVectors(from.position, to.position, e);
      controls.target.lerpVectors(from.target, to.target, e);
      camera.lookAt(controls.target);
      if (k >= 1) flight = null;
      moving = true;
    } else moving = controls.update() || moving;
    // when the graphics card cannot keep up, the picture is a little coarser while moving
    const step = t - previous;
    previous = t;
    if (moving && step < 200) slow = step > 24 ? slow + 1 : Math.max(0, slow - 0.25);
    const wanted = !moving ? sharp : slow > 4 ? Math.max(0.75, pixelRatio * 0.85) : pixelRatio;
    if (wanted !== pixelRatio) {
      pixelRatio = wanted;
      slow = 0;
      renderer.setPixelRatio(pixelRatio);
    }
    camera.updateMatrixWorld();
    cutWalls();
    paint(t);
    onFrame();
    if (moving) requestFrame();
    else onRest();
  }
  let flames = 0,
    painted = 0;
  function paint(t: number) {
    painted = t;
    // after days the small numbers of the graphics card would cut the flames into slices
    uniforms.uTime.value = still.matches ? STILL_FLAME : (t / 1000) % 3600;
    shown!.parts.glow(still.matches ? null : t / 1000);
    renderer.render(scene, camera);
    if (shown!.parts.isBurning() && !still.matches && !flames) flames = requestAnimationFrame(flicker);
  }
  /** A fire moves by itself: only the picture is made again, and only while there is a fire in it. */
  function flicker(t: number) {
    flames = 0;
    if (disposed || !shown) return;
    if (!canvas.checkVisibility())
      flames = window.setTimeout(() => {
        flames = requestAnimationFrame(flicker);
      }, 500); // behind the controls, on a phone
    // the frame that is coming, or the last one, is enough
    else if (waiting || t - painted < 1000 / FLAMES - 4) flames = requestAnimationFrame(flicker);
    else paint(t);
  }
  canvas.addEventListener("webglcontextrestored", () => {
    renderer.shadowMap.needsUpdate = true;
    requestFrame();
  });
  controls.addEventListener("change", requestFrame);
  controls.addEventListener("start", () => {
    flight = null;
    before = null;
    requestFrame();
  });
  let framed = "";
  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = area;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    requestFrame();
    // under the search it gets another size for a moment, and then it must be as it was turned
    if (!canvas.checkVisibility() || framed === `${w} ${h}`) return;
    framed = `${w} ${h}`;
    // opening the editor makes the picture smaller while the view is going towards the object
    const one = revealed,
      flying = flight !== null;
    recenter(true);
    if (one && shown) reveal(one, !flying);
  });
  resize.observe(area);

  // --- points on the screen
  const probe = new THREE.Vector3();
  /** Where a point of the scene falls in the area, or null behind the camera. */
  function project(p: readonly number[]): [number, number] | null {
    probe.set(p[0]!, p[1]!, p[2]!).project(camera);
    return probe.z < 1 ? [((probe.x + 1) / 2) * area.clientWidth, ((1 - probe.y) / 2) * area.clientHeight] : null;
  }
  /** True when a roof or a wall is in between. Goes through every triangle: only for a still view. */
  function isHidden(p: readonly number[], from: readonly number[] = camera.position.toArray()) {
    if (!shown) return false;
    return (
      nearestHit(
        shown.mesh,
        from,
        p.map((v, i) => v - from[i]!),
        () => true,
        { far: 0.985, glass: false },
      ) !== null
    );
  }
  /** Outlines of the rooms on the screen: it does not rain there. */
  const roomOutlines = () =>
    place.level === 0 || !shown
      ? []
      : spacesOn(place.level).map((s) =>
          s.outline.map(([x, y]) => project(toScene(x, y, s.z + 110)) ?? ([0, 0] as [number, number])),
        );

  // --- choosing and moving
  /** The object, of those that answer, that one sees along that line. */
  const elementAt = (ray: THREE.Ray) => {
    const id = shown?.parts.elementAt(ray);
    return id && touchable(id) ? id : null;
  };
  const outline = createOutline(scene);
  const pointer = createPointer({
    canvas,
    camera,
    controls,
    pick: elementAt,
    onClick: (ray) => {
      const element = elementAt(ray);
      if (element) onElementClick(element);
      else onSpaceClick(spaceAt(ray));
    },
    onTake: () => {
      flight = null; // the object would slip from under the finger
    },
    landed(pose, ids) {
      const STEP = 30, // cm: it also goes up a step
        height = shown?.parts.heightUnder(toScene(pose.x, pose.y, pose.z + STEP), ids);
      return height == null ? pose : { ...pose, z: Math.round(height * 200) / 2 };
    },
  });
  function spaceAt(ray: THREE.Ray) {
    const p = new THREE.Vector3();
    return (
      spacesOn(place.level)
        .filter((s) => s.storey !== "stairs")
        .find(
          (s) =>
            ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -s.z / 100), p) &&
            contains([p.x * 100, -p.z * 100], s.outline),
        )?.id ?? null
    );
  }
  /** Moves, hides and draws what is not as in the model. */
  function arrange(next: Arrangement) {
    arrangement = next;
    for (const parts of ready.values()) parts.arrange(next);
    renderer.shadowMap.needsUpdate = true;
    requestFrame();
  }

  /** These are on: a screen lights up, a fire burns. */
  function turnOn(elements: ReadonlySet<string>) {
    active = elements;
    for (const parts of ready.values()) parts.turnOn(elements);
    requestFrame();
  }

  function dispose() {
    disposed = true;
    resize.disconnect();
    controls.dispose();
    pointer.dispose();
    outline.dispose();
    for (const parts of ready.values()) parts.dispose();
    for (const mesh of loaded.values())
      mesh.then(
        (m) => {
          for (const child of m.group.children) (child as THREE.Mesh).geometry.dispose();
        },
        () => {},
      );
    for (const m of [solidMaterial, glassMaterial, seeThroughMaterial, sunShadowMaterial]) m.dispose();
    renderer.dispose();
    canvas.remove();
  }
  return {
    show,
    setLights,
    setAir,
    recenter() {
      revealed = null;
      recenter();
    },
    /** Changes when one looks from somewhere else. */
    eye: () => camera.position.toArray().join(),
    reveal,
    requestFrame,
    project,
    isHidden,
    roomOutlines,
    load,
    isReady: (level: number) => ready.has(level),
    elementPoint: (id: string) => shown?.parts.elementPoint(id) ?? null,
    hasEffect: (id: string) => shown?.parts.hasEffect(id) ?? false,
    lampPoint: (id: string) => shown?.parts.lampPoint(id) ?? null,
    arrange,
    turnOn,
    setTouchable(next: (id: string) => boolean) {
      touchable = next;
    },
    setGrip: (grip: Grip | null) => pointer.setGrip(grip),
    showOutline(next: Outline | null) {
      if (revealed) revealed = next;
      outline.show(next);
      requestFrame();
    },
    dispose,
  };
}
export type HouseView = ReturnType<typeof createHouseView>;
