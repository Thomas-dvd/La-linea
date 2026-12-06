/**
 * Vérification agronomique du moteur sur des parcelles réelles : construit le profil avec Soildata
 * (vraies API), lance recommendCrops et affiche, par région, le top des cultures et des associations,
 * les marges estimées face à la référence, la sécheresse et les alertes.
 *
 * Lancement : bun run scripts/verif-cas-reels.ts [--json sortie.json]
 */
import { buildParcelProfile } from "../Soildata/profile";
import { fetchSoil } from "../Soildata/soil";
import { recommendCrops, estimateAssociationEconomics, estChiffrable } from "../Recommendation";

const PARCELLES: { region: string; lat: number; lon: number }[] = [
  { region: "Pévèle (Bersée)", lat: 50.48, lon: 3.15 },
  { region: "Santerre", lat: 49.87, lon: 2.82 },
  { region: "Avesnois", lat: 50.08, lon: 3.85 },
  { region: "Beauce", lat: 48.2, lon: 1.6 },
  { region: "Champagne crayeuse", lat: 49.0, lon: 4.2 },
  { region: "Bretagne", lat: 48.1, lon: -2.8 },
  { region: "Pays de Caux", lat: 49.7, lon: 0.7 },
  { region: "Lorraine argileuse", lat: 48.9, lon: 6.3 },
  { region: "Gers", lat: 43.7, lon: 0.5 },
  { region: "Vallée du Rhône", lat: 44.9, lon: 4.9 },
  { region: "Auvergne montagne", lat: 45.6, lon: 2.9 },
  { region: "Vendée", lat: 46.6, lon: -1.3 },
];

type Meta = { fallback_sources?: string[]; errors?: Record<string, string> };

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * ISRIC limite SoilGrids à 5 requêtes par minute : on précharge le sol parcelle par parcelle, espacé et
 * avec relances, pour que buildParcelProfile le trouve dans le cache mémoire de fetchJson.
 */
async function prechargerSol(p: { region: string; lat: number; lon: number }): Promise<void> {
  for (let essai = 1; essai <= 4; essai++) {
    try {
      await fetchSoil(p.lon, p.lat, 60000);
      return;
    } catch (e) {
      console.error(`SoilGrids ${p.region}, essai ${essai} : ${(e as Error).message}`);
      await attendre(30000);
    }
  }
}

const sortie: unknown[] = [];
for (const p of PARCELLES) {
  await prechargerSol(p);
  await attendre(13000);
  const profile = await buildParcelProfile({ id_parc: p.region, lat: p.lat, lon: p.lon, surface_ha: 10 });
  const rec = recommendCrops(profile);
  const s = profile.soil;
  const c = profile.climate;
  const m = profile.metadata as typeof profile.metadata & Meta;
  console.log(`\n=== ${p.region} (${p.lat}, ${p.lon}) ===`);
  console.log(`sources: ${JSON.stringify(m.sources)} secours: ${JSON.stringify(m.fallback_sources ?? [])}`);
  if (m.errors) console.log(`erreurs: ${JSON.stringify(m.errors)}`);
  console.log(
    `sol pH ${s.ph} argile ${s.texture.clay_pct} limon ${s.texture.silt_pct} sable ${s.texture.sand_pct} (${s.texture.texture_class}) ` +
      `drainage ${s.drainage.class} RU ${s.drainage.available_water_capacity_mm} mm MO ${s.fertility.organic_matter_pct}`,
  );
  console.log(
    `climat T ${c.temperatures.annual_mean_c} °C pluie ${c.precipitation.annual_mm} mm ETP ${c.evapotranspiration.annual_etp_mm} ` +
      `déficit été ${c.evapotranspiration.summer_deficit_mm} GDD10 ${c.temperatures.growing_degree_days_base10} gel ${c.frost.frost_days_per_year} j ` +
      `altitude ${profile.relief_and_environment.altitude_m} m pente ${profile.relief_and_environment.slope_pct}%`,
  );
  console.log(`historique: ${profile.history.rotation_history.map((h) => `${h.year}:${h.code_cultu}`).join(" ") || "aucun"}`);
  console.log(`contraintes: ${rec.site_constraints.join(" | ")}`);
  console.log("cultures:");
  for (const cs of rec.top_crops.slice(0, 8)) {
    const wb = cs.water_balance;
    console.log(
      `  ${cs.score} ${cs.id} [sol ${cs.subscores.soil} clim ${cs.subscores.climate} rel ${cs.subscores.relief} rot ${cs.subscores.rotation}]` +
        (wb ? ` irrig ${wb.irrigation_needed_mm} mm, rdt ${wb.yield_retention_pct}%` : "") +
        (cs.warnings.length ? ` | alertes : ${cs.warnings.join(" ; ")}` : ""),
    );
  }
  console.log("associations:");
  const assos = [];
  for (const a of rec.top_associations.slice(0, 5)) {
    let eco = "";
    let ecoObj = null;
    if (estChiffrable(a)) {
      const e = estimateAssociationEconomics(a, profile, 10);
      ecoObj = { marge: e.grossMarginEurHa, ref: e.reference?.margeBruteEurHa ?? null, refLabel: e.referenceLabel, zone: e.agresteZone };
      eco =
        ` marge ${e.grossMarginEurHa} €/ha vs ${e.referenceLabel} ${e.reference?.margeBruteEurHa ?? "?"} €/ha` +
        ` (zone ${e.agresteZone}, rdt ${e.totalYieldQha} q)`;
    }
    console.log(
      `  ${a.score} ${a.id} (${a.species.map((x) => `${x.id}:${x.individual_score}`).join(", ")}) irrig ${a.irrigation_needed_mm ?? "-"}${eco}` +
        (a.warnings.length ? `\n      alertes : ${a.warnings.join(" ; ")}` : ""),
    );
    assos.push({ id: a.id, score: a.score, species: a.species.map((x) => x.id), warnings: a.warnings, eco: ecoObj });
  }
  sortie.push({ region: p.region, profile, top_crops: rec.top_crops, assos, constraints: rec.site_constraints });
}

const iJson = process.argv.indexOf("--json");
if (iJson > 0) await Bun.write(process.argv[iJson + 1], JSON.stringify(sortie, null, 2));
