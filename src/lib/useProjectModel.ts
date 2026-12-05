import { useEffect, useMemo, useState } from "react";
import { CROPS } from "./engine/crops";
import { assessCrop } from "./engine/suitability";
import { profileForParcel } from "./engine/programme2/profile";
import { ProjectModel, historyFromProfile, syntheticYears } from "./engine/projet";
import { fetchWeatherYears, type WeatherYears } from "./data/weatherYears";
import { effectiveDiagnostic } from "./soilAnalysis";
import { useStore } from "./store";
import type { Parcel, SiteDiagnostic } from "./types";

export interface ProjectModelState {
  model: ProjectModel | null;
  /** Année de récolte de la prochaine campagne */
  firstHarvestYear: number;
  weather: { source: string; years: number; synthetic: boolean } | null;
  loadingWeather: boolean;
}

/**
 * Modèle de projection d'une parcelle : diagnostic (sol, climat moyen, relief), météo réelle année
 * par année, hypothèses économiques et rendements mesurés de l'exploitant.
 */
export function useProjectModel(parcel: Parcel | undefined, rawDiag: SiteDiagnostic | null): ProjectModelState {
  const { campaigns, assumptions } = useStore();
  const [weather, setWeather] = useState<{ id: string; data: WeatherYears | null } | null>(null);
  const [loadingWeather, setLoading] = useState(false);

  useEffect(() => {
    if (!parcel) return;
    let alive = true;
    setLoading(true);
    fetchWeatherYears(parcel.geometry)
      .then((data) => alive && setWeather({ id: parcel.id, data }))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [parcel?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(() => {
    const thisYear = new Date().getFullYear();
    if (!parcel || !rawDiag?.soil || !rawDiag.climate) return { model: null, firstHarvestYear: thisYear + 1, weather: null, loadingWeather };
    const diag = effectiveDiagnostic(parcel, rawDiag);
    const profile = profileForParcel(parcel, diag);
    const last = historyFromProfile(profile)[0]?.year;
    const firstHarvestYear = Math.max(thisYear + (new Date().getMonth() >= 7 ? 1 : 0), (last ?? thisYear) + 1);
    const real = weather?.id === parcel.id ? weather.data : null;
    if (!real && loadingWeather) return { model: null, firstHarvestYear, weather: null, loadingWeather };
    const years = real?.years ?? syntheticYears(profile, diag.climate!.rainVariability);
    const measured: Record<string, number[]> = {};
    campaigns
      .filter((c) => c.parcelId === parcel.id && c.yieldTPerHa > 0)
      .forEach((c) => (measured[c.cropId] = [...(measured[c.cropId] ?? []), c.yieldTPerHa]));
    // Cultures sans fiche FAO EcoCrop : facteurs hors eau du modèle d'adéquation de l'application
    const fallbackFactor = Object.fromEntries(
      CROPS.map((c) => {
        const s = assessCrop(c, diag, parcel.irrigable);
        return [c.id, s.factors.filter((f) => f.label !== "Alimentation en eau").reduce((p, f) => p * f.factor, 1)];
      }),
    );
    if (!years.length) return { model: null, firstHarvestYear, weather: null, loadingWeather };
    const model = new ProjectModel({
      profile,
      years,
      irrigable: parcel.irrigable,
      assumptions,
      measuredYields: Object.fromEntries(Object.entries(measured).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length])),
      fallbackFactor,
    });
    return {
      model,
      firstHarvestYear,
      weather: real
        ? { source: real.source, years: real.years.length, synthetic: false }
        : { source: `Années simulées à partir du climat moyen (${diag.climate!.source}) et de la variabilité de la pluie`, years: years.length, synthetic: true },
      loadingWeather,
    };
  }, [parcel, rawDiag, weather, loadingWeather, campaigns, assumptions]);
}
