/**
 * Page « Informations » : sol, climat, relief et historique de la parcelle, modifiables à la main
 * (une analyse de sol de l'exploitant, par exemple). Contient aussi le résumé d'un îlot de parcelles.
 */
import { useEffect, useState } from "react";
import { Check, Loader2, Pencil, RotateCcw, X } from "lucide-react";
import type { ParcelProfile } from "../../Recommendation";
import { aspectLabel, avertissementSecours, textureClass } from "../../Soildata";
import { fmt, surfaceParcelleHa } from "../lib/geo";
import { cropLabel, RPG_LATEST, type RpgFeature } from "../lib/data/rpg";
import type { ParcelGeometry } from "../lib/types";
import { lireSaisie } from "../lib/saisieProfil";

export function ParcelSilhouette({ geometry }: Readonly<{ geometry: ParcelGeometry }>) {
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
}: Readonly<ParcelSummaryCardProps>) {
  const list = parcels && parcels.length > 0 ? parcels : [parcel];
  const isMulti = list.length > 1;
  const totalHa = list.reduce(
    (acc, p) => acc + surfaceParcelleHa(p),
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
            const pHa = surfaceParcelleHa(p);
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

interface EditDraft {
  clayPct: string;
  siltPct: string;
  sandPct: string;
  ph: string;
  organicMatterPct: string;
  cec: string;
  drainageClass: "filtrant" | "modere" | "hydromorphe";
  awcMm: string;
  coarsePct: string;
  meanTempC: string;
  annualRainMm: string;
  annualEtpMm: string;
  summerDeficitMm: string;
  frostDays: string;
  altitudeM: string;
  slopePct: string;
}

function makeDraft(profile: ParcelProfile): EditDraft {
  const s = profile.soil;
  const c = profile.climate;
  const r = profile.relief_and_environment;
  return {
    clayPct: s.texture.clay_pct != null ? String(s.texture.clay_pct) : "",
    siltPct: s.texture.silt_pct != null ? String(s.texture.silt_pct) : "",
    sandPct: s.texture.sand_pct != null ? String(s.texture.sand_pct) : "",
    ph: s.ph != null ? String(s.ph) : "",
    organicMatterPct:
      s.fertility.organic_matter_pct != null ? String(s.fertility.organic_matter_pct) : "",
    cec: s.fertility.cec_cmol_kg != null ? String(s.fertility.cec_cmol_kg) : "",
    drainageClass:
      (s.drainage.class as "filtrant" | "modere" | "hydromorphe" | null) ?? "modere",
    awcMm:
      s.drainage.available_water_capacity_mm != null
        ? String(s.drainage.available_water_capacity_mm)
        : "",
    coarsePct:
      s.depth_and_stoniness.coarse_fragments_pct != null
        ? String(s.depth_and_stoniness.coarse_fragments_pct)
        : "",
    meanTempC: c.temperatures.annual_mean_c != null ? String(c.temperatures.annual_mean_c) : "",
    annualRainMm: c.precipitation.annual_mm != null ? String(c.precipitation.annual_mm) : "",
    annualEtpMm:
      c.evapotranspiration.annual_etp_mm != null ? String(c.evapotranspiration.annual_etp_mm) : "",
    summerDeficitMm:
      c.evapotranspiration.summer_deficit_mm != null
        ? String(c.evapotranspiration.summer_deficit_mm)
        : "",
    frostDays: c.frost.frost_days_per_year != null ? String(c.frost.frost_days_per_year) : "",
    altitudeM: r.altitude_m != null ? String(r.altitude_m) : "",
    slopePct: r.slope_pct != null ? String(r.slope_pct) : "",
  };
}


interface ParcelCardProps {
  parcel: RpgFeature;
  profile: ParcelProfile | null;
  profileLoading: boolean;
  pendingSources: string[];
  onUpdateProfile?: (next: ParcelProfile) => void;
  onResetProfile?: () => void;
  isEdited?: boolean;
}

/** Bloc complet Soildata affiché à gauche quand l'onglet Informations est actif (éditable). */
export default function ParcelCard({
  parcel,
  profile,
  profileLoading,
  pendingSources,
  onUpdateProfile,
  onResetProfile,
  isEdited = false,
}: Readonly<ParcelCardProps>) {
  const [expandedHelp, setExpandedHelp] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<EditDraft | null>(null);

  useEffect(() => {
    setEditing(false);
    setDraft(null);
  }, [parcel.properties.id_parcel]);

  const toggleHelp = (key: string) =>
    setExpandedHelp((prev) => ({ ...prev, [key]: !prev[key] }));

  const startEdit = () => {
    if (!profile || profileLoading) return;
    setDraft(makeDraft(profile));
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditing(false);
    setDraft(null);
  };

  const saveEdit = () => {
    if (!profile || !draft || !onUpdateProfile) return;

    const clay = lireSaisie(draft.clayPct, profile.soil.texture.clay_pct, 0, 100);
    const silt = lireSaisie(draft.siltPct, profile.soil.texture.silt_pct, 0, 100);
    const sand = lireSaisie(draft.sandPct, profile.soil.texture.sand_pct, 0, 100);
    const computedTexture =
      clay != null && sand != null && silt != null
        ? textureClass(clay, sand, silt)
        : profile.soil.texture.texture_class;

    const ph = lireSaisie(draft.ph, profile.soil.ph, 3, 10);
    const mo = lireSaisie(draft.organicMatterPct, profile.soil.fertility.organic_matter_pct, 0, 100);
    const cec = lireSaisie(draft.cec, profile.soil.fertility.cec_cmol_kg, 0, 200);
    const awc = lireSaisie(draft.awcMm, profile.soil.drainage.available_water_capacity_mm, 0, 500);
    const coarse = lireSaisie(draft.coarsePct, profile.soil.depth_and_stoniness.coarse_fragments_pct, 0, 100);

    const meanT = lireSaisie(draft.meanTempC, profile.climate.temperatures.annual_mean_c, -30, 40);
    const annualRain = lireSaisie(draft.annualRainMm, profile.climate.precipitation.annual_mm, 0, 5000);
    const annualEtp = lireSaisie(draft.annualEtpMm, profile.climate.evapotranspiration.annual_etp_mm, 0, 3000);
    const summerDeficit = lireSaisie(
      draft.summerDeficitMm,
      profile.climate.evapotranspiration.summer_deficit_mm,
      -2000,
      2000,
    );
    const frostDays = lireSaisie(draft.frostDays, profile.climate.frost.frost_days_per_year, 0, 366);

    const alt = lireSaisie(draft.altitudeM, profile.relief_and_environment.altitude_m, -500, 5000);
    const slope = lireSaisie(draft.slopePct, profile.relief_and_environment.slope_pct, 0, 300);

    const updated: ParcelProfile = {
      ...profile,
      soil: {
        ...profile.soil,
        ph,
        texture: {
          clay_pct: clay,
          silt_pct: silt,
          sand_pct: sand,
          texture_class: computedTexture,
        },
        drainage: {
          class: draft.drainageClass,
          available_water_capacity_mm: awc,
          hydromorphic: draft.drainageClass === "hydromorphe",
        },
        depth_and_stoniness: {
          ...profile.soil.depth_and_stoniness,
          coarse_fragments_pct: coarse,
        },
        fertility: {
          ...profile.soil.fertility,
          organic_matter_pct: mo,
          cec_cmol_kg: cec,
        },
      },
      climate: {
        ...profile.climate,
        temperatures: {
          ...profile.climate.temperatures,
          annual_mean_c: meanT,
        },
        frost: {
          ...profile.climate.frost,
          frost_days_per_year: frostDays,
        },
        precipitation: {
          ...profile.climate.precipitation,
          annual_mm: annualRain,
        },
        evapotranspiration: {
          ...profile.climate.evapotranspiration,
          annual_etp_mm: annualEtp,
          water_balance_mm:
            annualRain != null && annualEtp != null
              ? Math.round(annualRain - annualEtp)
              : profile.climate.evapotranspiration.water_balance_mm,
          summer_deficit_mm: summerDeficit,
        },
      },
      relief_and_environment: {
        ...profile.relief_and_environment,
        altitude_m: alt,
        slope_pct: slope,
      },
    };

    onUpdateProfile(updated);
    setEditing(false);
    setDraft(null);
  };

  const soil = profile?.soil;
  const climate = profile?.climate;
  const relief = profile?.relief_and_environment;
  const history = profile?.history?.rotation_history ?? [];
  // Une source n'a pas répondu : ses valeurs viennent d'une autre parcelle (données de démonstration)
  const secours = avertissementSecours(profile?.metadata);

  return (
    <section className="parcel-info-panel" aria-label="Informations Soildata">
      <div className="info-panel-head">
        <p className="reco-sub">Données pédoclimatiques et historique de la parcelle</p>
        {(isEdited || (profile && onUpdateProfile)) && (
          <div className="info-edit-actions">
            {isEdited && !editing && <span className="edited-badge">Modifié</span>}
            {profile && onUpdateProfile && (!editing ? (
              <>
                {isEdited && onResetProfile && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={onResetProfile}
                    title="Revenir aux données initiales de l'API"
                  >
                    <RotateCcw size={13} />
                    <span>Réinitialiser</span>
                  </button>
                )}
                {/* Pendant le chargement, chaque source arrivée remplace le profil : une saisie serait perdue */}
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={startEdit}
                  disabled={profileLoading}
                  title={profileLoading ? "Modifiable une fois toutes les données chargées" : undefined}
                >
                  <Pencil size={13} />
                  <span>Modifier</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={cancelEdit}
                >
                  <X size={13} />
                  <span>Annuler</span>
                </button>
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={saveEdit}
                >
                  <Check size={13} />
                  <span>Enregistrer</span>
                </button>
              </>
            ))}
          </div>
        )}
      </div>

      {profileLoading && pendingSources.length > 0 && (
        <div className="details-loading">
          <Loader2 size={14} className="spin" />
          <span>Chargement Soildata ({pendingSources.join(", ")})…</span>
        </div>
      )}

      {secours && <small className="note-approche" role="note">{secours}</small>}

      {profile && (
        <div className="soil-grid">
          <div className="soil-group">
            <h3>Sol</h3>
            <dl className="kv-list">
              <div>
                <dt>Texture</dt>
                <dd>{soil?.texture.texture_class ?? "n.d."}</dd>
              </div>
              <div>
                <dt>Argile / Limon / Sable (%)</dt>
                <dd>
                  {editing && draft ? (
                    <div className="kv-triple">
                      <input
                        type="number"
                        className="kv-input"
                        step="0.5"
                        min={0}
                        max={100}
                        value={draft.clayPct}
                        onChange={(e) => setDraft({ ...draft, clayPct: e.target.value })}
                        aria-label="Argile (%)"
                        placeholder="Arg."
                      />
                      <input
                        type="number"
                        className="kv-input"
                        step="0.5"
                        min={0}
                        max={100}
                        value={draft.siltPct}
                        onChange={(e) => setDraft({ ...draft, siltPct: e.target.value })}
                        aria-label="Limon (%)"
                        placeholder="Lim."
                      />
                      <input
                        type="number"
                        className="kv-input"
                        step="0.5"
                        min={0}
                        max={100}
                        value={draft.sandPct}
                        onChange={(e) => setDraft({ ...draft, sandPct: e.target.value })}
                        aria-label="Sable (%)"
                        placeholder="Sab."
                      />
                    </div>
                  ) : soil?.texture.clay_pct != null ? (
                    `${fmt(soil.texture.clay_pct, 0)} % · ${fmt(soil.texture.silt_pct, 0)} % · ${fmt(soil.texture.sand_pct, 0)} %`
                  ) : (
                    "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>pH</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="0.1"
                      min={3.5}
                      max={9.5}
                      value={draft.ph}
                      onChange={(e) => setDraft({ ...draft, ph: e.target.value })}
                      aria-label="pH"
                    />
                  ) : (
                    fmt(soil?.ph, 2)
                  )}
                </dd>
              </div>
              <div>
                <dt>Matière organique (%)</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="0.1"
                      min={0}
                      max={40}
                      value={draft.organicMatterPct}
                      onChange={(e) =>
                        setDraft({ ...draft, organicMatterPct: e.target.value })
                      }
                      aria-label="Matière organique (%)"
                    />
                  ) : soil?.fertility.organic_matter_pct != null ? (
                    `${fmt(soil.fertility.organic_matter_pct, 1)} %`
                  ) : (
                    "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>CEC (cmol/kg)</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="0.5"
                      min={0}
                      value={draft.cec}
                      onChange={(e) => setDraft({ ...draft, cec: e.target.value })}
                      aria-label="CEC"
                    />
                  ) : soil?.fertility.cec_cmol_kg != null ? (
                    `${fmt(soil.fertility.cec_cmol_kg, 1)} cmol/kg`
                  ) : (
                    "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>Drainage</dt>
                <dd>
                  {editing && draft ? (
                    <select
                      className="kv-input"
                      value={draft.drainageClass}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          drainageClass: e.target.value as "filtrant" | "modere" | "hydromorphe",
                        })
                      }
                      aria-label="Drainage"
                    >
                      <option value="filtrant">filtrant</option>
                      <option value="modere">modere</option>
                      <option value="hydromorphe">hydromorphe</option>
                    </select>
                  ) : (
                    soil?.drainage.class ?? "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>Réserve utile (mm)</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="5"
                      min={10}
                      max={350}
                      value={draft.awcMm}
                      onChange={(e) => setDraft({ ...draft, awcMm: e.target.value })}
                      aria-label="Réserve utile (mm)"
                    />
                  ) : soil?.drainage.available_water_capacity_mm != null ? (
                    `${fmt(soil.drainage.available_water_capacity_mm, 0)} mm`
                  ) : (
                    "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>Cailloux (%)</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="1"
                      min={0}
                      max={100}
                      value={draft.coarsePct}
                      onChange={(e) => setDraft({ ...draft, coarsePct: e.target.value })}
                      aria-label="Cailloux (%)"
                    />
                  ) : soil?.depth_and_stoniness.coarse_fragments_pct != null ? (
                    `${fmt(soil.depth_and_stoniness.coarse_fragments_pct, 0)} %`
                  ) : (
                    "n.d."
                  )}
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
                <dt>Température moyenne (°C)</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="0.1"
                      value={draft.meanTempC}
                      onChange={(e) => setDraft({ ...draft, meanTempC: e.target.value })}
                      aria-label="Température moyenne"
                    />
                  ) : climate?.temperatures.annual_mean_c != null ? (
                    `${fmt(climate.temperatures.annual_mean_c, 1)} °C`
                  ) : (
                    "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>Extrêmes (min / max)</dt>
                <dd>
                  {climate?.temperatures.min_extreme_c != null
                    ? `${fmt(climate.temperatures.min_extreme_c, 1)} °C / ${fmt(climate.temperatures.max_extreme_c, 1)} °C`
                    : "n.d."}
                </dd>
              </div>
              <div>
                <dt>Précipitations / an (mm)</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="10"
                      min={0}
                      value={draft.annualRainMm}
                      onChange={(e) => setDraft({ ...draft, annualRainMm: e.target.value })}
                      aria-label="Précipitations annuelles"
                    />
                  ) : climate?.precipitation.annual_mm != null ? (
                    `${fmt(climate.precipitation.annual_mm, 0)} mm`
                  ) : (
                    "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>ETP annuelle (mm)</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="10"
                      min={0}
                      value={draft.annualEtpMm}
                      onChange={(e) => setDraft({ ...draft, annualEtpMm: e.target.value })}
                      aria-label="ETP annuelle"
                    />
                  ) : climate?.evapotranspiration.annual_etp_mm != null ? (
                    `${fmt(climate.evapotranspiration.annual_etp_mm, 0)} mm (${fmt(climate.evapotranspiration.water_balance_mm, 0)} mm)`
                  ) : (
                    "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>Déficit estival (mm)</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="5"
                      min={0}
                      value={draft.summerDeficitMm}
                      onChange={(e) =>
                        setDraft({ ...draft, summerDeficitMm: e.target.value })
                      }
                      aria-label="Déficit estival"
                    />
                  ) : climate?.evapotranspiration.summer_deficit_mm != null ? (
                    `${fmt(climate.evapotranspiration.summer_deficit_mm, 0)} mm`
                  ) : (
                    "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>Jours de gel / an</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="1"
                      min={0}
                      max={365}
                      value={draft.frostDays}
                      onChange={(e) => setDraft({ ...draft, frostDays: e.target.value })}
                      aria-label="Jours de gel"
                    />
                  ) : (
                    fmt(climate?.frost.frost_days_per_year, 0)
                  )}
                </dd>
              </div>
              <div>
                <dt>Séquence sèche max</dt>
                <dd>
                  {climate?.evapotranspiration.max_consecutive_dry_days != null
                    ? `${fmt(climate.evapotranspiration.max_consecutive_dry_days, 0)} j`
                    : "n.d."}
                </dd>
              </div>
              <div>
                <dt>Vent moyen</dt>
                <dd>
                  {climate?.wind.mean_speed_kmh != null
                    ? `${fmt(climate.wind.mean_speed_kmh, 0)} km/h`
                    : "n.d."}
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
                <dt>Altitude (m)</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="1"
                      value={draft.altitudeM}
                      onChange={(e) => setDraft({ ...draft, altitudeM: e.target.value })}
                      aria-label="Altitude"
                    />
                  ) : relief?.altitude_m != null ? (
                    `${fmt(relief.altitude_m, 0)} m`
                  ) : (
                    "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>Pente (%)</dt>
                <dd>
                  {editing && draft ? (
                    <input
                      type="number"
                      className="kv-input"
                      step="0.5"
                      min={0}
                      value={draft.slopePct}
                      onChange={(e) => setDraft({ ...draft, slopePct: e.target.value })}
                      aria-label="Pente"
                    />
                  ) : relief?.slope_pct != null ? (
                    `${fmt(relief.slope_pct, 1)} %`
                  ) : (
                    "n.d."
                  )}
                </dd>
              </div>
              <div>
                <dt>Exposition</dt>
                <dd>
                  {relief?.aspect_deg != null
                    ? `${aspectLabel(relief.aspect_deg)} (${relief.aspect_deg}°)`
                    : "n.d."}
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
