import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchClimate, reinitialiserBlocageOpenMeteo, summarizeClimate, type DailySeries } from "./climate";
import { fetchRelief } from "./relief";
import { avertissementSecours, buildParcelProfile, viderCacheProfils } from "./profile";

/** Réponse JSON simulée. */
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Installe un faux fetch : chaque URL est confiée au premier routeur dont le motif correspond. */
function simulerFetch(routes: [RegExp, (url: string) => Response][]) {
  const appels: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      appels.push(url);
      const route = routes.find(([motif]) => motif.test(url));
      return route ? route[1](url) : json({ erreur: "non simulé" }, 404);
    }),
  );
  return appels;
}

/** Série journalière d'une année (2025) avec des valeurs constantes. */
function serie(jours: number): DailySeries {
  const dates = Array.from({ length: jours }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10));
  const c = (v: number) => dates.map(() => v);
  return { dates, tmax: c(20), tmin: c(5), tmean: c(12), rain: c(2), et0: c(2) };
}

/** Réponse NASA POWER d'une année complète. */
function nasaAnnee() {
  const jours: Record<string, number> = {};
  for (let i = 0; i < 365; i++) {
    const d = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10).replaceAll("-", "");
    jours[d] = 1;
  }
  const p = (v: number) => Object.fromEntries(Object.keys(jours).map((k) => [k, v]));
  return { properties: { parameter: { T2M_MAX: p(18), T2M_MIN: p(6), T2M: p(12), PRECTOTCORR: p(1.8) } } };
}

/** localStorage en mémoire, vide à chaque test (le cache climat ne doit pas fuir d'un test à l'autre). */
function stockageMemoire() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

beforeEach(() => {
  viderCacheProfils();
  reinitialiserBlocageOpenMeteo();
  vi.stubGlobal("localStorage", stockageMemoire());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("climat : aucune année complète (bug 1)", () => {
  it("summarizeClimate renvoie null au lieu d'indicateurs à 0", () => {
    expect(summarizeClimate(serie(200), "test")).toBeNull();
    expect(summarizeClimate(serie(0), "test")).toBeNull();
  });

  it("une année complète donne des indicateurs réels et une période sans tiret cadratin", () => {
    const r = summarizeClimate(serie(365), "test")!;
    expect(r.years).toBe(1);
    expect(r.periodLabel).toBe("2025–2025");
    expect(r.annualRainMm).toBeCloseTo(730);
  });

  it("fetchClimate passe à NASA POWER quand Open-Meteo n'a aucune année complète", async () => {
    const s = serie(100);
    simulerFetch([
      [/archive-api\.open-meteo/, () => json({ daily: { time: s.dates, precipitation_sum: s.rain } })],
      [/power\.larc\.nasa/, () => json(nasaAnnee())],
    ]);
    const c = await fetchClimate(2.101, 47.101);
    expect(c.source).toMatch(/NASA POWER/);
    expect(c.annualRainMm).toBeGreaterThan(0);
  });

  it("sans aucune année complète nulle part, le profil n'invente pas un climat à 0", async () => {
    simulerFetch([
      [/archive-api\.open-meteo/, () => json({ daily: { time: ["2025-01-01"] } })],
      [/power\.larc\.nasa/, () => json({ properties: { parameter: { T2M: {}, T2M_MAX: {}, T2M_MIN: {}, PRECTOTCORR: {} } } })],
    ]);
    const p = await buildParcelProfile({ id_parc: null, lat: 47.102, lon: 2.102 });
    expect(p.metadata.fallback_sources).toContain("climate");
    expect(p.climate.precipitation.annual_mm).not.toBe(0);
  });
});

describe("climat : quota Open-Meteo (429)", () => {
  it("bascule immédiatement sur NASA POWER, sans relance, et bloque Open-Meteo pour la suite", async () => {
    const stockage = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => stockage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        stockage.set(k, v);
      },
      removeItem: (k: string) => {
        stockage.delete(k);
      },
    });
    const appels = simulerFetch([
      [/archive-api\.open-meteo/, () => new Response("quota", { status: 429, headers: { "Retry-After": "60" } })],
      [/power\.larc\.nasa/, () => json(nasaAnnee())],
    ]);
    const t0 = Date.now();
    const c = await fetchClimate(2.103, 47.103);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(c.source).toMatch(/NASA POWER/);
    expect(appels.filter((u) => u.includes("open-meteo"))).toHaveLength(1);
    expect(Number(stockage.get("terra:openmeteo:bloque-jusqua"))).toBeGreaterThan(Date.now());

    // Appel suivant (autre parcelle) : Open-Meteo n'est plus interrogé
    await fetchClimate(2.203, 47.203);
    expect(appels.filter((u) => u.includes("open-meteo"))).toHaveLength(1);
  });
});

describe("relief : validation de la réponse Copernicus (bug 2)", () => {
  // Hors emprise IGN : Copernicus est interrogé directement
  const pts: [number, number][] = [
    [30.001, 40.001],
    [30.002, 40.001],
    [30.001, 40.002],
  ];

  it("une réponse vide est rejetée (et non une altitude NaN)", async () => {
    simulerFetch([[/api\.open-meteo\.com\/v1\/elevation/, () => json({ elevation: [] })]]);
    await expect(fetchRelief(pts)).rejects.toThrow(/Copernicus/);
  });

  it("une réponse plus courte que la liste des points est rejetée", async () => {
    simulerFetch([[/api\.open-meteo\.com\/v1\/elevation/, () => json({ elevation: [100, 101] })]]);
    await expect(fetchRelief(pts.map(([x, y]) => [x + 0.01, y] as [number, number]))).rejects.toThrow(/Copernicus/);
  });

  it("une réponse complète donne altitude et pente finies", async () => {
    simulerFetch([[/api\.open-meteo\.com\/v1\/elevation/, () => json({ elevation: [100, 102, 101] })]]);
    const r = await fetchRelief(pts.map(([x, y]) => [x + 0.02, y] as [number, number]));
    expect(r.elevationM).toBeCloseTo(101);
    expect(Number.isFinite(r.slopePct)).toBe(true);
    expect(r.source).toMatch(/Copernicus/);
  });

  it("en France, une réponse IGN incomplète bascule sur Copernicus", async () => {
    simulerFetch([
      [/data\.geopf\.fr/, () => json({ elevations: [120] })],
      [/api\.open-meteo\.com\/v1\/elevation/, () => json({ elevation: [130, 131, 132] })],
    ]);
    const r = await fetchRelief([
      [1.551, 48.351],
      [1.552, 48.351],
      [1.551, 48.352],
    ]);
    expect(r.source).toMatch(/Copernicus/);
    expect(r.source).not.toMatch(/—/);
  });
});

describe("profil : données de secours signalées (bug 3)", () => {
  it("toute source en échec est listée dans metadata.fallback_sources, avec un avertissement", async () => {
    simulerFetch([]); // tout répond 404
    const p = await buildParcelProfile({ id_parc: "X", lat: 10.5, lon: -20.5 });
    expect(p.metadata.fallback_sources).toEqual(expect.arrayContaining(["soil", "climate", "relief"]));
    for (const message of Object.values(p.metadata.errors ?? {})) expect(message).not.toMatch(/—/);
    expect(p.metadata.sources.soil).toMatch(/Valeur type, donnée indisponible/);
    expect(p.metadata.origins).toMatchObject({ soil: "valeur_type", climate: "valeur_type", relief: "valeur_type" });
    const texte = avertissementSecours(p.metadata);
    expect(texte).toMatch(/Valeurs types/);
    expect(texte).toMatch(/pas mesurées/);
    expect(texte).toMatch(/sol/);
    expect(texte).not.toMatch(/—/);
  });

  it("sans échec, aucun marquage, et la même parcelle redemandée n'appelle plus le réseau", async () => {
    const s = serie(365);
    const appels = simulerFetch([
      [
        /rest\.isric\.org/,
        () =>
          json({
            properties: {
              layers: ["phh2o", "clay", "sand", "silt", "soc", "nitrogen", "bdod", "cec", "cfvo"].map((name) => ({
                name,
                unit_measure: { d_factor: 10 },
                depths: [{ label: "0-5cm", range: { top_depth: 0, bottom_depth: 5 }, values: { mean: 300 } }],
              })),
            },
          }),
      ],
      [
        /archive-api\.open-meteo/,
        () =>
          json({
            daily: {
              time: s.dates,
              temperature_2m_max: s.tmax,
              temperature_2m_min: s.tmin,
              temperature_2m_mean: s.tmean,
              precipitation_sum: s.rain,
              et0_fao_evapotranspiration: s.et0,
            },
          }),
      ],
      [/data\.geopf\.fr/, (u) => json({ elevations: new URL(u).searchParams.get("lon")!.split("|").map(() => 150) })],
      [/apicarto\.ign\.fr/, () => json({ type: "FeatureCollection", features: [] })],
    ]);
    const entree = { id_parc: "Y", lat: 48.123, lon: 1.123 };
    const p = await buildParcelProfile(entree);
    expect(p.metadata.fallback_sources).toBeUndefined();
    expect(avertissementSecours(p.metadata)).toBeNull();
    expect(p.relief_and_environment.altitude_m).toBe(150);

    const n = appels.length;
    const p2 = await buildParcelProfile(entree);
    expect(appels).toHaveLength(n);
    expect(p2.soil.ph).toBe(p.soil.ph);
  });

  it("reconnaît les anciens profils mémorisés à leurs messages d'erreur", () => {
    expect(avertissementSecours({ errors: { climate: "x" } })).toMatch(/climat/);
    expect(avertissementSecours({})).toBeNull();
    expect(avertissementSecours(null)).toBeNull();
  });
});
