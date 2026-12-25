import * as THREE from "three";
import type { Effect, LevelMesh } from "./levelMesh.ts";
import { CUT, FIRES, uniforms } from "./materials.ts";
import { drawScreen } from "./screen.ts";

type Point = [number, number, number];
const DIM = 0.42; // as in materials.ts: a room one is not looking at

/** The box goes from 0 to 1 on every side. Like the object it belongs to, it is not drawn where the walls are cut below it. */
const VERTEX = /* glsl */ `${CUT}
uniform vec3 uBase; varying vec3 vAt, vFrom;
void main() {
  vAt = position;
  vFrom = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  if (uBase.y > uCut.x + .9 && uBase.y >= cutHeight(uBase.xz)) gl_Position = vec4(2., 2., 2., 1.);
}`;
const SCREEN = /* glsl */ `
uniform sampler2D uPicture; uniform float uDim; varying vec3 vAt;
void main() { gl_FragColor = vec4(texture2D(uPicture, vAt.xy).rgb * uDim, 1.); }`;
const NOISE = /* glsl */ `
float random(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
  vec2 o = vec2(0., 1.);
  return mix(
    mix(mix(random(i), random(i + o.yxx), f.x), mix(random(i + o.xyx), random(i + o.yyx), f.x), f.y),
    mix(mix(random(i + o.xxy), random(i + o.yxy), f.x), mix(random(i + o.xyy), random(i + o.yyy), f.x), f.y), f.z);
}`;
/** The line of sight goes through the box in small steps, and adds up how hot it is there. Premultiplied. */
const FIRE = /* glsl */ `${NOISE}
uniform vec3 uSize; uniform float uTime, uDim; varying vec3 vAt, vFrom;
float heat(vec3 p) {
  vec2 c = p.xz * 2. - 1.;
  vec3 q = p * uSize + vec3(7., -uTime * .55, 3.); // metres, and the flames go up
  float wide = noise(q * vec3(7., 3.5, 7.)), fine = noise(q * vec3(19., 9., 19.) - vec3(0., uTime * 2., 0.));
  float reach = (1. - pow(abs(c.x), 2.6)) * (1. - c.y * c.y) * (.12 + 1.15 * wide * wide + .35 * fine);
  return smoothstep(0., .3, reach - p.y);
}
void main() {
  vec3 way = normalize(vAt - vFrom), far = (step(0., way) - vAt) / way;
  float deep = min(far.x, min(far.y, far.z)), step_ = deep / 20.;
  vec4 sum = vec4(0.);
  for (int i = 0; i < 20; i++) {
    vec3 p = vAt + way * step_ * (float(i) + .5);
    float h = heat(p), t = h * (1.15 - p.y);
    vec3 color = mix(mix(vec3(.85, .13, .01), vec3(1., .5, .06), smoothstep(.15, .6, t)), vec3(1., .9, .55), smoothstep(.6, 1.05, t));
    float a = (1. - exp(-h * step_ * 9.)) * (1. - sum.a);
    sum += vec4(color, 1.) * a;
  }
  gl_FragColor = vec4(sum.rgb * uDim, sum.a);
}`;

/** Black, with the embers in the cracks. */
const LOG = /* glsl */ `${NOISE}
uniform float uTime, uDim; varying vec3 vAt;
void main() {
  float ember = noise(vAt * vec3(60., 25., 60.)) + .12 * sin(uTime * 1.7 + vAt.y * 30.);
  gl_FragColor = vec4(mix(vec3(.1, .06, .045), vec3(1., .3, .04), smoothstep(.55, .95, ember)) * uDim, 1.);
}`;
/** Middle of each log in the box, and how it is turned: metres and radians. */
const LOGS = [
  { x: -0.11, y: 0.05, z: 0.08, turn: 0.35, tilt: 0 },
  { x: 0.1, y: 0.05, z: -0.05, turn: -0.3, tilt: 0 },
  { x: 0, y: 0.13, z: 0.02, turn: 0.9, tilt: 0.12 },
];

function material(kind: Effect["kind"] | "log", size: THREE.Vector3) {
  const isFire = kind === "fire";
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: { fire: FIRE, screen: SCREEN, log: LOG }[kind],
    uniforms: {
      uCut: uniforms.uCut,
      uCutAxis: uniforms.uCutAxis,
      uTime: uniforms.uTime,
      uBase: { value: new THREE.Vector3() },
      uDim: { value: 1 },
      uSize: { value: size },
      uPicture: { value: kind === "screen" ? drawScreen() : null },
    },
    ...(isFire && { transparent: true, premultipliedAlpha: true, depthWrite: false }),
  });
}

/** What the objects of a level show while they are on: a screen that lights up, a fire that burns. follow: where a point of an object is now. */
export function createEffects(level: LevelMesh, follow: (element: string, point: Point) => Point) {
  const drawn = new Map<Effect, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>();
  let on: ReadonlySet<string> = new Set(),
    away: ReadonlySet<string> = new Set(),
    burning = false;

  function build({ kind, corners }: Effect) {
    const [corner, right, out, up] = corners.map((c) => new THREE.Vector3(...c)) as [
        THREE.Vector3,
        THREE.Vector3,
        THREE.Vector3,
        THREE.Vector3,
      ],
      size = new THREE.Vector3(corner.distanceTo(right), corner.distanceTo(up), corner.distanceTo(out)),
      shape = kind === "fire" ? new THREE.BoxGeometry() : new THREE.PlaneGeometry();
    shape.translate(0.5, 0.5, kind === "fire" ? 0.5 : 1);
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(shape, material(kind, size));
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 3; // also behind the glass of a stove
    if (kind === "fire")
      mesh.onBeforeRender = () => {
        burning = true;
      };
    if (kind === "fire" && size.z > 0.3) mesh.add(...logs(mesh, size));
    level.group.add(mesh);
    return mesh;
  }
  /** Under the flames of a fireplace; behind the glass of a stove there is no room. */
  function logs(fire: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>, size: THREE.Vector3) {
    const wood = material("log", size),
      stretched = new THREE.Matrix4().makeScale(1 / size.x, 1 / size.y, 1 / size.z); // the box is one metre a side
    Object.assign(wood.uniforms, { uDim: fire.material.uniforms.uDim, uBase: fire.material.uniforms.uBase });
    return LOGS.map(({ x, y, z, turn, tilt }) => {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.42, 10), wood);
      log.matrixAutoUpdate = false;
      log.matrix
        .makeRotationFromEuler(new THREE.Euler(0, turn, Math.PI / 2 + tilt, "YXZ"))
        .setPosition(size.x / 2 + x, y, size.z / 2 + z)
        .premultiply(stretched);
      return log;
    });
  }
  function stand({ element, corners }: Effect, mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>) {
    const [corner, ...ends] = corners.map((c) => new THREE.Vector3(...follow(element, c))) as [
        THREE.Vector3,
        ...THREE.Vector3[],
      ],
      [right, out, up] = ends.map((e) => e.sub(corner)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    mesh.matrix.makeBasis(right, up, out).setPosition(corner);
    mesh.matrixWorldNeedsUpdate = true;
    const { scale, center, pieces } = level.file,
      first = pieces[element]?.[0]?.[0] ?? 0;
    mesh.material.uniforms
      .uBase!.value.fromBufferAttribute(level.shape.anchor, first)
      .multiplyScalar(scale)
      .add(new THREE.Vector3(...center));
  }
  function light() {
    for (const [{ element }, { material }] of drawn) {
      const first = level.file.pieces[element]?.[0]?.[0] ?? 0;
      material.uniforms.uDim!.value = DIM + (1 - DIM) * level.lightTo.getW(first);
    }
  }
  /** Each one is made the first time it is on. */
  function show() {
    for (const effect of level.file.effects ?? []) {
      const visible = on.has(effect.element) && !away.has(effect.element);
      let mesh = drawn.get(effect);
      if (!mesh && !visible) continue;
      if (!mesh) {
        mesh = build(effect);
        drawn.set(effect, mesh);
      }
      mesh.visible = visible;
      if (visible) stand(effect, mesh);
    }
    light();
  }
  return {
    /** After something was moved. gone: what is not there, or is seen through. */
    arrange(gone: ReadonlySet<string>) {
      away = gone;
      show();
    },
    turnOn(elements: ReadonlySet<string>) {
      on = elements;
      show();
    },
    light,
    /** Lights what is around the fires, a little more or less at every moment. seconds: null when nothing has to move. */
    glow(seconds: number | null) {
      const fires = [...drawn].filter(([{ kind }, { visible }]) => kind === "fire" && visible).map(([, mesh]) => mesh);
      for (let i = 0; i < FIRES; i++) {
        const fire = fires[i],
          at = uniforms.uFires.value[i]!;
        at.w = 0;
        if (!fire) continue;
        const { x: width, y: height } = fire.material.uniforms.uSize!.value,
          t = (seconds ?? 0) * 9 + i * 40,
          middle = new THREE.Vector3(0.5, 0.35, 0.7).applyMatrix4(fire.matrix);
        at.set(...middle.toArray(), Math.sqrt(width * height) * (1 + 0.1 * Math.sin(t) + 0.08 * Math.sin(t * 2.7)));
        uniforms.uFireWays.value[i]!.setFromMatrixColumn(fire.matrix, 2).normalize();
      }
    },
    /** Middle of what is seen when it is on: its marker goes above, not over it. */
    middleOf(element: string): Point | null {
      const effect = level.file.effects?.find((e) => e.element === element);
      if (!effect) return null;
      const [corner, ...ends] = effect.corners.map((c) => follow(element, c)) as [Point, ...Point[]];
      return corner.map((c, axis) => c + ends.reduce((sum, end) => sum + (end[axis]! - c) / 2, 0)) as Point;
    },
    /** Whether a fire was in the picture since the last time it was asked. */
    isBurning() {
      const was = burning;
      burning = false;
      return was;
    },
    dispose() {
      for (const effect of drawn.values())
        effect.traverse((o) => {
          const { geometry, material } = o as typeof effect;
          geometry.dispose();
          material.uniforms.uPicture!.value?.dispose();
          material.dispose();
        });
    },
  };
}
