import type { ReliefSummary } from "../src/lib/types";
import { fetchJson } from "./http";

const ASPECTS = ["Nord", "Nord-Est", "Est", "Sud-Est", "Sud", "Sud-Ouest", "Ouest", "Nord-Ouest"];

/**
 * Ajuste un plan z = a + b·x + c·y (moindres carrés) sur des points (x, y en mètres).
 * Renvoie pente (%) et azimut de la ligne de plus grande pente descendante.
 */
export function fitPlane(pts: { x: number; y: number; z: number }[]): { slopePct: number; aspectDeg: number | null } {
  const n = pts.length;
  if (n < 3) return { slopePct: 0, aspectDeg: null };
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  const mz = pts.reduce((s, p) => s + p.z, 0) / n;
  let sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
  for (const p of pts) {
    const dx = p.x - mx, dy = p.y - my, dz = p.z - mz;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy; sxz += dx * dz; syz += dy * dz;
  }
  const det = sxx * syy - sxy * sxy;
  if (Math.abs(det) < 1e-9) return { slopePct: 0, aspectDeg: null };
  const b = (sxz * syy - syz * sxy) / det; // dz/dx (est)
  const c = (syz * sxx - sxz * sxy) / det; // dz/dy (nord)
  const grad = Math.hypot(b, c);
  if (grad < 0.002) return { slopePct: grad * 100, aspectDeg: null };
  // Exposition = direction vers laquelle la pente descend
  const aspect = (Math.atan2(-b, -c) * 180) / Math.PI;
  return { slopePct: grad * 100, aspectDeg: (aspect + 360) % 360 };
}

export function aspectLabel(deg: number | null): string {
  if (deg == null) return "Plat";
  return ASPECTS[Math.round(deg / 45) % 8];
}

async function elevationsIgn(pts: [number, number][]): Promise<number[]> {
  const lons = pts.map((p) => p[0].toFixed(6)).join("|");
  const lats = pts.map((p) => p[1].toFixed(6)).join("|");
  const d = await fetchJson<{ elevations: number[] }>(
    `https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?lon=${lons}&lat=${lats}&resource=ign_rge_alti_wld&zonly=true`,
    { label: "Altimétrie IGN (RGE ALTI)", ttlMs: 1000 * 60 * 60 * 24 * 365 },
  );
  if (!d.elevations?.length || d.elevations.some((z) => z < -1000)) throw new Error("Hors couverture RGE ALTI");
  return d.elevations;
}

async function elevationsCopernicus(pts: [number, number][]): Promise<number[]> {
  const lats = pts.map((p) => p[1].toFixed(5)).join(",");
  const lons = pts.map((p) => p[0].toFixed(5)).join(",");
  const d = await fetchJson<{ elevation: number[] }>(
    `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`,
    { label: "Altitude Open-Meteo (Copernicus DEM)", ttlMs: 1000 * 60 * 60 * 24 * 365 },
  );
  return d.elevation;
}

/**
 * Relief d'une parcelle : altitude, pente et exposition ajustées sur une grille d'échantillons.
 * France : RGE ALTI® IGN (1–5 m). Ailleurs ou en repli : Copernicus DEM GLO-90.
 */
export async function fetchRelief(samples: [number, number][]): Promise<ReliefSummary> {
  const pts = samples.slice(0, 100);
  let z: number[];
  let source: string;
  try {
    z = await elevationsIgn(pts);
    source = "RGE ALTI® — IGN (résolution 1 à 5 m), pente par ajustement de plan";
  } catch {
    z = await elevationsCopernicus(pts);
    source = "Copernicus DEM GLO-90 via Open-Meteo, pente par ajustement de plan";
  }
  const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const lon0 = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110540;
  const xyz = pts.map((p, i) => ({ x: (p[0] - lon0) * kx, y: (p[1] - lat0) * ky, z: z[i] }));
  const { slopePct, aspectDeg } = fitPlane(xyz);
  return {
    elevationM: z.reduce((a, b) => a + b, 0) / z.length,
    slopePct,
    aspectDeg,
    aspectLabel: aspectLabel(aspectDeg),
    source,
  };
}
