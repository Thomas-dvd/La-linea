import type { ParcelGeometry, SiteDiagnostic } from "../types";
import { centroidOf, sampleInside } from "../geo";
import { fetchClimate } from "./climate";
import { fetchRelief } from "./relief";
import { fetchSoil } from "./soil";

/** Diagnostic complet d'une parcelle : sol + climat + relief, chaque source indépendante. */
export async function runDiagnostic(geometry: ParcelGeometry): Promise<SiteDiagnostic> {
  const [lon, lat] = centroidOf(geometry);
  const [soil, climate, relief] = await Promise.allSettled([
    fetchSoil(lon, lat),
    fetchClimate(lon, lat),
    fetchRelief(sampleInside(geometry)),
  ]);
  const errors: string[] = [];
  const pick = <T,>(r: PromiseSettledResult<T>) => {
    if (r.status === "fulfilled") return r.value;
    errors.push((r.reason as Error)?.message ?? String(r.reason));
    return null;
  };
  return { soil: pick(soil), climate: pick(climate), relief: pick(relief), errors, fetchedAt: new Date().toISOString() };
}
