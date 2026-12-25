import type { Weather } from "../../shared/weather.ts";

export type Rgb = [number, number, number];
export interface Sky {
  zenith: Rgb;
  horizon: Rgb;
  sunColor: Rgb;
  sunLight: number /** 0 night, 1 day */;
  day: number;
  moon: boolean;
  clouds: number;
  veil: number;
  snow: number;
}

const DEG = Math.PI / 180;
/** Where it is snowing the ground is a little white, even before anybody has measured it. */
const FRESH_SNOW = 0.35;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Sun height and azimuth in degrees (0 = north, 90 = east). */
export function sunPosition(date: Date, { lat, lon }: { lat: number; lon: number }) {
  const n = date.getTime() / 864e5 - 10957.5; // days since noon of 1 January 2000
  const M = (357.529 + 0.98560028 * n) * DEG,
    L = 280.459 + 0.98564736 * n;
  const l = (L + 1.915 * Math.sin(M) + 0.02 * Math.sin(2 * M)) * DEG,
    e = (23.439 - 3.6e-7 * n) * DEG;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)),
    dec = Math.asin(Math.sin(e) * Math.sin(l));
  const H = (280.46061837 + 360.98564736629 * n + lon) * DEG - ra,
    f = lat * DEG;
  const height = Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H));
  const azimuth = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(f) - Math.sin(f) * Math.cos(H));
  return { height: height / DEG, azimuth: (((azimuth / DEG) % 360) + 360) % 360 };
}

/** Unit vector towards the sun in the scene. yAxisAzimuth: where the y axis of the plan points. */
export function sunDirection({ height, azimuth }: { height: number; azimuth: number }, yAxisAzimuth: number): Rgb {
  const d = (azimuth - yAxisAzimuth) * DEG,
    c = Math.cos(height * DEG);
  return [Math.sin(d) * c, Math.sin(height * DEG), -Math.cos(d) * c];
}

// sun height -> zenith, horizon, sun colour, sunlight, how much it is day.
// At night the moonlight is stronger than the real one: the house must always be readable.
const STAGES: [number, Rgb, Rgb, Rgb, number, number][] = [
  [-14, [0.03, 0.046, 0.1], [0.062, 0.08, 0.14], [0.55, 0.68, 1.0], 0.45, 0],
  [-6, [0.036, 0.058, 0.13], [0.12, 0.11, 0.16], [0.55, 0.68, 1.0], 0.3, 0.08],
  [-1, [0.09, 0.15, 0.32], [0.56, 0.3, 0.19], [1.0, 0.45, 0.2], 0.0, 0.35],
  [4, [0.17, 0.29, 0.56], [0.86, 0.56, 0.35], [1.0, 0.58, 0.3], 1.7, 0.75],
  [15, [0.18, 0.35, 0.7], [0.7, 0.72, 0.74], [1.0, 0.83, 0.64], 3.2, 1],
  [70, [0.15, 0.33, 0.74], [0.62, 0.73, 0.86], [1.0, 0.95, 0.88], 4.2, 1],
];

/** W/m² on the ground under a clear sky. */
const clearSky = (height: number) => 910 * Math.sin(height * DEG) - 30;

export function skyAt(height: number, w: Weather): Sky {
  const h = clamp(height, -14, 70),
    i = Math.max(
      1,
      STAGES.findIndex((s) => s[0] >= h),
    ),
    A = STAGES[i - 1]!,
    B = STAGES[i]!,
    k = (h - A[0]) / (B[0] - A[0]);
  const mix = (a: number, b: number) => a + (b - a) * k,
    mixRgb = (a: Rgb, b: Rgb) => a.map((v, j) => mix(v, b[j]!)) as Rgb;
  const n = w.clouds,
    grey = n * n * 0.92;
  const dull = (c: Rgb) => {
    const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    return c.map((v, j) => v + (l * [0.97, 1, 1.05][j]! * 1.05 - v) * grey) as Rgb;
  };
  const sun =
    w.direct !== null && w.radiation !== null && w.radiation > 20 && height > 3
      ? clamp(w.direct / (clearSky(height) * 0.85), 0, 1)
      : 1 - n ** 3;
  return {
    zenith: dull(mixRgb(A[1], B[1])),
    horizon: dull(mixRgb(A[2], B[2])),
    sunColor: mixRgb(A[3], B[3]),
    sunLight: mix(A[4], B[4]) * sun,
    day: mix(A[5], B[5]),
    moon: height < -3,
    clouds: n,
    veil: (1 - 0.18 * n * n) * (w.storm ? 0.58 : 1),
    snow: Math.max(w.snowOnGround, w.snow && !w.rain ? FRESH_SNOW : 0),
  };
}

/** Leaves of the mulberry trees through the year: how many (0-1) and how yellow. month is decimal, 0 = 1 January. */
export function foliage(month: number) {
  const ramp = (a: number, b: number) => clamp((month - a) / (b - a), 0, 1);
  return { leaves: ramp(3.3, 4.6) * (1 - ramp(10.2, 10.9)), autumn: ramp(9.7, 10.3) };
}
