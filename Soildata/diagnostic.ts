import type { ParcelGeometry, SiteDiagnostic } from "../src/lib/types";
import { centroidOf, sampleInside } from "../src/lib/geo";
import { fetchClimate } from "./climate";
import { fetchRelief } from "./relief";
import { fetchSoil } from "./soil";

export type DiagnosticSource = "soil" | "climate" | "relief";

/** Diagnostic partiel : sources encore en attente de réponse. */
export interface PartialDiagnostic extends SiteDiagnostic {
  pending: DiagnosticSource[];
}

/**
 * Diagnostic complet d'une parcelle : sol + climat + relief, chaque source indépendante.
 * `onPartial` est appelé à chaque source reçue (SoilGrids peut prendre > 30 s) pour un affichage progressif.
 */
export async function runDiagnostic(geometry: ParcelGeometry, onPartial?: (d: PartialDiagnostic) => void): Promise<SiteDiagnostic> {
  const [lon, lat] = centroidOf(geometry);
  const state: PartialDiagnostic = { soil: null, climate: null, relief: null, errors: [], fetchedAt: "", pending: ["soil", "climate", "relief"] };
  const track = <K extends DiagnosticSource>(key: K, p: Promise<NonNullable<SiteDiagnostic[K]>>) =>
    p
      .then((v) => {
        (state as SiteDiagnostic)[key] = v;
      })
      .catch((e: unknown) => {
        state.errors.push((e as Error)?.message ?? String(e));
      })
      .finally(() => {
        state.pending = state.pending.filter((k) => k !== key);
        if (state.pending.length) onPartial?.({ ...state, errors: [...state.errors], fetchedAt: new Date().toISOString() });
      });
  await Promise.all([
    track("soil", fetchSoil(lon, lat)),
    track("climate", fetchClimate(lon, lat)),
    track("relief", fetchRelief(sampleInside(geometry))),
  ]);
  return { soil: state.soil, climate: state.climate, relief: state.relief, errors: state.errors, fetchedAt: new Date().toISOString() };
}
