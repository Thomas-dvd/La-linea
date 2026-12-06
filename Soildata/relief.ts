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

/** Altitude plausible : ni valeur manquante, ni code « hors couverture » (-99999 côté IGN). */
const altitudeValide = (z: unknown): z is number => typeof z === "number" && Number.isFinite(z) && z > -1000;

/**
 * Vérifie qu'un service d'altitude a renvoyé une valeur exploitable par point demandé.
 * Une réponse vide ou plus courte donnerait une altitude et une pente NaN.
 */
function altitudesCompletes(z: unknown, attendus: number): z is number[] {
  return Array.isArray(z) && z.length === attendus && z.every(altitudeValide);
}

/**
 * Emprises (approximatives, avec marge) couvertes par le RGE ALTI : métropole, Corse et DROM.
 * Hors de ces zones, on évite un appel IGN voué à l'échec et on interroge directement Copernicus.
 */
const EMPRISES_IGN: [number, number, number, number][] = [
  [-5.8, 41.2, 10.0, 51.3], // métropole et Corse
  [-63.3, 14.2, -60.7, 16.6], // Guadeloupe, Martinique
  [-54.7, 2.0, -51.5, 6.0], // Guyane
  [55.1, -21.5, 56.0, -20.8], // La Réunion
  [44.9, -13.1, 45.4, -12.5], // Mayotte
];
export function dansEmpriseIgn(lon: number, lat: number): boolean {
  return EMPRISES_IGN.some(([w, s, e, n]) => lon >= w && lon <= e && lat >= s && lat <= n);
}

/** L'IGN répond en moins de 2 s d'habitude ; au-delà, Copernicus (repli) est plus rapide qu'une nouvelle tentative. */
const IGN_DELAI_MS = 8000;
const COPERNICUS_DELAI_MS = 10000;
/** Budget total du relief (IGN puis Copernicus), utilisé par le profil de parcelle. */
export const RELIEF_DELAI_MS = IGN_DELAI_MS + COPERNICUS_DELAI_MS + 1000;

async function elevationsIgn(pts: [number, number][]): Promise<number[]> {
  const lons = pts.map((p) => p[0].toFixed(6)).join("|");
  const lats = pts.map((p) => p[1].toFixed(6)).join("|");
  const d = await fetchJson<{ elevations?: unknown }>(
    `https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?lon=${lons}&lat=${lats}&resource=ign_rge_alti_wld&zonly=true`,
    {
      label: "Altimétrie IGN (RGE ALTI)",
      timeoutMs: IGN_DELAI_MS,
      retries: 0,
      ttlMs: 1000 * 60 * 60 * 24 * 365,
      valider: (r) => {
        if (!altitudesCompletes(r?.elevations, pts.length)) throw new Error("réponse incomplète ou hors couverture");
      },
    },
  );
  return d.elevations as number[];
}

async function elevationsCopernicus(pts: [number, number][]): Promise<number[]> {
  const lats = pts.map((p) => p[1].toFixed(5)).join(",");
  const lons = pts.map((p) => p[0].toFixed(5)).join(",");
  const d = await fetchJson<{ elevation?: unknown }>(
    `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`,
    {
      label: "Altitude Open-Meteo (Copernicus DEM)",
      timeoutMs: COPERNICUS_DELAI_MS,
      ttlMs: 1000 * 60 * 60 * 24 * 365,
      valider: (r) => {
        if (!altitudesCompletes(r?.elevation, pts.length)) throw new Error("réponse vide ou incomplète");
      },
    },
  );
  return d.elevation as number[];
}

/**
 * Relief d'une parcelle : altitude, pente et exposition ajustées sur une grille d'échantillons.
 * France : RGE ALTI® IGN (1 à 5 m). Ailleurs ou en repli : Copernicus DEM GLO-90.
 */
export async function fetchRelief(samples: [number, number][]): Promise<ReliefSummary> {
  // Open-Meteo accepte au plus 100 points par requête
  const pts = samples.slice(0, 100);
  if (!pts.length) throw new Error("Relief : aucun point à interroger");
  const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const lon0 = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  let z: number[] | null = null;
  let source = "";
  if (dansEmpriseIgn(lon0, lat0)) {
    try {
      z = await elevationsIgn(pts);
      source = "RGE ALTI® (IGN), résolution 1 à 5 m, pente par ajustement de plan";
    } catch {
      /* hors couverture ou service indisponible : repli Copernicus ci-dessous */
    }
  }
  if (!z) {
    z = await elevationsCopernicus(pts);
    source = "Copernicus DEM GLO-90 via Open-Meteo, pente par ajustement de plan";
  }
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110540;
  const alt = z;
  const xyz = pts.map((p, i) => ({ x: (p[0] - lon0) * kx, y: (p[1] - lat0) * ky, z: alt[i] }));
  const { slopePct, aspectDeg } = fitPlane(xyz);
  return {
    elevationM: alt.reduce((a, b) => a + b, 0) / alt.length,
    slopePct,
    aspectDeg,
    aspectLabel: aspectLabel(aspectDeg),
    source,
  };
}
