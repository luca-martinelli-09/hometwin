import * as THREE from "three";

/** Heights of the cut walls in metres, far and near side of the house. */
export const CUT_HIGH = 2.45,
  CUT_LOW = 1.1;
/** Added to anchor.w of what one sees through. */
export const SEE_THROUGH_FLAG = 16;
const SEE_THROUGH = 0.35;
/** The most light a vertex can store. */
export const FULL = 4;

/** How many fires light what is around them. */
export const FIRES = 2;

/** Shared by every material: changing a value here changes the whole picture. */
export const uniforms = {
  uFade: { value: 1 },
  uSkyLight: { value: new THREE.Color(1, 1, 1) },
  /** Direction of view on the ground (x, z), where the house starts along it and how deep it is. */
  uCutAxis: { value: new THREE.Vector4(1, 0, 0, 1) },
  /** Floor height, far cut, near cut. */
  uCut: { value: new THREE.Vector3(0, 1e6, 1e6) },
  uSection: { value: new THREE.Color() },
  uSnow: { value: 0 },
  uLeaves: { value: 1 },
  uAutumn: { value: 0 },
  /** Centre on the ground, where the fade starts and ends. */
  uEdge: { value: new THREE.Vector4(0, 0, 1e6, 2e6) },
  uShadowCut: { value: 1e6 },
  uCenter: { value: new THREE.Vector3() },
  uScale: { value: 1 },
  /** Seconds, for what moves by itself. */
  uTime: { value: 0 },
  /** The fires that burn: where, and how much light they give; then where they look. */
  uFires: { value: Array.from({ length: FIRES }, () => new THREE.Vector4()) },
  uFireWays: { value: Array.from({ length: FIRES }, () => new THREE.Vector3()) },
};

/** How high the walls reach over a point of the ground. */
export const CUT = /* glsl */ `
uniform vec4 uCutAxis; uniform vec3 uCut;
float cutHeight(vec2 p) { return uCut.x + mix(uCut.z, uCut.y, clamp((dot(p, uCutAxis.xy) - uCutAxis.z) / uCutAxis.w, 0., 1.)); }`;
// anchor.xyz: base of the object, or trunk of a leaf; anchor.w: 1 cut, 2 cut and closed, 8 leaf, 16 see-through (added up)
const VERTEX = /* glsl */ `${CUT}
attribute vec4 anchor, lightFrom, lightTo; attribute float sky;
uniform float uFade, uScale, uLeaves, uAutumn, uShadowCut; uniform vec3 uCenter;
varying vec3 vWorld; varying vec4 vLight; varying float vSky; varying float vCut;
float flags() { return floor(anchor.w + .5); }
bool isCut() { return mod(flags(), 4.) > 0.; }
bool isLeaf() { return mod(flags(), 16.) > 7.5; }
bool isSeeThrough() { return flags() > 15.5; }`;
/** Only in front of it and not far: there are no shadows, and behind a fireplace there is another room. */
const FIRELIGHT = /* glsl */ `
uniform vec4 uFires[${FIRES}]; uniform vec3 uFireWays[${FIRES}];
vec3 fireLight(vec3 p, vec3 n) {
  float sum = 0.;
  for (int i = 0; i < ${FIRES}; i++) {
    vec3 d = uFires[i].xyz - p;
    float r = length(d), near = max(0., 1. - r * r / 7.);
    sum += uFires[i].w * near * near / (.35 + r * r) * smoothstep(-.55, .1, dot(-d, uFireWays[i])) * max(0., .2 + .8 * dot(n, d / r));
  }
  return sum * vec3(1., .36, .08);
}`;
const LEAVES = "#include <begin_vertex>\nif (isLeaf()) transformed = mix(anchor.xyz, transformed, uLeaves);"; // crowns shrink in winter

/** see-through: what the owner hid, in the editor. The other materials leave it out. */
function houseMaterial(kind: "solid" | "glass" | "see-through") {
  const glass = kind === "glass",
    solid = kind === "solid",
    drawn = kind === "see-through" ? "true" : "!isSeeThrough()";
  const m = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: !solid,
    depthWrite: solid,
    ...(solid && { blending: THREE.NoBlending }),
    ...(kind === "see-through" && { opacity: SEE_THROUGH }),
  });
  m.customProgramCacheKey = () => kind; // three.js compares only the text of the function below
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX}`)
      .replace(
        "#include <color_vertex>",
        "#include <color_vertex>\nvColor.rgb = pow(vColor.rgb, vec3(2.2)); if (isLeaf()) vColor.rgb = mix(vColor.rgb, vec3(.62, .28, .05), uAutumn);",
      )
      .replace("#include <begin_vertex>", LEAVES)
      .replace(
        "#include <project_vertex>",
        /* glsl */ `#include <project_vertex>
        vWorld = (modelMatrix * vec4(transformed, 1.)).xyz; vSky = sky * sky; vCut = mod(flags(), 4.);
        vLight = mix(lightFrom, lightTo, uFade); vLight.rgb *= vLight.rgb * ${FULL.toFixed(1)};
        vec3 base = anchor.xyz * uScale + uCenter;
        if (!(${drawn}) || !isCut() && base.y > uCut.x + .9 && base.y >= cutHeight(base.xz)) gl_Position = vec4(2., 2., 2., 1.);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n${CUT}\n${FIRELIGHT}\nuniform vec3 uSkyLight, uSection; uniform vec4 uEdge; uniform float uSnow;\nvarying vec3 vWorld; varying vec4 vLight; varying float vSky; varying float vCut;`,
      )
      .replace(
        "#include <clipping_planes_fragment>",
        "#include <clipping_planes_fragment>\nfloat below_ = 1.;\nif (vCut > .5) { float q_ = cutHeight(vWorld.xz) - vWorld.y; below_ = clamp(q_ / max(fwidth(q_), 1e-5) + .5, 0., 1.); if (below_ <= 0.) discard; }",
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>\nvec3 up_ = inverseTransformDirection(normalize(vNormal), viewMatrix); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.88, .91, .96), uSnow * smoothstep(.4, .8, up_.y));${glass ? "\ndiffuseColor = vec4(mix(vec3(.10, .15, .19), diffuseColor.rgb, .2), .34 + .6 * step(1e5, uCut.y));" : ""}`,
      )
      .replace(
        "#include <lights_fragment_begin>",
        "#include <lights_fragment_begin>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * (vSky * uSkyLight + vLight.rgb + fireLight(vWorld, inverseTransformDirection(normal, viewMatrix)));",
      )
      .replace(
        "#include <opaque_fragment>",
        `${glass ? "outgoingLight += vLight.rgb * .9;" : "if (!gl_FrontFacing && vCut > 1.5) outgoingLight = uSection;"}\noutgoingLight *= mix(.42, 1., vLight.a);\n#include <opaque_fragment>`,
      )
      .replace(
        "#include <dithering_fragment>",
        "#include <dithering_fragment>\ngl_FragColor *= 1. - smoothstep(uEdge.z, uEdge.w, length(vWorld.xz - uEdge.xy));\ngl_FragColor.a *= below_;",
      );
  };
  return m;
}

/** For the sun's shadow the walls are low on every side, so it stays still while the house turns. */
function shadowMaterial() {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX}\nvarying float vHeight;`)
      .replace("#include <begin_vertex>", LEAVES)
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvHeight = (modelMatrix * vec4(transformed, 1.)).y; vCut = mod(flags(), 4.);\nif (isSeeThrough() || !isCut() && anchor.y * uScale + uCenter.y > uCut.x + uShadowCut) gl_Position = vec4(2., 2., 2., 1.);",
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uShadowCut; uniform vec3 uCut; varying float vHeight; varying float vCut;",
      )
      .replace(
        "#include <clipping_planes_fragment>",
        "#include <clipping_planes_fragment>\nif (vCut > .5 && vHeight > uCut.x + uShadowCut) discard;",
      );
  };
  return m;
}

export const solidMaterial = houseMaterial("solid"),
  glassMaterial = houseMaterial("glass"),
  seeThroughMaterial = houseMaterial("see-through"),
  sunShadowMaterial = shadowMaterial();
