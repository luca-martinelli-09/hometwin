import type { LevelMesh } from "./levelMesh.ts";

export interface Hit {
  /** How far along the direction. */
  t: number;
  /** Its three vertices, and how much each counts at the point that was hit. */
  vertices: [number, number, number];
  weights: [number, number, number];
}
type Accepts = (vertex: number, t: number) => boolean;

/** The nearest triangle in front of a point of the scene. Goes through every triangle (Möller-Trumbore): not for every picture. */
export function nearestHit(
  { positions: P, solid, glass, file: { scale, center } }: LevelMesh,
  origin: readonly number[],
  direction: readonly number[],
  accepts: Accepts,
  { far = Number.POSITIVE_INFINITY, glass: withGlass = true } = {},
): Hit | null {
  const k = 32767 / scale,
    [ox, oy, oz] = origin.map((v, i) => (v - center[i]!) * k) as [number, number, number],
    [vx, vy, vz] = direction.map((v) => v * k) as [number, number, number];
  let best: Hit | null = null,
    nearest = far;
  for (const I of withGlass ? [solid, glass] : [solid])
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i]! * 3,
        b = I[i + 1]! * 3,
        c = I[i + 2]! * 3,
        ax = P[a]!,
        ay = P[a + 1]!,
        az = P[a + 2]!,
        ux = P[b]! - ax,
        uy = P[b + 1]! - ay,
        uz = P[b + 2]! - az,
        wx = P[c]! - ax,
        wy = P[c + 1]! - ay,
        wz = P[c + 2]! - az,
        hx = vy * wz - vz * wy,
        hy = vz * wx - vx * wz,
        hz = vx * wy - vy * wx,
        det = ux * hx + uy * hy + uz * hz;
      if (!det) continue;
      const sx = ox - ax,
        sy = oy - ay,
        sz = oz - az,
        e = (sx * hx + sy * hy + sz * hz) / det;
      if (e < 0 || e > 1) continue;
      const qx = sy * uz - sz * uy,
        qy = sz * ux - sx * uz,
        qz = sx * uy - sy * ux,
        f = (vx * qx + vy * qy + vz * qz) / det;
      if (f < 0 || e + f > 1) continue;
      const t = (wx * qx + wy * qy + wz * qz) / det;
      if (t <= 0 || t >= nearest || !accepts(I[i]!, t)) continue;
      nearest = t;
      best = { t, vertices: [I[i]!, I[i + 1]!, I[i + 2]!], weights: [1 - e - f, e, f] };
    }
  return best;
}
