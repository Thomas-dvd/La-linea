/**
 * Onglet « Recommandations » : les associations proposées par le moteur pour la parcelle, et le détail de
 * celle retenue (espèces, calendrier, gains attendus). Les scores de gains sont des indicateurs d'affichage
 * dérivés du détail de synergie du moteur ; ils n'entrent dans aucun autre calcul.
 */
import { useState } from "react";
import {
  AlertTriangle,
  Calendar,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Droplets,
  Flower2,
  Layers,
  Leaf,
  ShieldCheck,
  Sprout,
  TrendingUp,
} from "lucide-react";
import {
  PLANTS,
  type AssociationRecommendation,
  type PlantSpec,
  type RecommendationResult,
} from "../../Recommendation";
import { alertesSansDoublonEau } from "../lib/decision";
import { nombreFr } from "../lib/format";

/** LER à la française (« 1,15 ») */
const ler = (n: number) => nombreFr(n, 2);

interface RecommendationCardProps {
  result: RecommendationResult;
  /** Association retenue (onglet actif), reprise par les autres pages ; aucune tant que rien n'est choisi */
  selectedAssocId: string | null | undefined;
  onSelect: (assoc: AssociationRecommendation) => void;
}

const PLANT_BY_ID = new Map<string, PlantSpec>(PLANTS.map((p) => [p.id, p]));

const MONTHS_SHORT = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

function levelLabel(score: number): { text: string; tone: "high" | "mid" | "low" } {
  if (score >= 75) return { text: "Élevé", tone: "high" };
  if (score >= 50) return { text: "Modéré", tone: "mid" };
  return { text: "Limité", tone: "low" };
}

interface GainCard {
  id: string;
  title: string;
  badge: string;
  score: number;
  tone: "high" | "mid" | "low";
  summary: string;
  details: string;
  icon: typeof TrendingUp;
}

function buildGainCards(assoc: AssociationRecommendation): GainCard[] {
  const specs = assoc.species
    .map((s) => PLANT_BY_ID.get(s.id))
    .filter((p): p is PlantSpec => Boolean(p));

  const minPct = Math.round((assoc.estimated_ler.min - 1) * 100);
  const maxPct = Math.round((assoc.estimated_ler.max - 1) * 100);
  const lerMid = (assoc.estimated_ler.min + assoc.estimated_ler.max) / 2;
  const prodScore = Math.max(0, Math.min(100, Math.round(50 + (lerMid - 1) * 125)));

  const fixers = specs.filter((p) => p.nitrogen_fixer).map((p) => p.common_name);
  const families = [...new Set(specs.map((p) => p.botanical_family))];
  const rootDepths = [...new Set(specs.map((p) => p.root_depth))];
  const pluriel = rootDepths.length > 1 ? "s" : "";
  const rootTypes = [...new Set(specs.map((p) => p.root_type))];
  const structuring = specs
    .filter((p) => p.soil_structuring && p.soil_structuring !== "faible")
    .map((p) => p.common_name);
  const droughtTolerant = specs
    .filter((p) => p.drought_tolerance === "elevee")
    .map((p) => p.common_name);
  const pushPull = specs.filter((p) => p.push_pull_role).map((p) => p.common_name);

  const nScore = assoc.synergy_breakdown.nitrogen_facilitation;
  const nicheScore = assoc.synergy_breakdown.niche_complementarity;
  const pestScore = assoc.synergy_breakdown.pest_protection;
  const resScore = assoc.synergy_breakdown.resilience;

  // Score biodiversité : combine diversité taxonomique, strates/racines et complémentarité de niche
  const bioScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        0.55 * nicheScore +
          Math.min(25, families.length * 12) +
          Math.min(20, rootDepths.length * 10),
      ),
    ),
  );

  // Score structure & fertilité du sol : architecture racinaire + plantes structurantes + azote
  const soilScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        0.45 * nicheScore +
          0.3 * nScore +
          Math.min(25, (rootTypes.length > 1 ? 15 : 6) + (structuring.length > 0 ? 10 : 0)),
      ),
    ),
  );

  const prodLvl = levelLabel(prodScore);
  const nLvl = levelLabel(nScore);
  const bioLvl = levelLabel(bioScore);
  const pestLvl = levelLabel(pestScore);
  const resLvl = levelLabel(resScore);
  const soilLvl = levelLabel(soilScore);

  return [
    {
      id: "productivity",
      title: "Surface équivalente (LER)",
      badge: minPct > 0 ? `+${minPct} à +${maxPct} % de surface (estimé)` : `LER ${ler(assoc.estimated_ler.min)}–${ler(assoc.estimated_ler.max)}`,
      score: prodScore,
      tone: prodLvl.tone,
      icon: TrendingUp,
      summary:
        minPct > 0
          ? `Rendement combiné possiblement supérieur aux cultures seules sur la même surface (LER estimé ${ler(assoc.estimated_ler.min)}–${ler(assoc.estimated_ler.max)}), par une meilleure capture de la lumière et des ressources.`
          : `LER estimé de ${ler(assoc.estimated_ler.min)} à ${ler(assoc.estimated_ler.max)} : pas de gain de surface attendu par rapport aux cultures seules.`,
      details:
        `Le LER (Land Equivalent Ratio) mesure la surface de monoculture nécessaire pour obtenir la même production qu'un hectare en association. ` +
        `Avec un LER estimé entre ${ler(assoc.estimated_ler.min)} et ${ler(assoc.estimated_ler.max)}, ce mélange peut mieux valoriser le rayonnement solaire, l'eau et les nutriments disponibles sur différents étages végétatifs. ` +
        `Un LER supérieur à 1 signifie qu'on peut produire davantage sur la même parcelle ; ce n'est pas un rendement garanti, il varie avec la conduite et l'année. Fourchette du catalogue TERRA, mesurée dans des essais publiés ou estimée selon l'association.`,
    },
    {
      id: "nitrogen",
      title: "Autonomie en azote",
      badge: `${nLvl.text} · ${nScore}/100`,
      score: nScore,
      tone: nLvl.tone,
      icon: Sprout,
      summary:
        fixers.length > 0
          ? `${fixers.join(" et ")} ${fixers.length > 1 ? "fixent" : "fixe"} l'azote atmosphérique et peuvent réduire le besoin en engrais minéraux pour le reste du mélange.`
          : `Pas de légumineuse fixatrice directe : le gain repose sur une exploration racinaire complémentaire des reliquats d'azote.`,
      details:
        fixers.length > 0
          ? `${fixers.join(" et ")} ${fixers.length > 1 ? "vivent" : "vit"} en symbiose avec des bactéries du sol (Rhizobium) capables de capter l'azote de l'air (N₂) pour le transformer en azote assimilable. ` +
            `Une partie de cet azote est directement utilisée par la plante compagne durant le cycle ou restituée via les résidus de culture, ce qui peut réduire les apports d'engrais azotés de synthèse et les pertes par lessivage.`
          : `Même sans légumineuse fixatrice dans ce mélange, l'association de systèmes racinaires décalés dans le temps et en profondeur permet de mieux intercepter l'azote minéral présent dans le sol avant qu'il ne soit lessivé en profondeur.`,
    },
    {
      id: "biodiversity",
      title: "Diversité biologique",
      badge: `${bioLvl.text} · ${bioScore}/100`,
      score: bioScore,
      tone: bioLvl.tone,
      icon: Flower2,
      summary:
        families.length > 1
          ? `Associe ${families.length} familles botaniques (${families.join(", ")}) et ${rootDepths.length} horizon${pluriel} racinaire${pluriel}, favorisant auxiliaires, pollinisateurs et vie microbienne.`
          : `Diversifie le couvert végétal sur la parcelle et stimule l'activité biologique du sol.`,
      details:
        `Multiplier les familles botaniques (${families.join(", ")}) crée des micro-habitats variés pour les insectes auxiliaires (carabes, syrphes, coccinelles) et offre des ressources florales étalées aux pollinisateurs. ` +
        `Sous terre, des exsudats racinaires différents peuvent nourrir une communauté microbienne et mycorhizienne plus riche.`,
    },
    {
      id: "pest",
      title: "Protection sanitaire",
      badge: `${pestLvl.text} · ${pestScore}/100`,
      score: pestScore,
      tone: pestLvl.tone,
      icon: ShieldCheck,
      summary:
        pushPull.length > 0
          ? `Effet barrière physique et répulsif (${pushPull.join(", ")}) qui peut diluer les ravageurs, freiner les maladies foliaires et limiter les adventices.`
          : assoc.reasons[2] ??
            `L'effet barrière du mélange ralentit la propagation des maladies et limite la pression des adventices grâce à la couverture rapide.`,
      details:
        `En monoculture, un pathogène ou un ravageur passe facilement d'une plante hôte à sa voisine. ` +
        `Ici, la présence d'espèces non-hôtes joue un rôle d'écran physique et olfactif qui freine la dispersion des spores et perturbe le repérage des ravageurs, tout en occupant rapidement l'espace au sol pour concurrencer les mauvaises herbes.`,
    },
    {
      id: "resilience",
      title: "Résilience climatique",
      badge: `${resLvl.text} · ${resScore}/100`,
      score: resScore,
      tone: resLvl.tone,
      icon: CloudSun,
      summary:
        droughtTolerant.length > 0
          ? `Peut limiter les pertes face aux aléas secs grâce à la robustesse de ${droughtTolerant.join(" et ")} et à la compensation entre espèces.`
          : `Répartit le risque climatique entre plusieurs cycles : si une espèce peine, l'autre compense en partie le rendement.`,
      details:
        `Les espèces associées n'ont pas exactement les mêmes stades critiques vis-à-vis du gel, des coups de chaud ou du manque d'eau. ` +
        `Si un épisode climatique pénalise une des composantes, la compagne profite de l'espace et de l'eau libérés pour compenser, ce qui tend à stabiliser la production et le revenu d'une année sur l'autre.`,
    },
    {
      id: "soil",
      title: "Structure & santé du sol",
      badge: `${soilLvl.text} · ${soilScore}/100`,
      score: soilScore,
      tone: soilLvl.tone,
      icon: Layers,
      summary:
        rootTypes.length > 1
          ? `Systèmes racinaires complémentaires (${rootTypes.join(" + ")}) qui peuvent améliorer la structure du profil et limiter l'érosion.`
          : `Peut maintenir une couverture racinaire qui limite le lessivage et préserve la structure de surface.`,
      details:
        `L'association combine des architectures racinaires complémentaires (${rootTypes.join(", ")}) qui travaillent le sol biologiquement : les racines pivotantes fissurent les horizons profonds tandis que les racines fasciculées agrègent la couche de surface. ` +
        `Le couvert dense amortit aussi l'impact des pluies battantes et limite le ruissellement.`,
    },
  ];
}

/** Associations montrées avant « Afficher plus » */
const NB_REPLIE = 4;

/**
 * Onglets affichés et association sélectionnée. La sélection vient du parent (l'association retenue est
 * reprise par l'en-tête et les autres pages) : on ne la recopie pas dans un état local,
 * qui se désynchronisait le temps d'un rendu après un recalcul. Une association choisie au-delà des
 * quatre premières (depuis l'en-tête, ou un champ suivi) déplie la liste pour rester visible.
 */
/** Infobulle d'une case du calendrier : semis, récolte, les deux ou rien. */
function titreCase(semis: boolean, recolte: boolean): string {
  if (semis && recolte) return "Semis et récolte";
  if (semis) return "Semis";
  if (recolte) return "Récolte";
  return "";
}

export function ongletsAssociations(
  associations: AssociationRecommendation[],
  deplieDemande: boolean,
  selectedAssocId: string | null | undefined,
) {
  const index = selectedAssocId ? associations.findIndex((a) => a.id === selectedAssocId) : -1;
  const deplie = deplieDemande || index >= NB_REPLIE;
  return {
    visibles: deplie ? associations : associations.slice(0, NB_REPLIE),
    deplie,
    index,
    selection: index >= 0 ? associations[index] : null,
  };
}

export default function RecommendationCard({ result, selectedAssocId, onSelect }: Readonly<RecommendationCardProps>) {
  const associations = result.top_associations;
  const [deplieDemande, setDeplieDemande] = useState(false);
  // Détails « En savoir plus » ouverts, par association et par gain (clé « association:gain »)
  const [expandedGains, setExpandedGains] = useState<Record<string, boolean>>({});

  const { visibles: visibleAssocs, deplie: showAll, index: selectedIdx, selection: selected } = ongletsAssociations(
    associations,
    deplieDemande,
    selectedAssocId,
  );
  const canExpand = associations.length > NB_REPLIE;

  function toggleGain(id: string) {
    setExpandedGains((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const gains = selected ? buildGainCards(selected) : [];

  if (associations.length === 0) {
    return (
      <section className="block-card reco-card" aria-label="Associations proposées">
        <div className="reco-head">
          <div>
            <h2 className="reco-title">Aucune culture mixte adaptée à ce champ</h2>
            <p className="reco-sub">
              Le sol ou le climat de cette parcelle ne convient à aucune des associations connues de TERRA.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="block-card reco-card" aria-label="Associations proposées">
      <div className="reco-head">
        <div>
          <h2 className="reco-title">Associations proposées</h2>
          <p className="reco-sub">
            Sélectionnez une des {visibleAssocs.length} meilleures associations pour afficher son détail complet
          </p>
        </div>
      </div>

      {/* Les 4 premières, ou toutes une fois dépliées : nom et score */}
      <div className="top3-tabs" role="tablist" aria-label="Meilleures associations">
        {visibleAssocs.map((assoc, idx) => {
          const active = idx === selectedIdx;
          return (
            <button
              key={assoc.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`top3-tab ${active ? "is-active" : ""}`}
              onClick={() => onSelect(assoc)}
            >
              <div className="top3-tab-left">
                <span className="rank-num">#{idx + 1}</span>
                <strong className="top3-tab-name">{assoc.name}</strong>
              </div>
              <span className="score-pill">{assoc.score}/100</span>
            </button>
          );
        })}
      </div>

      {canExpand && (
        <div className="top3-more-wrap">
          <button
            type="button"
            className="top3-more-btn"
            onClick={() => {
              setDeplieDemande(!showAll);
              // Replier masquerait l'association choisie : on revient à la n°1
              if (showAll && selectedIdx >= NB_REPLIE) onSelect(associations[0]);
            }}
          >
            {showAll ? (
              <>
                <ChevronUp size={14} />
                <span>Afficher moins (Top {NB_REPLIE})</span>
              </>
            ) : (
              <>
                <ChevronDown size={14} />
                <span>Afficher plus ({associations.length} propositions)</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Détail complet de l'association sélectionnée */}
      {!selected ? (
        <p className="reco-sub" style={{ textAlign: "center", padding: "18px 8px 6px" }}>
          Sélectionnez une culture mixte ci-dessus pour consulter son détail et débloquer toutes les analyses.
        </p>
      ) : (
        <div className="assoc-detail" role="tabpanel">
          <div className="assoc-detail-head">
            <div>
              <h3 className="assoc-detail-title">{selected.name}</h3>
              <div className="assoc-detail-metrics">
                <span className="tag">
                  LER estimé : {ler(selected.estimated_ler.min)}–{ler(selected.estimated_ler.max)}
                </span>
                {selected.irrigation_needed_mm != null && (
                  <span className="tag">
                    <Droplets size={13} />
                    Déficit hydrique FAO-56 : {Math.round(selected.irrigation_needed_mm)} mm
                  </span>
                )}
              </div>
            </div>
            <span className="score-pill score-pill-lg">{selected.score}/100</span>
          </div>

          <div className="detail-grid detail-grid-2">
            <div className="detail-box">
              <h4>
                <Leaf size={14} />
                Espèces associées
              </h4>
              <div className="species-detail-list">
                {selected.species.map((s) => (
                  <div key={s.id} className="species-detail-row">
                    <div>
                      <strong>{s.common_name}</strong>
                      <span>{s.role}</span>
                    </div>
                    <span className="species-score">{s.individual_score}/100</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="detail-box">
              <h4>
                <Calendar size={14} />
                Implantation et calendrier
              </h4>
              <p className="detail-layout">{selected.layout_suggestion}</p>
              <div className="cal-12" aria-label="Calendrier cultural 12 mois">
                <div className="cal-12-grid">
                  {MONTHS_SHORT.map((m, i) => {
                    const monthNum = i + 1;
                    const isSow = selected.calendar.sowing_months.includes(monthNum);
                    const isHarv = selected.calendar.harvest_months.includes(monthNum);
                    return (
                      <div key={i} className="cal-12-col">
                        <span className="cal-12-label">{m}</span>
                        <span
                          className={`cal-12-cell ${isSow ? "is-sow" : ""} ${isHarv ? "is-harv" : ""}`}
                          title={titreCase(isSow, isHarv)}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="cal-12-legend">
                  <span><i className="dot-sow" /> Semis</span>
                  <span><i className="dot-harv" /> Récolte</span>
                </div>
              </div>
            </div>
          </div>

          {/* Évaluation détaillée de tous les gains */}
          <div className="gains-block">
            <h4 className="gains-title">Bénéfices possibles</h4>
            <div className="gains-grid">
              {gains.map((gain) => {
                const Icon = gain.icon;
                const cle = `${selected.id}:${gain.id}`;
                const isOpen = Boolean(expandedGains[cle]);
                return (
                  <article key={gain.id} className="gain-card">
                    <div className="gain-card-head">
                      <div className="gain-card-label">
                        <Icon size={15} />
                        <strong>{gain.title}</strong>
                      </div>
                      <span className={`gain-pill tone-${gain.tone}`}>{gain.badge}</span>
                    </div>
                    <div className="gain-bar">
                      <div
                        className={`gain-bar-fill tone-${gain.tone}`}
                        style={{ width: `${gain.score}%` }}
                      />
                    </div>
                    <p className="gain-summary">{gain.summary}</p>
                    {isOpen && <p className="gain-details">{gain.details}</p>}
                    <button
                      type="button"
                      className="gain-more-btn"
                      onClick={() => toggleGain(cle)}
                      aria-expanded={isOpen}
                    >
                      {isOpen ? "Réduire" : "En savoir plus"}
                    </button>
                  </article>
                );
              })}
            </div>
            <p className="detail-sources">
              Indicateurs qualitatifs tirés des synergies du moteur et de la littérature, pas des mesures sur votre parcelle.
            </p>
          </div>

          {selected.warnings.length > 0 && (
            <div className="detail-warnings">
              <AlertTriangle size={14} />
              <ul>
                {alertesSansDoublonEau(selected.warnings).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {selected.sources.length > 0 && (
            <p className="detail-sources">
              Sources : {selected.sources.join(" · ")}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
