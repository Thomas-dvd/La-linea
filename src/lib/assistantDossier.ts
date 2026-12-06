/**
 * Dossier de la parcelle affichée pour l'assistant (voir assistantDossier).
 */
import {
  estimateAssociationEconomics,
  rotationReturnPenalty,
  type ParcelProfile,
  type RecommendationResult,
} from "../../Recommendation";
import { avertissementSecours, estValeurType, libelleDrainage, MENTION_VALEUR_TYPE } from "../../Soildata";
import type { RpgFeature } from "./data/rpg";
import { cropLabel } from "./data/rpg";
import { seul } from "./secheresse";
import { AIDES_ANNEE_MONTANTS, AIDES_CAMPAGNE, computeAides } from "./aides";
import { ANNEES, decision, type Economie, economie, exploitation, HYPOTHESES_DEFAUT, noteEnPlaceNonChiffree, RESERVE_SURFACE_INCONNUE, resilience } from "./decision";
import { estCouvert, implantation, monthsLabel } from "./implantation";
import { planSpec, type UnifiedRecommendation } from "./plan3d";

const r1 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);

type Section = "soil" | "climate" | "relief" | "history";

/**
 * Origine des valeurs d'une section : « service » (estimation du service interrogé pour ces coordonnées),
 * « valeur type, donnée indisponible » (profil de repli, jamais mesuré sur la parcelle) ou « en attente ».
 */
function origineSection(meta: ParcelProfile["metadata"], section: Section): string {
  if (estValeurType(meta, section)) return MENTION_VALEUR_TYPE;
  const o = meta.origins?.[section];
  if (o === "en_attente") return "en attente";
  if (o === "service" || meta.sources[section]) return "service";
  return "inconnue";
}

const LIBELLES_SERVICE_CLIMAT: Record<string, string> = {
  "open-meteo-era5": "Open-Meteo, réanalyse ERA5",
  "nasa-power": "NASA POWER (repli quand Open-Meteo ne répond pas)",
};

/** Base de comparaison de la marge : culture principale seule chiffrée sur ce champ, ou repère par défaut. */
function referenceComparaison(eco: Economie) {
  if (eco.nonChiffre) return null;
  if (eco.cultureSeule)
    return {
      base: `${eco.cultureSeule.espece} ${seul(eco.cultureSeule.espece)} sur ce champ, chiffré par le même moteur (mêmes rendements, bilan hydrique et prix)${eco.cultureSeule.enPlaceNonChiffree ? ` ; ${noteEnPlaceNonChiffree(eco.cultureSeule.enPlaceNonChiffree)}` : ""}`,
      rendement_q_ha: r1(eco.cultureSeule.rendementQha),
      marge_eur_ha: Math.round(eco.cultureSeule.margeHa),
    };
  return {
    base: `Repère de marge par défaut de ${HYPOTHESES_DEFAUT.profitHa} €/ha : culture principale seule non calculable sur ce champ`,
    marge_eur_ha: HYPOTHESES_DEFAUT.profitHa,
  };
}

/**
 * Dossier envoyé à l'assistant : tous les chiffres que TERRA a calculés pour la parcelle affichée.
 * L'assistant ne fait que les expliquer ; il ne recalcule rien côté serveur.
 */
export function assistantDossier(opts: {
  parcel: RpgFeature;
  parcelHa: number;
  profile: ParcelProfile | null;
  recommendation: RecommendationResult | null;
  chosenId: string | null;
  /** Terres arables retenues pour les paliers d'exploitation (parcelles enregistrées, au moins la parcelle) */
  terresArablesHa: number;
  /**
   * Vrai seulement si l'agriculteur a saisi ses terres arables. Par défaut, comme sur la carte Aides PAC,
   * l'écorégime est calculé en tenant la parcelle pour toute la surface, avec la même réserve.
   */
  surfaceExploitationConnue?: boolean;
}) {
  const { parcel, parcelHa, profile, recommendation, chosenId, terresArablesHa } = opts;
  const surfaceConnue = opts.surfaceExploitationConnue === true;
  const p = profile;
  const meta = p?.metadata;

  const parcelle = {
    surface_ha: r1(parcelHa),
    culture_declaree: cropLabel(parcel.properties.code_cultu),
    terres_arables_exploitation_ha: surfaceConnue ? r1(terresArablesHa) : null,
    ...(surfaceConnue
      ? {}
      : {
          terres_arables_non_saisies: `Surface de l'exploitation non saisie. Points et euros d'écorégime : ${RESERVE_SURFACE_INCONNUE.toLowerCase()}. Paliers d'exploitation calculés sur ${r1(terresArablesHa)} ha par hypothèse (parcelles enregistrées, au moins cette parcelle). Ne rien présenter comme acquis.`,
        }),
    sol: p && {
      texture: p.soil.texture.texture_class,
      argile_limon_sable_pct: [p.soil.texture.clay_pct, p.soil.texture.silt_pct, p.soil.texture.sand_pct],
      ph: p.soil.ph,
      matiere_organique_pct: p.soil.fertility.organic_matter_pct,
      drainage: libelleDrainage(p.soil.drainage.class),
      drainage_methode: p.soil.drainage.class_method ?? "présumé d'après la texture de surface, non observé sur la parcelle",
      reserve_utile_mm: p.soil.drainage.available_water_capacity_mm,
      reserve_utile_profondeur_cm: p.soil.drainage.available_water_capacity_depth_cm ?? null,
      reserve_utile_methode:
        p.soil.drainage.available_water_capacity_method ??
        "estimée d'après la texture SoilGrids ; profondeur de sol réelle non mesurée",
    },
    climat: p && {
      temperature_moyenne_c: p.climate.temperatures.annual_mean_c,
      pluie_annuelle_mm: p.climate.precipitation.annual_mm,
      etp_annuelle_mm: p.climate.evapotranspiration.annual_etp_mm,
      deficit_estival_mm: p.climate.evapotranspiration.summer_deficit_mm,
      jours_de_gel: p.climate.frost.frost_days_per_year,
      source: p.metadata.sources.climate,
      service: p.climate.provider ? (LIBELLES_SERVICE_CLIMAT[p.climate.provider] ?? p.climate.provider) : null,
      periode_reference: p.climate.reference_period ?? null,
      methode_etp: p.climate.evapotranspiration.et0_method ?? null,
    },
    relief: p && {
      altitude_m: p.relief_and_environment.altitude_m,
      pente_pct: p.relief_and_environment.slope_pct,
    },
    historique: p?.history.rotation_history ?? [],
    origine_des_valeurs: meta && {
      sol: origineSection(meta, "soil"),
      climat: origineSection(meta, "climate"),
      relief: origineSection(meta, "relief"),
      historique: origineSection(meta, "history"),
      sources: meta.sources,
      avertissement: avertissementSecours(meta),
    },
  };

  if (!recommendation || !p) {
    return { parcelle, associations: [], note: "Prédictions pas encore calculées : demander à l'agriculteur d'ouvrir « Toutes les associations »." };
  }

  // Les 3 premières, plus l'association retenue si l'agriculteur l'a prise plus bas dans la liste
  const toutes = recommendation.top_associations;
  const rangChoisie = toutes.findIndex((a) => a.id === chosenId);
  const retenues = toutes.slice(0, 3).map((a, i) => ({ a, i }));
  if (rangChoisie >= 3) retenues.push({ a: toutes[rangChoisie], i: rangChoisie });
  const associations = retenues.map(({ a, i: rang }) => {
    const choice: UnifiedRecommendation = { kind: "mixte", score: a.score, item: a };
    const eco = economie(a, HYPOTHESES_DEFAUT, p);
    const econ = estimateAssociationEconomics(a, p, parcelHa);
    const aides = computeAides(
      a,
      parcelHa,
      surfaceConnue ? { terresArablesHa, surfaceExploitationConnue: true } : { terresArablesHa: parcelHa, surfaceExploitationConnue: false },
    );
    const res = resilience(p, a);
    const dec = decision(a, eco, res, parcelHa);
    const spec = planSpec(choice);
    const mixed = spec.members.every((m) => m.defaultWidthM === 0);
    const areas = mixed ? {} : Object.fromEntries(spec.members.map((m) => [m.name, parcelHa / spec.members.length]));
    const fiche = implantation(choice, spec, mixed, areas, parcelHa);
    return {
      rang: rang + 1,
      choisie: a.id === chosenId,
      nom: a.name,
      score_sur_100: a.score,
      ler: a.estimated_ler,
      disposition: a.layout_suggestion,
      especes: a.species.map((s) => ({ nom: s.common_name, role: s.role, score: s.individual_score })),
      raisons: a.reasons,
      points_attention: a.warnings,
      // Délais de retour lus dans l'historique RPG (même espèce, légumineuses, pailles après maïs)
      alertes_rotation: rotationReturnPenalty(a.species.map((s) => s.id), p).warnings,
      economie: {
        zone_agreste: econ.agresteZone,
        reference_de_comparaison: referenceComparaison(eco),
        marge_actuelle_eur_ha: eco.nonChiffre ? null : eco.margeActuelleHa,
        marge_mixte_eur_ha: eco.nonChiffre ? null : eco.margeMixteHa,
        marge_non_chiffree: eco.nonChiffre === true,
        gain_eur_ha: eco.nonChiffre ? null : eco.gainHa,
        gain_eur_an_parcelle: eco.nonChiffre ? null : Math.round(eco.gainHa * parcelHa),
        ...(estCouvert(a)
          ? { couvert_non_recolte: "Couvert d'interculture ou jachère : aucune récolte ni produit, seul le coût des semences compte. Aucune aide couplée." }
          : {}),
        rendement_total_q_ha: estCouvert(a) ? null : econ.totalYieldQha,
        par_espece: (estCouvert(a) ? [] : econ.speciesBreakdown).map((b) => ({
          espece: b.commonName,
          recoltee: b.harvested,
          rendement_pur_q_ha: b.pureYieldQha,
          rendement_en_melange_q_ha: b.mixYieldQha,
          prix_eur_t: b.priceEurPerT,
          produit_eur_ha: b.revenueEurHa,
        })),
        charges_eur_ha: econ.costs,
        azote_evite_kg_ha: eco.azoteEviteKgHa,
        co2e_evite_kg_ha: eco.co2eEviteKgHa,
      },
      aides: {
        type_melange: aides.typeMelange,
        code_telepac: aides.codeTelepac,
        campagne: AIDES_CAMPAGNE,
        annees_des_montants: AIDES_ANNEE_MONTANTS,
        ecoregime: {
          ...aides.ecoRegime,
          ...(aides.ecoRegime.surfaceConnue ? {} : { reserve: RESERVE_SURFACE_INCONNUE }),
        },
        liste: aides.aides.map((x) => ({
          titre: x.titre,
          eligibilite: x.eligibilite,
          pourquoi: x.pourquoi,
          montant: x.montant,
          estimation_eur_an: x.estimationEur != null ? Math.round(x.estimationEur) : undefined,
          estimation_hypothese: x.estimationEur != null ? x.estimationLabel : undefined,
          estimation_portee: x.estimationLabel,
          demarche: x.demarche,
        })),
      },
      annees: res && {
        base: `100 = ${res.reference.nom} ${seul(res.reference.nom)} en année normale`,
        scenarios: res.annees.map((y) => ({
          annee: ANNEES.find((a2) => a2.id === y.annee)?.label,
          hypothese: ANNEES.find((a2) => a2.id === y.annee)?.detail,
          culture_seule: y.mono,
          culture_mixte: y.mixte,
          maintien_par_espece_pct: Object.fromEntries(y.especes.map((e) => [e.nom, e.maintien])),
        })),
      },
      semis: {
        fenetre: monthsLabel(fiche.fenetreSemis),
        total_kg: fiche.totalKg,
        especes: fiche.rows.map((row) => ({
          espece: row.name,
          surface_ha: r1(row.surfaceHa),
          dose: row.dose,
          quantite: row.quantite,
          profondeur: row.profondeur,
          mois_de_semis: monthsLabel(row.semis),
        })),
        etapes: fiche.etapes,
      },
      verdict: { avis: dec.titre, phrase: dec.phrase, pour: dec.pour, vigilance: dec.vigilance },
      questions_avant_de_semer: dec.questions,
      exploitation: [0.1, 0.2, 0.3].map((part) => {
        const e = exploitation(a, terresArablesHa, part, HYPOTHESES_DEFAUT, p);
        return {
          part_pct: Math.round(part * 100),
          surface_ha: r1(e.surfaceHa),
          gain_marge_eur_an: e.margeNonChiffree ? null : e.gainMargeEur,
          aides_couplees_possibles_sous_conditions_eur_an: e.aidesEur,
          points_ecoregime: e.points,
          ...(surfaceConnue ? {} : { points_ecoregime_hypothese: true }),
          azote_evite_kg: e.azoteEviteKg,
          co2e_evite_t: e.co2eEviteT,
        };
      }),
    };
  });

  return {
    parcelle,
    contraintes_du_site: recommendation.site_constraints,
    associations,
    hypotheses: `Montants d'aides indicatifs (${AIDES_ANNEE_MONTANTS}), fixés chaque année par arrêté. Gain mesuré contre la culture principale seule sur ce champ, chiffrée par le même moteur (mêmes rendements, bilan hydrique et prix) ; à défaut, contre une marge de référence de ${HYPOTHESES_DEFAUT.profitHa} €/ha. Estimations à valider avec un conseiller ; la déclaration telepac fait foi.`,
  };
}
