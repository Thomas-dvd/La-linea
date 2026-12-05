import { useEffect, useRef, useState } from "react";
import { Download, Search, X } from "lucide-react";
import MapView from "../components/MapView";
import { geocode, type GeocodeResult } from "../lib/data/geocode";
import { cropLabel, type RpgFeature } from "../lib/data/rpg";
import { areaHa, centroidOf } from "../lib/geo";
import { buildParcelProfile } from "../../Soildata/profile";

type ProfileData = Awaited<ReturnType<typeof buildParcelProfile>>;

export default function ExplorePage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [focus, setFocus] = useState<{ lon: number; lat: number; zoom?: number; key: number } | null>(null);
  const [selected, setSelected] = useState<RpgFeature | null>(null);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [pending, setPending] = useState<string[]>([]);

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
                  <div className="kv"><span>Matière organique</span><b>{pending.includes("soil") ? "…" : `${profile.soil.fertility.organic_matter_pct ?? "—"} %`}</b></div>
                  <div className="kv"><span>Drainage</span><b>{pending.includes("soil") ? "…" : (profile.soil.drainage.class ?? "—")}</b></div>
                  <div className="kv"><span>Pierrosité</span><b>{pending.includes("soil") ? "…" : `${profile.soil.depth_and_stoniness.coarse_fragments_pct ?? "—"} %`}</b></div>
                </div>

                <div className="kv-section">
                  <h3>Climat (10 ans) {pending.includes("climate") ? "· chargement…" : ""}</h3>
                  <div className="kv"><span>Température moyenne</span><b>{pending.includes("climate") ? "…" : `${profile.climate.temperatures.annual_mean_c ?? "—"} °C`}</b></div>
                  <div className="kv"><span>Pluviométrie annuelle</span><b>{pending.includes("climate") ? "…" : `${profile.climate.precipitation.annual_mm ?? "—"} mm`}</b></div>
                  <div className="kv"><span>ETP annuelle</span><b>{pending.includes("climate") ? "…" : `${profile.climate.evapotranspiration.annual_etp_mm ?? "—"} mm`}</b></div>
                  <div className="kv"><span>Déficit estival</span><b>{pending.includes("climate") ? "…" : `${profile.climate.evapotranspiration.summer_deficit_mm ?? "—"} mm`}</b></div>
                  <div className="kv"><span>Jours de gel / an</span><b>{pending.includes("climate") ? "…" : `${profile.climate.frost.frost_days_per_year ?? "—"} j`}</b></div>
                </div>

                <div className="kv-section">
                  <h3>Relief {pending.includes("relief") ? "· chargement…" : ""}</h3>
                  <div className="kv"><span>Altitude</span><b>{pending.includes("relief") ? "…" : `${profile.relief_and_environment.altitude_m ?? "—"} m`}</b></div>
                  <div className="kv"><span>Pente</span><b>{pending.includes("relief") ? "…" : `${profile.relief_and_environment.slope_pct ?? "—"} %`}</b></div>
                  <div className="kv"><span>Exposition</span><b>{pending.includes("relief") ? "…" : `${profile.relief_and_environment.aspect_deg ?? "—"} °`}</b></div>
                </div>

                <button
                  className="btn primary"
                  onClick={downloadJson}
                  disabled={pending.length > 0}
                  style={{ width: "100%", marginTop: 12 }}
                >
                  <Download size={15} /> {pending.length > 0 ? "Récupération en cours…" : "Télécharger parcel_profile.json"}
                </button>
              </>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
