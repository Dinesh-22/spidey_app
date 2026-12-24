/**
 * WGS84 <-> world metres. World: +X east, +Y up, +Z south; origin at Times Square on the
 * EPSG:2263 plane (Lambert conformal conic). NAD83 and WGS84 are treated as coincident (~1 m).
 */
const A = 6378137, F = 1 / 298.257222101, E = Math.sqrt(2 * F - F * F), D = Math.PI / 180;
const FT = 1200 / 3937, FE = 984250 * FT, LON0 = -74 * D, LAT0 = (40 + 10 / 60) * D, P1 = (40 + 40 / 60) * D, P2 = (41 + 2 / 60) * D;
const m = (p: number) => Math.cos(p) / Math.sqrt(1 - (E * Math.sin(p)) ** 2);
const t = (p: number) => Math.tan(Math.PI / 4 - p / 2) / ((1 - E * Math.sin(p)) / (1 + E * Math.sin(p))) ** (E / 2);
const N = Math.log(m(P1) / m(P2)) / Math.log(t(P1) / t(P2)), FF = m(P1) / (N * t(P1) ** N), R0 = A * FF * t(LAT0) ** N;
const plane = (lon: number, lat: number): [number, number] => {
  const r = A * FF * t(lat * D) ** N, th = N * (lon * D - LON0);
  return [FE + r * Math.sin(th), R0 - r * Math.cos(th)];
};
export const ORIGIN = { lon: -73.9855, lat: 40.758 } as const;
/** World origin on the projected plane, metres. */
export const [E0, N0] = plane(ORIGIN.lon, ORIGIN.lat);
export const FEET = FT;

export function lonLatToWorld(lon: number, lat: number): { x: number; z: number } {
  const [e, n] = plane(lon, lat);
  return { x: e - E0, z: N0 - n };
}

export function worldToLonLat(x: number, z: number): { lon: number; lat: number } {
  const e = x + E0 - FE, n = R0 - (N0 - z), r = Math.sign(N) * Math.hypot(e, n), th = Math.atan2(e, n), tt = (r / (A * FF)) ** (1 / N);
  let p = Math.PI / 2 - 2 * Math.atan(tt);
  for (let i = 0; i < 6; i++) p = Math.PI / 2 - 2 * Math.atan(tt * ((1 - E * Math.sin(p)) / (1 + E * Math.sin(p))) ** (E / 2));
  return { lon: (th / N + LON0) / D, lat: p / D };
}
