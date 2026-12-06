/**
 * Page « Informations » : sol, climat, relief et historique de la parcelle, modifiables à la main
 * (une analyse de sol de l'exploitant, par exemple). Contient aussi le résumé d'un îlot de parcelles.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Check, Loader2, Pencil, RotateCcw, X } from "lucide-react";
import type { ParcelProfile } from "../../Recommendation";
import { aspectLabel, avertissementSecours, estValeurType, libelleDrainage, MENTION_VALEUR_TYPE, textureClass } from "../../Soildata";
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

/** Brouillon en cours de saisie et son setter ; `null` hors mode édition. */
interface Edition {
  draft: EditDraft;
  setDraft: (next: EditDraft) => void;
}

/** Champs numériques du brouillon (tous sauf la classe de drainage). */
type ChampNumerique = Exclude<keyof EditDraft, "drainageClass">;

interface ProprietesChampNombre {
  edition: Edition | null;
  champ: ChampNumerique;
  step: string;
  min?: number;
  max?: number;
  "aria-label": string;
  placeholder?: string;
  /** Valeur affichée hors édition. */
  children: ReactNode;
}

/** Valeur en lecture, ou champ numérique du brouillon en mode édition. */
function ChampNombre({ edition, champ, step, min, max, placeholder, children, ...rest }: Readonly<ProprietesChampNombre>) {
  if (!edition) return <>{children}</>;
  const { draft, setDraft } = edition;
  return (
    <input
      type="number"
      className="kv-input"
      step={step}
      min={min}
      max={max}
      value={draft[champ]}
      onChange={(e) => setDraft({ ...draft, [champ]: e.target.value })}
      aria-label={rest["aria-label"]}
      placeholder={placeholder}
    />
  );
}

/** Explication repliable sous un groupe de données, avec son bouton « En savoir plus ». */
function AideDepliable({ ouvert, onBasculer, children }: Readonly<{ ouvert: boolean; onBasculer: () => void; children: ReactNode }>) {
  return (
    <>
      {ouvert && <p className="gain-details">{children}</p>}
      <button type="button" className="gain-more-btn" style={{ marginTop: 8 }} onClick={onBasculer} aria-expanded={ouvert}>
        {ouvert ? "Réduire" : "En savoir plus"}
      </button>
    </>
  );
}

/** Libellé affiché quand une donnée manque. */
const ND = "n.d.";

/** Met en forme une valeur, ou renvoie « n.d. » si elle est absente. */
function siDefini(valeur: number | null | undefined, rendu: (v: number) => string): string {
  return valeur == null ? ND : rendu(valeur);
}

/** Texture « argile · limon · sable » en %, ou « n.d. » sans taux d'argile. */
function texteTexture(soil: ParcelProfile["soil"] | undefined): string {
  if (soil?.texture.clay_pct == null) return ND;
  const t = soil.texture;
  return `${fmt(t.clay_pct, 0)} % · ${fmt(t.silt_pct, 0)} % · ${fmt(t.sand_pct, 0)} %`;
}

/** ETP annuelle suivie du bilan annuel pluie moins ETP, nommé explicitement, ou « n.d. ». */
function texteEtp(climate: ParcelProfile["climate"] | undefined): string {
  const evapo = climate?.evapotranspiration;
  if (evapo?.annual_etp_mm == null) return ND;
  const etp = `${fmt(evapo.annual_etp_mm, 0)} mm`;
  if (evapo.water_balance_mm == null) return etp;
  const bilan = evapo.water_balance_mm;
  const signe = bilan > 0 ? "+" : "";
  return `${etp} · bilan pluie − ETP : ${signe}${fmt(bilan, 0)} mm`;
}

/** Mention placée à côté d'une valeur issue du profil de repli : jamais présentée comme propre à la parcelle. */
function MentionValeurType({ actif }: Readonly<{ actif: boolean }>) {
  if (!actif) return null;
  return <small className="note-approche"> ({MENTION_VALEUR_TYPE})</small>;
}

/** Ligne « Source » sous un groupe : service réellement utilisé, ou mention de valeur type. */
function LigneSource({ texte }: Readonly<{ texte: string | null | undefined }>) {
  if (!texte) return null;
  return <small className="note-approche" style={{ display: "block", marginTop: 6 }}>Source : {texte}</small>;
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


/**
 * Applique la saisie de l'exploitant au profil : chaque champ est relu et borné, la classe de texture
 * et le bilan hydrique sont recalculés quand leurs composantes sont connues.
 */
function appliquerSaisie(profile: ParcelProfile, draft: EditDraft): ParcelProfile {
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

  return {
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
    onUpdateProfile(appliquerSaisie(profile, draft));
    setEditing(false);
    setDraft(null);
  };

  const edition: Edition | null = editing && draft ? { draft, setDraft } : null;
  const soil = profile?.soil;
  const climate = profile?.climate;
  const relief = profile?.relief_and_environment;
  const history = profile?.history?.rotation_history ?? [];
  // Une source n'a pas répondu : ses valeurs viennent d'une autre parcelle (données de démonstration)
  const secours = avertissementSecours(profile?.metadata);
  const valeurTypeSol = estValeurType(profile?.metadata, "soil");
  const valeurTypeClimat = estValeurType(profile?.metadata, "climate");
  const valeurTypeRelief = estValeurType(profile?.metadata, "relief");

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
                <dd>{soil?.texture.texture_class ?? ND}<MentionValeurType actif={valeurTypeSol} /></dd>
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
                  ) : (
                    texteTexture(soil)
                  )}
                  <MentionValeurType actif={valeurTypeSol} />
                </dd>
              </div>
              <div>
                <dt>pH</dt>
                <dd>
                  <ChampNombre edition={edition} champ="ph" step="0.1" min={3.5} max={9.5} aria-label="pH">
                    {fmt(soil?.ph, 2)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeSol} />
                </dd>
              </div>
              <div>
                <dt>Matière organique (%)</dt>
                <dd>
                  <ChampNombre edition={edition} champ="organicMatterPct" step="0.1" min={0} max={40} aria-label="Matière organique (%)">
                    {siDefini(soil?.fertility.organic_matter_pct, (v) => `${fmt(v, 1)} %`)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeSol} />
                </dd>
              </div>
              <div>
                <dt>CEC (cmol/kg)</dt>
                <dd>
                  <ChampNombre edition={edition} champ="cec" step="0.5" min={0} aria-label="CEC">
                    {siDefini(soil?.fertility.cec_cmol_kg, (v) => `${fmt(v, 1)} cmol/kg`)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeSol} />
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
                      <option value="modere">modéré</option>
                      <option value="hydromorphe">hydromorphe</option>
                    </select>
                  ) : (
                    libelleDrainage(soil?.drainage.class) ?? ND
                  )}
                  <MentionValeurType actif={valeurTypeSol} />
                </dd>
              </div>
              <div>
                <dt>Réserve utile (mm)</dt>
                <dd>
                  <ChampNombre edition={edition} champ="awcMm" step="5" min={10} max={350} aria-label="Réserve utile (mm)">
                    {siDefini(soil?.drainage.available_water_capacity_mm, (v) =>
                      soil?.drainage.available_water_capacity_depth_cm
                        ? `${fmt(v, 0)} mm sur ${fmt(soil.drainage.available_water_capacity_depth_cm, 0)} cm`
                        : `${fmt(v, 0)} mm`,
                    )}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeSol} />
                </dd>
              </div>
              <div>
                <dt>Cailloux (%)</dt>
                <dd>
                  <ChampNombre edition={edition} champ="coarsePct" step="1" min={0} max={100} aria-label="Cailloux (%)">
                    {siDefini(soil?.depth_and_stoniness.coarse_fragments_pct, (v) => `${fmt(v, 0)} %`)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeSol} />
                </dd>
              </div>
            </dl>
            <LigneSource texte={profile.metadata.sources.soil} />
            {!valeurTypeSol && soil?.drainage.available_water_capacity_method && (
              <small className="note-approche" style={{ display: "block" }}>
                Réserve utile : {soil.drainage.available_water_capacity_method}. Drainage : {soil.drainage.class_method ?? "présumé d'après la texture"}.
              </small>
            )}
            <AideDepliable ouvert={Boolean(expandedHelp.soil)} onBasculer={() => toggleHelp("soil")}>
              La texture, le pH et la matière organique conditionnent la vie microbienne et la disponibilité des nutriments. Une réserve utile (RU) élevée et un bon drainage renforcent la résilience face aux sécheresses ou aux excès d'eau.
            </AideDepliable>
          </div>

          <div className="soil-group">
            <h3>Climat</h3>
            <dl className="kv-list">
              <div>
                <dt>Température moyenne (°C)</dt>
                <dd>
                  <ChampNombre edition={edition} champ="meanTempC" step="0.1" aria-label="Température moyenne">
                    {siDefini(climate?.temperatures.annual_mean_c, (v) => `${fmt(v, 1)} °C`)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeClimat} />
                </dd>
              </div>
              <div>
                <dt>Extrêmes (min / max)</dt>
                <dd>
                  {climate?.temperatures.min_extreme_c != null
                    ? `${fmt(climate.temperatures.min_extreme_c, 1)} °C / ${fmt(climate.temperatures.max_extreme_c, 1)} °C`
                    : ND}
                  <MentionValeurType actif={valeurTypeClimat} />
                </dd>
              </div>
              <div>
                <dt>Précipitations / an (mm)</dt>
                <dd>
                  <ChampNombre edition={edition} champ="annualRainMm" step="10" min={0} aria-label="Précipitations annuelles">
                    {siDefini(climate?.precipitation.annual_mm, (v) => `${fmt(v, 0)} mm`)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeClimat} />
                </dd>
              </div>
              <div>
                <dt>ETP annuelle (mm)</dt>
                <dd>
                  <ChampNombre edition={edition} champ="annualEtpMm" step="10" min={0} aria-label="ETP annuelle">
                    {texteEtp(climate)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeClimat} />
                </dd>
              </div>
              <div>
                <dt>Déficit estival (mm)</dt>
                <dd>
                  <ChampNombre edition={edition} champ="summerDeficitMm" step="5" min={0} aria-label="Déficit estival">
                    {siDefini(climate?.evapotranspiration.summer_deficit_mm, (v) => `${fmt(v, 0)} mm`)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeClimat} />
                </dd>
              </div>
              <div>
                <dt>Jours de gel / an</dt>
                <dd>
                  <ChampNombre edition={edition} champ="frostDays" step="1" min={0} max={365} aria-label="Jours de gel">
                    {fmt(climate?.frost.frost_days_per_year, 0)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeClimat} />
                </dd>
              </div>
              <div>
                <dt>Séquence sèche max</dt>
                <dd>
                  {climate?.evapotranspiration.max_consecutive_dry_days != null
                    ? `${fmt(climate.evapotranspiration.max_consecutive_dry_days, 0)} j`
                    : ND}
                  <MentionValeurType actif={valeurTypeClimat} />
                </dd>
              </div>
              <div>
                <dt>Vent moyen</dt>
                <dd>
                  {climate?.wind.mean_speed_kmh != null
                    ? `${fmt(climate.wind.mean_speed_kmh, 0)} km/h`
                    : ND}
                  <MentionValeurType actif={valeurTypeClimat} />
                </dd>
              </div>
            </dl>
            <LigneSource texte={profile.metadata.sources.climate} />
            {!valeurTypeClimat && climate?.evapotranspiration.et0_method && (
              <small className="note-approche" style={{ display: "block" }}>
                ETP de référence : {climate.evapotranspiration.et0_method}
                {climate.reference_period ? `, moyenne ${climate.reference_period}` : ""}.
              </small>
            )}
            <AideDepliable ouvert={Boolean(expandedHelp.climate)} onBasculer={() => toggleHelp("climate")}>
              L'ETP (évapotranspiration potentielle) et le déficit estival mesurent la demande en eau des cultures. Associer plusieurs espèces permet de mieux couvrir le sol, de limiter l'évaporation directe et de répartir le risque climatique.
            </AideDepliable>
          </div>

          <div className="soil-group">
            <h3>Relief & Historique</h3>
            <dl className="kv-list">
              <div>
                <dt>Altitude (m)</dt>
                <dd>
                  <ChampNombre edition={edition} champ="altitudeM" step="1" aria-label="Altitude">
                    {siDefini(relief?.altitude_m, (v) => `${fmt(v, 0)} m`)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeRelief} />
                </dd>
              </div>
              <div>
                <dt>Pente (%)</dt>
                <dd>
                  <ChampNombre edition={edition} champ="slopePct" step="0.5" min={0} aria-label="Pente">
                    {siDefini(relief?.slope_pct, (v) => `${fmt(v, 1)} %`)}
                  </ChampNombre>
                  <MentionValeurType actif={valeurTypeRelief} />
                </dd>
              </div>
              <div>
                <dt>Exposition</dt>
                <dd>
                  {relief?.aspect_deg != null
                    ? `${aspectLabel(relief.aspect_deg)} (${relief.aspect_deg}°)`
                    : ND}
                  <MentionValeurType actif={valeurTypeRelief} />
                </dd>
              </div>
              <div>
                <dt>Coordonnées</dt>
                <dd>
                  {fmt(profile.parcel.lat, 4)}, {fmt(profile.parcel.lon, 4)}
                </dd>
              </div>
            </dl>
            <LigneSource texte={profile.metadata.sources.relief} />

            {history.length > 0 && (
              <div className="history-strip">
                <span className="history-label">
                  Historique RPG
                  <MentionValeurType actif={estValeurType(profile.metadata, "history")} />
                </span>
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
