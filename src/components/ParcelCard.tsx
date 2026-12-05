import { useState } from "react";
import { Loader2, X } from "lucide-react";
import type { ParcelProfile } from "../../Recommendation";
import { aspectLabel } from "../../Soildata";
import { areaHa, fmt } from "../lib/geo";
import { cropLabel, RPG_LATEST, type RpgFeature } from "../lib/data/rpg";
import type { ParcelGeometry } from "../lib/types";

export function ParcelSilhouette({ geometry }: { geometry: ParcelGeometry }) {
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const allPts = polygons.flatMap((poly) => poly[0] ?? []);
  if (allPts.length < 3) return null;

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of allPts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const w = maxX - minX || 1e-6;
  const h = maxY - minY || 1e-6;
  const pad = 6;
  const size = 56 - pad * 2;
  const scale = Math.min(size / w, size / h);
  const ox = pad + (size - w * scale) / 2;
  const oy = pad + (size - h * scale) / 2;

  return (
    <svg
      className="parcel-silhouette"
      viewBox="0 0 56 56"
      width={48}
      height={48}
      aria-hidden="true"
    >
      {polygons.map((poly, idx) => {
        const ring = poly[0];
        if (!ring || ring.length < 3) return null;
        const pts = ring
          .map(([x, y]) => {
            const px = ox + (x - minX) * scale;
            const py = 56 - (oy + (y - minY) * scale);
            return `${px.toFixed(1)},${py.toFixed(1)}`;
          })
          .join(" ");
        return <polygon key={idx} points={pts} />;
      })}
    </svg>
  );
}

interface ParcelSummaryCardProps {
  parcel: RpgFeature;
  parcels?: RpgFeature[];
  onRemoveParcel?: (id: string) => void;
  onClearParcels?: () => void;
}

/** Bloc sobre sous la carte (droite) : nom, surface, ID, source + silhouette SVG (+ îlot multi-parcelles). */
export function ParcelSummaryCard({
  parcel,
  parcels,
  onRemoveParcel,
  onClearParcels,
}: ParcelSummaryCardProps) {
  const list = parcels && parcels.length > 0 ? parcels : [parcel];
  const isMulti = list.length > 1;
  const totalHa = list.reduce(
    (acc, p) => acc + (p.properties.surf_parc > 0 ? p.properties.surf_parc : areaHa(p.geometry)),
    0,
  );
  const title = isMulti ? `Îlot · ${list.length} parcelles` : cropLabel(parcel.properties.code_cultu);
  const sourceLabel = parcel.properties.source ?? `RPG ${RPG_LATEST}`;

  return (
    <section className="block-card parcel-summary-card" aria-label="Parcelle sélectionnée">
      <div className="parcel-head-main">
        <ParcelSilhouette geometry={parcel.geometry} />
        <div className="parcel-title-wrap">
          <h2 className="parcel-title">{title}</h2>
          <p className="parcel-meta">
            <span>{fmt(totalHa, 2)} ha</span>
            <span>·</span>
            <span>{isMulti ? "Évaluation combinée" : `ID ${parcel.properties.id_parcel}`}</span>
            {!isMulti && (
              <>
                <span>·</span>
                <span>{sourceLabel}</span>
              </>
            )}
          </p>
        </div>
        {isMulti && onClearParcels && (
          <button
            type="button"
            className="parcel-clear-btn"
            onClick={onClearParcels}
            title="Tout désélectionner"
          >
            Vider
          </button>
        )}
      </div>

      {isMulti && (
        <div className="ilot-chips">
          {list.map((p) => {
            const pId = String(p.properties.id_parcel);
            const pHa = p.properties.surf_parc > 0 ? p.properties.surf_parc : areaHa(p.geometry);
            return (
              <span key={pId} className="ilot-chip">
                <span>
                  {cropLabel(p.properties.code_cultu)} ({fmt(pHa, 1)} ha)
                </span>
                {onRemoveParcel && (
                  <button
                    type="button"
                    className="ilot-chip-rm"
                    onClick={() => onRemoveParcel(pId)}
                    aria-label={`Retirer ${pId}`}
                  >
                    <X size={12} />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
}

interface ParcelCardProps {
  parcel: RpgFeature;
  profile: ParcelProfile | null;
  profileLoading: boolean;
  pendingSources: string[];
}

/** Bloc complet Soildata affiché à gauche quand l'onglet Informations est actif. */
export default function ParcelCard({
  parcel,
  profile,
  profileLoading,
  pendingSources,
}: ParcelCardProps) {
  const [expandedHelp, setExpandedHelp] = useState<Record<string, boolean>>({});
  const toggleHelp = (key: string) =>
    setExpandedHelp((prev) => ({ ...prev, [key]: !prev[key] }));

  const title = cropLabel(parcel.properties.code_cultu);
  const soil = profile?.soil;
  const climate = profile?.climate;
  const relief = profile?.relief_and_environment;
  const history = profile?.history?.rotation_history ?? [];

  return (
    <section className="block-card parcel-info-panel" aria-label="Informations Soildata">
      <div className="reco-head">
        <h2 className="reco-title">Informations · {title}</h2>
        <p className="reco-sub">Données pédoclimatiques et historique de la parcelle</p>
      </div>

      {profileLoading && pendingSources.length > 0 && (
        <div className="details-loading">
          <Loader2 size={14} className="spin" />
          <span>Chargement Soildata ({pendingSources.join(", ")})…</span>
        </div>
      )}

      {profile && (
        <div className="soil-grid">
          <div className="soil-group">
            <h3>Sol</h3>
            <dl className="kv-list">
              <div>
                <dt>Texture</dt>
                <dd>{soil?.texture.texture_class ?? "—"}</dd>
              </div>
              <div>
                <dt>Argile / Limon / Sable</dt>
                <dd>
                  {soil?.texture.clay_pct != null
                    ? `${fmt(soil.texture.clay_pct, 0)} % · ${fmt(soil.texture.silt_pct, 0)} % · ${fmt(soil.texture.sand_pct, 0)} %`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>pH</dt>
                <dd>{fmt(soil?.ph, 2)}</dd>
              </div>
              <div>
                <dt>Matière organique</dt>
                <dd>
                  {soil?.fertility.organic_matter_pct != null
                    ? `${fmt(soil.fertility.organic_matter_pct, 1)} %`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>CEC</dt>
                <dd>
                  {soil?.fertility.cec_cmol_kg != null
                    ? `${fmt(soil.fertility.cec_cmol_kg, 1)} cmol/kg`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Drainage</dt>
                <dd>{soil?.drainage.class ?? "—"}</dd>
              </div>
              <div>
                <dt>Réserve utile</dt>
                <dd>
                  {soil?.drainage.available_water_capacity_mm != null
                    ? `${fmt(soil.drainage.available_water_capacity_mm, 0)} mm`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Cailloux</dt>
                <dd>
                  {soil?.depth_and_stoniness.coarse_fragments_pct != null
                    ? `${fmt(soil.depth_and_stoniness.coarse_fragments_pct, 0)} %`
                    : "—"}
                </dd>
              </div>
            </dl>
            {expandedHelp.soil && (
              <p className="gain-details">
                La texture, le pH et la matière organique conditionnent la vie microbienne et la disponibilité des nutriments. Une réserve utile (RU) élevée et un bon drainage sécurisent la résilience face aux sécheresses ou aux excès d'eau.
              </p>
            )}
            <button
              type="button"
              className="gain-more-btn"
              style={{ marginTop: 8 }}
              onClick={() => toggleHelp("soil")}
              aria-expanded={Boolean(expandedHelp.soil)}
            >
              {expandedHelp.soil ? "Réduire" : "En savoir plus"}
            </button>
          </div>

          <div className="soil-group">
            <h3>Climat</h3>
            <dl className="kv-list">
              <div>
                <dt>Température moyenne</dt>
                <dd>
                  {climate?.temperatures.annual_mean_c != null
                    ? `${fmt(climate.temperatures.annual_mean_c, 1)} °C`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Extrêmes (min / max)</dt>
                <dd>
                  {climate?.temperatures.min_extreme_c != null
                    ? `${fmt(climate.temperatures.min_extreme_c, 1)} °C / ${fmt(climate.temperatures.max_extreme_c, 1)} °C`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Précipitations / an</dt>
                <dd>
                  {climate?.precipitation.annual_mm != null
                    ? `${fmt(climate.precipitation.annual_mm, 0)} mm`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>ETP / Bilan hydrique</dt>
                <dd>
                  {climate?.evapotranspiration.annual_etp_mm != null
                    ? `${fmt(climate.evapotranspiration.annual_etp_mm, 0)} mm (${fmt(climate.evapotranspiration.water_balance_mm, 0)} mm)`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Déficit estival</dt>
                <dd>
                  {climate?.evapotranspiration.summer_deficit_mm != null
                    ? `${fmt(climate.evapotranspiration.summer_deficit_mm, 0)} mm`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Jours de gel / an</dt>
                <dd>{fmt(climate?.frost.frost_days_per_year, 0)}</dd>
              </div>
              <div>
                <dt>Séquence sèche max</dt>
                <dd>
                  {climate?.evapotranspiration.max_consecutive_dry_days != null
                    ? `${fmt(climate.evapotranspiration.max_consecutive_dry_days, 0)} j`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Vent moyen</dt>
                <dd>
                  {climate?.wind.mean_speed_kmh != null
                    ? `${fmt(climate.wind.mean_speed_kmh, 0)} km/h`
                    : "—"}
                </dd>
              </div>
            </dl>
            {expandedHelp.climate && (
              <p className="gain-details">
                L'ETP (évapotranspiration potentielle) et le déficit estival mesurent la demande en eau des cultures. Associer plusieurs espèces permet de mieux couvrir le sol, de limiter l'évaporation directe et de répartir le risque climatique.
              </p>
            )}
            <button
              type="button"
              className="gain-more-btn"
              style={{ marginTop: 8 }}
              onClick={() => toggleHelp("climate")}
              aria-expanded={Boolean(expandedHelp.climate)}
            >
              {expandedHelp.climate ? "Réduire" : "En savoir plus"}
            </button>
          </div>

          <div className="soil-group">
            <h3>Relief & Historique</h3>
            <dl className="kv-list">
              <div>
                <dt>Altitude</dt>
                <dd>{relief?.altitude_m != null ? `${fmt(relief.altitude_m, 0)} m` : "—"}</dd>
              </div>
              <div>
                <dt>Pente</dt>
                <dd>{relief?.slope_pct != null ? `${fmt(relief.slope_pct, 1)} %` : "—"}</dd>
              </div>
              <div>
                <dt>Exposition</dt>
                <dd>
                  {relief?.aspect_deg != null
                    ? `${aspectLabel(relief.aspect_deg)} (${relief.aspect_deg}°)`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Coordonnées</dt>
                <dd>
                  {fmt(profile.parcel.lat, 4)}, {fmt(profile.parcel.lon, 4)}
                </dd>
              </div>
            </dl>

            {history.length > 0 && (
              <div className="history-strip">
                <span className="history-label">Historique RPG</span>
                <div className="history-tags">
                  {history.map((h) => (
                    <span key={h.year} className="tag">
                      {h.year} · {h.label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
