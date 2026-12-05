import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, Search, Sprout, X } from "lucide-react";
import MapView from "../components/MapView";
import { geocode, type GeocodeResult } from "../lib/data/geocode";
import { cropLabel, type RpgFeature } from "../lib/data/rpg";
import { areaHa, centroidOf } from "../lib/geo";
import { buildParcelProfile } from "../../Soildata/profile";
import { recommendCrops, type RecommendationObjective } from "../../Recommendation";
import { downloadReportPdf } from "../../ReportPdf";

type ProfileData = Awaited<ReturnType<typeof buildParcelProfile>>;

export default function ExplorePage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [focus, setFocus] = useState<{ lon: number; lat: number; zoom?: number; key: number } | null>(null);
  const [selected, setSelected] = useState<RpgFeature | null>(null);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [pending, setPending] = useState<string[]>([]);
  const [objective, setObjective] = useState<RecommendationObjective>("rendement");
  const [irrigated, setIrrigated] = useState(false);
  const [includeNiche, setIncludeNiche] = useState(false);
  const [phInput, setPhInput] = useState("");

  const phOverride = useMemo(() => {
    const v = parseFloat(phInput.replace(",", "."));
    return Number.isFinite(v) && v >= 3 && v <= 10 ? v : null;
  }, [phInput]);

  const recommendations = useMemo(() => {
    if (!profile || pending.length > 0) return null;
    return recommendCrops(profile, objective, { irrigated, includeNiche, phOverride });
  }, [profile, pending, objective, irrigated, includeNiche, phOverride]);

  const skipSearch = useRef(false);
  useEffect(() => {
    if (skipSearch.current) {
      skipSearch.current = false;
      return;
    }
    if (query.trim().length < 3) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      setSearching(true);
      geocode(query)
        .then(setResults)
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!selected) {
      setProfile(null);
      setPending([]);
      return;
    }
    let cancelled = false;
    const [lon, lat] = centroidOf(selected.geometry);
    const ha = selected.properties.surf_parc || areaHa(selected.geometry);

    buildParcelProfile(
      {
        id_parc: selected.properties.id_parcel,
        lat,
        lon,
        geometry: selected.geometry,
        surface_ha: ha,
        surface_m2: Math.round(ha * 10000),
        culture: cropLabel(selected.properties.code_cultu),
        gc_rpg: selected.properties.code_group,
        source: selected.properties.source ?? "RPG Officiel (PAC)",
      },
      (partial, pend) => {
        if (!cancelled) {
          setProfile(partial);
          setPending(pend);
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [selected]);

  const downloadJson = () => {
    if (!profile) return;
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `parcel_profile_${profile.parcel.id_parc ?? "parcelle"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadRecommendations = () => {
    if (!recommendations) return;
    const blob = new Blob([JSON.stringify(recommendations, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `recommendations_${recommendations.parcel_id ?? "parcelle"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = () => {
    if (!profile || !recommendations) return;
    downloadReportPdf({
      profile,
      recommendations,
      geometry: selected?.geometry ?? null,
    });
  };

  return (
    <div className="explore">
      <div className="map-stage">
        <div className="search-wrap">
          <div className="search">
            <Search size={16} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher une adresse, commune, lieu-dit…"
            />
            {query && (
              <button
                className="btn ghost icon sm"
                onClick={() => {
                  setQuery("");
                  setResults([]);
                }}
                aria-label="Effacer"
              >
                <X size={14} />
              </button>
            )}
          </div>
          {results.length > 0 && (
            <div className="search-results">
              {results.map((r, i) => (
                <button
                  key={i}
                  className="search-item"
                  onClick={() => {
                    skipSearch.current = true;
                    setQuery(r.label);
                    setResults([]);
                    setFocus({ lon: r.lon, lat: r.lat, zoom: 15.5, key: Date.now() });
                  }}
                >
                  <b>{r.label}</b>
                  {r.context && <span>{r.context}</span>}
                </button>
              ))}
            </div>
          )}
          {searching && <div className="search-hint">Recherche…</div>}
        </div>

        <MapView
          parcels={[]}
          selectedId={selected?.properties.id_parcel}
          showRpg={true}
          focus={focus}
          onSelectRpg={(f) => setSelected(f)}
        />
      </div>

      {selected && (
        <aside className="side-panel">
          <div className="panel-head">
            <div>
              <h2>{cropLabel(selected.properties.code_cultu)}</h2>
              <div className="muted">
                {(selected.properties.surf_parc || areaHa(selected.geometry)).toFixed(2)} ha ·{" "}
                {selected.properties.source ?? "RPG Officiel (PAC)"}
              </div>
            </div>
            <button className="btn ghost icon sm" onClick={() => setSelected(null)} aria-label="Fermer">
              <X size={16} />
            </button>
          </div>

          <div className="panel-body">
            {profile && (
              <>
                <div className="kv-section">
                  <h3>Parcelle</h3>
                  <div className="kv"><span>ID</span><b>{profile.parcel.id_parc ?? "—"}</b></div>
                  <div className="kv"><span>GPS (lat, lon)</span><b>{profile.parcel.lat.toFixed(5)}, {profile.parcel.lon.toFixed(5)}</b></div>
                  <div className="kv"><span>Surface</span><b>{profile.parcel.surface_ha ?? "—"} ha ({profile.parcel.surface_m2?.toLocaleString("fr-FR") ?? "—"} m²)</b></div>
                </div>

                <div className="kv-section">
                  <h3>Sol {pending.includes("soil") ? "· chargement…" : ""}</h3>
                  <div className="kv"><span>pH</span><b>{pending.includes("soil") ? "…" : (profile.soil.ph ?? "—")}</b></div>
                  <div className="kv"><span>Texture</span><b>{pending.includes("soil") ? "…" : (profile.soil.texture.texture_class ?? "—")}</b></div>
                  <div className="kv">
                    <span>Argile / Limon / Sable</span>
                    <b>
                      {pending.includes("soil")
                        ? "…"
                        : `${profile.soil.texture.clay_pct ?? "—"}% / ${profile.soil.texture.silt_pct ?? "—"}% / ${profile.soil.texture.sand_pct ?? "—"}%`}
                    </b>
                  </div>
                  <div className="kv"><span>Drainage</span><b>{pending.includes("soil") ? "…" : (profile.soil.drainage.class ?? "—")}</b></div>
                  <div className="kv"><span>Réserve utile (RU)</span><b>{pending.includes("soil") ? "…" : `${profile.soil.drainage.available_water_capacity_mm ?? "—"} mm`}</b></div>
                  <div className="kv"><span>Hydromorphie</span><b>{pending.includes("soil") ? "…" : (profile.soil.drainage.hydromorphic == null ? "—" : profile.soil.drainage.hydromorphic ? "Oui" : "Non")}</b></div>
                  <div className="kv"><span>Pierrosité</span><b>{pending.includes("soil") ? "…" : `${profile.soil.depth_and_stoniness.coarse_fragments_pct ?? "—"} %`}</b></div>
                  <div className="kv"><span>Matière organique</span><b>{pending.includes("soil") ? "…" : `${profile.soil.fertility.organic_matter_pct ?? "—"} %`}</b></div>
                  <div className="kv"><span>Carbone organique</span><b>{pending.includes("soil") ? "…" : `${profile.soil.fertility.organic_carbon_g_kg ?? "—"} g/kg`}</b></div>
                  <div className="kv"><span>Azote (N)</span><b>{pending.includes("soil") ? "…" : `${profile.soil.fertility.nitrogen_g_kg ?? "—"} g/kg`}</b></div>
                  <div className="kv"><span>CEC</span><b>{pending.includes("soil") ? "…" : `${profile.soil.fertility.cec_cmol_kg ?? "—"} cmol/kg`}</b></div>
                  <div className="kv"><span>Densité apparente</span><b>{pending.includes("soil") ? "…" : `${profile.soil.compaction.bulk_density_g_cm3 ?? "—"} g/cm³`}</b></div>
                </div>

                <div className="kv-section">
                  <h3>Climat (10 ans) {pending.includes("climate") ? "· chargement…" : ""}</h3>
                  <div className="kv"><span>Température moyenne</span><b>{pending.includes("climate") ? "…" : `${profile.climate.temperatures.annual_mean_c ?? "—"} °C`}</b></div>
                  <div className="kv">
                    <span>Extrêmes min / max</span>
                    <b>
                      {pending.includes("climate")
                        ? "…"
                        : `${profile.climate.temperatures.min_extreme_c ?? "—"} °C / ${profile.climate.temperatures.max_extreme_c ?? "—"} °C`}
                    </b>
                  </div>
                  <div className="kv"><span>Degrés-jours été (base 10)</span><b>{pending.includes("climate") ? "…" : (profile.climate.temperatures.growing_degree_days_base10 ?? "—")}</b></div>
                  <div className="kv"><span>Degrés-jours hiver</span><b>{pending.includes("climate") ? "…" : (profile.climate.temperatures.gdd_winter_crops ?? "—")}</b></div>
                  <div className="kv"><span>Jours chauds (&gt; 32 °C)</span><b>{pending.includes("climate") ? "…" : `${profile.climate.temperatures.heat_days_per_year ?? "—"} j/an`}</b></div>
                  <div className="kv"><span>Jours de gel</span><b>{pending.includes("climate") ? "…" : `${profile.climate.frost.frost_days_per_year ?? "—"} j/an`}</b></div>
                  <div className="kv"><span>Dernier gel printemps</span><b>{pending.includes("climate") ? "…" : (profile.climate.frost.last_spring_frost_mm_dd ?? "—")}</b></div>
                  <div className="kv"><span>Premier gel automne</span><b>{pending.includes("climate") ? "…" : (profile.climate.frost.first_autumn_frost_mm_dd ?? "—")}</b></div>
                  <div className="kv"><span>Saison sans gel</span><b>{pending.includes("climate") ? "…" : `${profile.climate.frost.frost_free_days ?? "—"} j`}</b></div>
                  <div className="kv"><span>Pluviométrie annuelle</span><b>{pending.includes("climate") ? "…" : `${profile.climate.precipitation.annual_mm ?? "—"} mm`}</b></div>
                  <div className="kv">
                    <span>Pluie Pr / Ét / Au / Hi</span>
                    <b>
                      {pending.includes("climate")
                        ? "…"
                        : `${profile.climate.precipitation.seasonal_mm.spring ?? "—"} / ${profile.climate.precipitation.seasonal_mm.summer ?? "—"} / ${profile.climate.precipitation.seasonal_mm.autumn ?? "—"} / ${profile.climate.precipitation.seasonal_mm.winter ?? "—"} mm`}
                    </b>
                  </div>
                  <div className="kv"><span>Pluies intenses (&gt; 30 mm)</span><b>{pending.includes("climate") ? "…" : `${profile.climate.precipitation.heavy_rain_days_per_year ?? "—"} j/an`}</b></div>
                  <div className="kv"><span>Variabilité pluies</span><b>{pending.includes("climate") ? "…" : (profile.climate.precipitation.rain_variability ?? "—")}</b></div>
                  <div className="kv"><span>ETP annuelle</span><b>{pending.includes("climate") ? "…" : `${profile.climate.evapotranspiration.annual_etp_mm ?? "—"} mm`}</b></div>
                  <div className="kv"><span>Bilan hydrique</span><b>{pending.includes("climate") ? "…" : `${profile.climate.evapotranspiration.water_balance_mm ?? "—"} mm`}</b></div>
                  <div className="kv"><span>Déficit estival</span><b>{pending.includes("climate") ? "…" : `${profile.climate.evapotranspiration.summer_deficit_mm ?? "—"} mm`}</b></div>
                  <div className="kv"><span>Séquence sèche max</span><b>{pending.includes("climate") ? "…" : `${profile.climate.evapotranspiration.max_consecutive_dry_days ?? "—"} j/an`}</b></div>
                  <div className="kv"><span>Ensoleillement</span><b>{pending.includes("climate") ? "…" : `${profile.climate.sunshine.annual_hours ?? "—"} h/an`}</b></div>
                  <div className="kv"><span>Rayonnement solaire</span><b>{pending.includes("climate") ? "…" : `${profile.climate.sunshine.solar_radiation_mj_m2_day ?? "—"} MJ/m²/j`}</b></div>
                  <div className="kv"><span>Vent moyen / rafales</span><b>{pending.includes("climate") ? "…" : `${profile.climate.wind.mean_speed_kmh ?? "—"} / ${profile.climate.wind.max_gust_kmh ?? "—"} km/h`}</b></div>
                  <div className="kv"><span>Photopériode (hiver / été)</span><b>{profile.climate.sunshine.photoperiod_min_winter_hours} h / {profile.climate.sunshine.photoperiod_max_summer_hours} h</b></div>
                </div>

                <div className="kv-section">
                  <h3>Relief {pending.includes("relief") ? "· chargement…" : ""}</h3>
                  <div className="kv"><span>Altitude</span><b>{pending.includes("relief") ? "…" : `${profile.relief_and_environment.altitude_m ?? "—"} m`}</b></div>
                  <div className="kv"><span>Pente</span><b>{pending.includes("relief") ? "…" : `${profile.relief_and_environment.slope_pct ?? "—"} %`}</b></div>
                  <div className="kv"><span>Exposition</span><b>{pending.includes("relief") ? "…" : `${profile.relief_and_environment.aspect_deg ?? "—"} °`}</b></div>
                </div>

                <div className="kv-section">
                  <h3>Historique RPG {pending.includes("history") ? "· chargement…" : ""}</h3>
                  {pending.includes("history") ? (
                    <div className="kv"><span>Rotation</span><b>…</b></div>
                  ) : profile.history.rotation_history.length > 0 ? (
                    profile.history.rotation_history.map((h) => (
                      <div className="kv" key={h.year}>
                        <span>{h.year}</span>
                        <b>{h.label} ({h.code_cultu})</b>
                      </div>
                    ))
                  ) : (
                    <div className="kv"><span>Rotation</span><b>Aucun historique PAC</b></div>
                  )}
                </div>

                <div className="kv-section">
                  <h3>
                    <Sprout size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
                    Recommandations (Top 3 associations)
                  </h3>
                  <select
                    className="obj-select"
                    value={objective}
                    onChange={(e) => setObjective(e.target.value as RecommendationObjective)}
                  >
                    <option value="rendement">Objectif : Rendement &amp; synergies</option>
                    <option value="resilience_secheresse">Objectif : Résilience sécheresse</option>
                    <option value="zero_intrant">Objectif : Zéro intrant (azote &amp; push-pull)</option>
                    <option value="maraichage">Objectif : Maraîchage diversifié</option>
                  </select>

                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 10, fontSize: 12.5, color: "#d1d5db" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                      <input type="checkbox" checked={irrigated} onChange={(e) => setIrrigated(e.target.checked)} />
                      Irrigué
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                      <input type="checkbox" checked={includeNiche} onChange={(e) => setIncludeNiche(e.target.checked)} />
                      Filières niche
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      pH labo :
                      <input
                        type="text"
                        value={phInput}
                        onChange={(e) => setPhInput(e.target.value)}
                        placeholder={profile.soil.ph != null ? String(profile.soil.ph) : "ex. 6.8"}
                        style={{
                          width: 56,
                          padding: "3px 6px",
                          borderRadius: 6,
                          background: "rgba(255,255,255,0.06)",
                          border: "1px solid rgba(255,255,255,0.14)",
                          color: "#f3f4f6",
                          fontSize: 12,
                        }}
                      />
                    </label>
                  </div>

                  {pending.length > 0 ? (
                    <div className="muted" style={{ marginTop: 8 }}>Calcul après chargement des données…</div>
                  ) : (
                    recommendations && (
                      <div className="rec-list">
                        {recommendations.top_associations.map((assoc, idx) => (
                          <div className="rec-card" key={assoc.id}>
                            <div className="rec-head">
                              <b>#{idx + 1} {assoc.name}</b>
                              <span className="rec-score">{assoc.score}/100</span>
                            </div>
                            <div className="rec-ler">
                              LER estimé : {assoc.estimated_ler.min.toFixed(2)} – {assoc.estimated_ler.max.toFixed(2)}
                              {assoc.irrigation_needed_mm != null && (
                                <> · Eau (FAO-56) : {assoc.irrigation_needed_mm === 0 ? "autonome" : `${assoc.irrigation_needed_mm} mm`}</>
                              )}
                            </div>
                            <div className="rec-reason">{assoc.reasons[0]}</div>
                            <div className="rec-meta">{assoc.layout_suggestion}</div>
                          </div>
                        ))}
                      </div>
                    )
                  )}
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                  <button
                    className="btn primary"
                    onClick={handleDownloadPdf}
                    disabled={!recommendations}
                    style={{ width: "100%" }}
                  >
                    <FileText size={15} /> {recommendations ? "Télécharger le rapport PDF" : "Calcul en cours…"}
                  </button>
                  <button
                    className="btn ghost"
                    onClick={downloadRecommendations}
                    disabled={!recommendations}
                    style={{ width: "100%" }}
                  >
                    <Download size={15} /> Télécharger recommendations.json
                  </button>
                  <button
                    className="btn ghost"
                    onClick={downloadJson}
                    disabled={pending.length > 0}
                    style={{ width: "100%" }}
                  >
                    <Download size={15} /> {pending.length > 0 ? "Récupération en cours…" : "Télécharger parcel_profile.json"}
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
