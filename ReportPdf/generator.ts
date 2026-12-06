/**
 * Rapport PDF de la parcelle (jsPDF) : diagnostic du sol et du climat, associations recommandées,
 * rotation, itinéraire technique, économie, projection climatique et aides. La police intégrée de
 * jsPDF ne connaît pas tous les caractères : les textes passent par `safe`.
 */
import { jsPDF } from "jspdf";
import {
  buildMultiYearRotation,
  buildTechnicalItinerary,
  compareClimateHorizons,
  estimateAssociationEconomics,
  type ParcelProfile,
  type RecommendationResult,
} from "../Recommendation";
import type { DetectedRegion } from "../src/lib/data/subsidies";
import { AIDES_ANNEE_MONTANTS, AIDES_CAMPAGNE, computeAides, type Eligibilite } from "../src/lib/aides";
import { comparaisonsMarge, cultureSeule, HYPOTHESES_DEFAUT } from "../src/lib/decision";
import { pdfSafe, uneLigne } from "../src/lib/decisionPdf";
import { arrondi, nombreFr } from "../src/lib/format";
import { seul } from "../src/lib/secheresse";
import type { ParcelGeometry } from "../src/lib/types";
import { libelleDrainage } from "../Soildata/soil";
import { libellesSemis } from "../src/lib/itineraireAffichage";

export interface ReportPdfInput {
  profile: ParcelProfile;
  recommendations: RecommendationResult;
  geometry?: ParcelGeometry | null;
  surfaceHa?: number | null;
  detectedRegion?: DetectedRegion | null;
  /**
   * Association retenue à l'écran (comparatif, aides) ; à défaut la n° 1 du classement. Sans elle,
   * le comparatif et les aides du PDF portent sur la n° 1 même si l'agriculteur en a choisi une autre.
   */
  association?: RecommendationResult["top_associations"][number] | null;
  /** Terres arables de l'exploitation saisies par l'agriculteur ; absentes, l'écorégime porte la réserve. */
  terresArablesHa?: number | null;
}

const OBJECTIVE_LABELS: Record<string, string> = {
  rendement: "Rendement et synergies",
  resilience_secheresse: "Résilience sécheresse",
  zero_intrant: "Moins d'intrants (azote et effet barrière)",
  maraichage: "Maraîchage diversifié",
};

const EUR_HA = " EUR/ha";
const SORTING_LABEL = "Triage et séparation";

const MONTHS_SHORT = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

// Palette TERRA / La Linea
const C_DARK: [number, number, number] = [17, 22, 19]; // #111613
const C_GREEN: [number, number, number] = [46, 139, 97]; // #2e8b61
const C_GREEN_LIGHT: [number, number, number] = [235, 246, 240];
const C_GOLD: [number, number, number] = [196, 146, 36];
const C_WARN_BG: [number, number, number] = [254, 247, 232];
const C_WARN_BORDER: [number, number, number] = [235, 198, 120];
const C_WARN_TEXT: [number, number, number] = [140, 92, 14];
const C_TEXT: [number, number, number] = [30, 36, 33];
const C_MUTED: [number, number, number] = [105, 114, 110];
const C_BORDER: [number, number, number] = [220, 226, 222];
const C_BG_CARD: [number, number, number] = [248, 250, 249];

/** Formate une valeur à la française ; « n.d. » si elle est absente ou non finie. */
function fmt(val: number | string | null | undefined, suffix = ""): string {
  if (val == null || val === "") return "n.d.";
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "n.d.";
    return `${val.toLocaleString("fr-FR")}${suffix}`;
  }
  return `${val}${suffix}`;
}

/** Écart signé : « + » seulement s'il est positif (jamais « +-3 »). */
function ecartSigne(n: number, d = 0): string {
  return `${(arrondi(n, d) ?? 0) > 0 ? "+" : ""}${num(n, d)}`;
}

/** Nombre arrondi à `d` décimales, à la française et comme à l'écran (« 13,8 », pas « 13.8 »). */
function num(n: number | null | undefined, d = 0): string {
  return nombreFr(n, d, "n.d.", d);
}

/**
 * Normalise les caractères absents de la police Helvetica intégrée de jsPDF (même règle que la page
 * « Votre décision ») : les accents latins passent, le reste est remplacé ou désaccentué.
 */
function safe(text: string): string {
  return pdfSafe(text.replaceAll("↔", "<->"));
}

/** Texte limité à `max` lignes de largeur `w` ; la dernière se termine par « ... » si le texte est coupé. */
function clampLines(doc: jsPDF, text: string, w: number, max: number): string[] {
  const lines = doc.splitTextToSize(safe(text), w) as string[];
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  // La suite ne tient pas sur la dernière ligne gardée : uneLigne la coupe et ajoute « ... »
  kept[max - 1] = uneLigne(doc, `${kept[max - 1]} ${lines.slice(max).join(" ")}`, w);
  return kept;
}

/**
 * Contours extérieurs à dessiner : un par polygone. Un îlot ou une parcelle en plusieurs morceaux est un
 * MultiPolygon, dont chaque morceau est dessiné. Les trous (anneaux intérieurs) sont ignorés.
 */
export function contoursExterieurs(geometry: ParcelGeometry | null | undefined): number[][][] {
  if (!geometry) return [];
  const polygones = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygones.map((p) => p[0]).filter((ring): ring is number[][] => Array.isArray(ring) && ring.length >= 3);
}

/** Rectangle englobant de tous les contours (coordonnées extrêmes en X et en Y). */
function emprise(rings: number[][][]): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, maxX, minY, maxY };
}

/** Silhouette de la parcelle, centrée et mise à l'échelle dans le cadre (nord en haut). */
function drawPolygonSilhouette(
  doc: jsPDF,
  geometry: ParcelGeometry | null | undefined,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
) {
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(boxX, boxY, boxW, boxH, 2, 2, "FD");

  const rings = contoursExterieurs(geometry);

  if (!rings.length) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...C_MUTED);
    doc.text("Contour non fourni", boxX + boxW / 2, boxY + boxH / 2 + 1, { align: "center" });
    return;
  }

  // Cadrage commun à toutes les parties, pour qu'elles gardent leurs positions relatives
  const { minX, maxX, minY, maxY } = emprise(rings);

  const pad = 4;
  const spanX = Math.max(1e-7, maxX - minX);
  const spanY = Math.max(1e-7, maxY - minY);
  const scale = Math.min((boxW - pad * 2) / spanX, (boxH - pad * 2) / spanY);
  const offsetX = boxX + (boxW - spanX * scale) / 2;
  const offsetY = boxY + (boxH - spanY * scale) / 2;

  doc.setFillColor(...C_GREEN_LIGHT);
  doc.setDrawColor(...C_GREEN);
  doc.setLineWidth(0.5);
  for (const ring of rings) {
    const pts = ring.map(([x, y]) => [offsetX + (x - minX) * scale, offsetY + (maxY - y) * scale]);
    const deltas: number[][] = [];
    for (let i = 1; i < pts.length; i++) {
      deltas.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
    }
    doc.lines(deltas, pts[0][0], pts[0][1], [1, 1], "FD", true);
  }
  doc.setLineWidth(0.2);
}

/** Bandeau sombre en haut de page : titre, sous-titre et numéro de page. */
function drawHeader(doc: jsPDF, subtitle: string, pageNum: number, totalPages: number) {
  doc.setFillColor(...C_DARK);
  doc.rect(0, 0, 210, 24, "F");

  doc.setFillColor(...C_GREEN);
  doc.rect(0, 23, 210, 1.2, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("TERRA / LA LINEA", 14, 11.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(195, 212, 203);
  doc.text(safe(subtitle), 14, 18);

  doc.setFontSize(8);
  doc.text(`Page ${pageNum} / ${totalPages}`, 196, 14, { align: "right" });
}

/** Pied de page : sources et avertissement d'usage. */
function drawFooter(doc: jsPDF) {
  doc.setDrawColor(...C_BORDER);
  doc.line(14, 283, 196, 283);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(...C_MUTED);
  doc.text(
    safe(
      "Sources : IGN RPG & RGE ALTI, SoilGrids 2.0, Open-Meteo ERA5, DRIAS, Agreste, FAO EcoCrop/56/33, ReMIX H2020, ITAB, Terres Inovia, PAC 2023-2027.",
    ),
    14,
    287.5,
  );
  doc.text(
    safe("Outil d'aide à la décision agronomique, résultats estimés et indicatifs : à valider sur le terrain avec un conseiller ou une analyse de terre."),
    14,
    291.5,
  );
}

function drawSectionTitle(doc: jsPDF, title: string, x: number, y: number): number {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...C_GREEN);
  doc.text(safe(title.toUpperCase()), x, y);
  doc.setDrawColor(...C_GREEN);
  doc.setLineWidth(0.35);
  doc.line(x, y + 1.5, x + 22, y + 1.5);
  doc.setLineWidth(0.2);
  return y + 5.8;
}

/** Liste « libellé : valeur » alignée à droite ; renvoie l'ordonnée sous la dernière ligne. */
function drawKvList(
  doc: jsPDF,
  rows: [string, string][],
  x: number,
  y: number,
  width: number,
  lineH = 5.1,
): number {
  let cy = y;
  for (const [k, v] of rows) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...C_MUTED);
    doc.text(safe(k), x, cy);

    // Valeur longue (commune, libellé de culture) : coupée avec « ... » avant de chevaucher le libellé
    const labelW = doc.getTextWidth(safe(k));
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...C_TEXT);
    doc.text(uneLigne(doc, v, Math.max(20, width - labelW - 3)), x + width, cy, { align: "right" });

    doc.setDrawColor(235, 238, 236);
    doc.line(x, cy + 1.5, x + width, cy + 1.5);
    cy += lineH;
  }
  return cy;
}

/** Jauge horizontale d'un score sur 100, bornée entre 0 et 100. */
function drawBar(doc: jsPDF, label: string, score: number, x: number, y: number, w: number) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...C_MUTED);
  doc.text(safe(label), x, y);

  const barY = y + 1.4;
  doc.setFillColor(232, 237, 234);
  doc.roundedRect(x, barY, w, 2.2, 0.8, 0.8, "F");

  doc.setFillColor(...C_GREEN);
  doc.roundedRect(x, barY, Math.max(1, (w * Math.min(100, Math.max(0, score))) / 100), 2.2, 0.8, 0.8, "F");
}

/** Données communes à toutes les pages du rapport. */
interface ReportContext {
  doc: jsPDF;
  profile: ParcelProfile;
  recommendations: RecommendationResult;
  parcelId: string;
  objLabel: string;
  /** Surface retenue pour les calculs : celle de la carte si elle est valide, sinon celle du profil. */
  effectiveHa: number;
  dateStr: string;
  /** Association du comparatif économique et des aides : celle retenue à l'écran, sinon la n° 1 */
  association: Association | undefined;
  /** Terres arables saisies, ou null si la surface de l'exploitation n'est pas connue */
  terresArablesHa: number | null;
}

type Association = RecommendationResult["top_associations"][number];
type Crop = RecommendationResult["top_crops"][number];

const TOTAL_PAGES = 4;
const PAGE_TOP_Y = 32;

/** Libellé de localisation : commune et région détectées, à défaut les coordonnées GPS. */
function regionLabel(profile: ParcelProfile, detectedRegion: DetectedRegion | null | undefined): string {
  if (!detectedRegion) return `${profile.parcel.lat.toFixed(5)}, ${profile.parcel.lon.toFixed(5)}`;
  const commune = detectedRegion.commune
    ? `${detectedRegion.commune} (${detectedRegion.departmentCode}) - `
    : "";
  return commune + detectedRegion.regionName;
}

function bioLabel(bio: boolean | null | undefined): string {
  if (bio === true) return "Oui";
  if (bio === false) return "Non";
  return "Non renseigné";
}

/** Mention du besoin en eau FAO-56 d'une association (vide si inconnu). */
function associationWaterLabel(irrigationMm: number | null | undefined): string {
  if (irrigationMm == null) return "";
  if (irrigationMm === 0) return " | Eau FAO-56 : autonome";
  return ` | Déficit hydrique FAO-56 : ${irrigationMm} mm`;
}

/** Colonne « Eau FAO-56 » du tableau des cultures. */
function cropWaterLabel(crop: Crop): string {
  const wb = crop.water_balance;
  if (!wb) return "n.d.";
  return wb.irrigation_needed_mm === 0 ? "Autonome" : `${wb.irrigation_needed_mm} mm`;
}

function signedPoints(delta: number): string {
  return `${delta >= 0 ? "+" : ""}${delta} pts`;
}

// ---------------------------------------------------------------------------
// Page 1 : informations parcelle et diagnostic pédoclimatique
// ---------------------------------------------------------------------------

function drawParcelCard(
  ctx: ReportContext,
  geometry: ParcelGeometry | null | undefined,
  detectedRegion: DetectedRegion | null | undefined,
  y: number,
): number {
  const { doc, profile, parcelId, objLabel, effectiveHa } = ctx;
  const leftW = 132;
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, leftW, 34, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...C_TEXT);
  doc.text(safe(`Parcelle ${parcelId.slice(0, 38)}`), 19, y + 7.5);

  drawKvList(
    doc,
    [
      ["Localisation / GPS", regionLabel(profile, detectedRegion)],
      ["Surface", `${fmt(effectiveHa, " ha")} (${fmt(Math.round(effectiveHa * 10000), " m²")})`],
      ["Agriculture Biologique", bioLabel(profile.parcel.bio)],
      ["Objectif sélectionné", objLabel],
    ],
    19,
    y + 13.5,
    leftW - 10,
    5.1,
  );

  drawPolygonSilhouette(doc, geometry, 150, y, 46, 34);
  return y + 40;
}

/** Encadré des points d'attention du site, seulement s'il y en a. */
function drawSiteConstraints(ctx: ReportContext, y: number): number {
  const { doc, recommendations } = ctx;
  if (recommendations.site_constraints.length === 0) return y;
  doc.setFillColor(...C_WARN_BG);
  doc.setDrawColor(...C_WARN_BORDER);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  const constraintText = safe("Points d'attention : " + recommendations.site_constraints.join("  |  "));
  const lines = doc.splitTextToSize(constraintText, 174);
  const boxH = Math.max(10, lines.length * 4.5 + 5);
  doc.roundedRect(14, y, 182, boxH, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...C_WARN_TEXT);
  doc.text(lines, 18, y + 5.5);
  return y + boxH + 6;
}

const COL_W = 87;
const COL2_X = 109;

function soilRows(profile: ParcelProfile): [string, string][] {
  const { soil } = profile;
  return [
    ["pH eau", fmt(soil.ph)],
    ["Classe texturale", fmt(soil.texture.texture_class)],
    [
      "Argile / Limon / Sable",
      `${fmt(soil.texture.clay_pct, " %")} / ${fmt(soil.texture.silt_pct, " %")} / ${fmt(soil.texture.sand_pct, " %")}`,
    ],
    ["Drainage", fmt(libelleDrainage(soil.drainage.class))],
    ["Réserve utile (RU)", fmt(soil.drainage.available_water_capacity_mm, " mm")],
    ["Pierrosité", fmt(soil.depth_and_stoniness.coarse_fragments_pct, " %")],
    ["Matière organique", fmt(soil.fertility.organic_matter_pct, " %")],
    ["Carbone organique", fmt(soil.fertility.organic_carbon_g_kg, " g/kg")],
    ["Azote total (N)", fmt(soil.fertility.nitrogen_g_kg, " g/kg")],
    ["CEC", fmt(soil.fertility.cec_cmol_kg, " cmol/kg")],
    ["Densité apparente", fmt(soil.compaction.bulk_density_g_cm3, " g/cm³")],
  ];
}

function climateRows(profile: ParcelProfile): [string, string][] {
  const { temperatures: t, frost, precipitation, evapotranspiration: etp, sunshine, wind } = profile.climate;
  const seas = precipitation.seasonal_mm;
  return [
    ["Température moyenne", fmt(t.annual_mean_c, " °C")],
    ["Extrêmes min / max", `${fmt(t.min_extreme_c, " °C")} / ${fmt(t.max_extreme_c, " °C")}`],
    ["Degrés-jours (°C) été / hiver", `${fmt(t.growing_degree_days_base10)} / ${fmt(t.gdd_winter_crops)}`],
    ["Jours chauds (> 32 °C)", fmt(t.heat_days_per_year, " j/an")],
    ["Jours de gel / saison sans gel", `${fmt(frost.frost_days_per_year, " j")} / ${fmt(frost.frost_free_days, " j")}`],
    ["Pluviométrie annuelle", fmt(precipitation.annual_mm, " mm")],
    ["Pluie Pr/Et/Au/Hi", `${fmt(seas.spring)}/${fmt(seas.summer)}/${fmt(seas.autumn)}/${fmt(seas.winter)} mm`],
    ["ETP annuelle / Bilan", `${fmt(etp.annual_etp_mm, " mm")} / ${fmt(etp.water_balance_mm, " mm")}`],
    ["Déficit estival / Séq. sèche", `${fmt(etp.summer_deficit_mm, " mm")} / ${fmt(etp.max_consecutive_dry_days, " j")}`],
    ["Ensoleillement / Rayonnement", `${fmt(sunshine.annual_hours, " h")} / ${fmt(sunshine.solar_radiation_mj_m2_day, " MJ/m²/j")}`],
    ["Vent moyen / rafales", `${fmt(wind.mean_speed_kmh, " km/h")} / ${fmt(wind.max_gust_kmh, " km/h")}`],
  ];
}

/** Sections 1 et 2 côte à côte (sol à gauche, climat à droite) ; renvoie le bas de la plus longue. */
function drawSoilAndClimate(ctx: ReportContext, y: number): number {
  const { doc, profile } = ctx;
  let yLeft = drawSectionTitle(doc, "1. Diagnostic Sol (0-30 cm)", 14, y);
  yLeft = drawKvList(doc, soilRows(profile), 14, yLeft, COL_W);

  let yRight = drawSectionTitle(doc, "2. Climat (moyenne 10 ans)", COL2_X, y);
  yRight = drawKvList(doc, climateRows(profile), COL2_X, yRight, COL_W);

  return Math.max(yLeft, yRight) + 7;
}

/** Sections 3 et 4 côte à côte : relief à gauche, historique RPG à droite. */
function drawReliefAndHistory(ctx: ReportContext, y: number): void {
  const { doc, profile } = ctx;
  const relief = profile.relief_and_environment;
  const yRel = drawSectionTitle(doc, "3. Relief & Topographie", 14, y);
  drawKvList(
    doc,
    [
      ["Altitude moyenne", fmt(relief.altitude_m, " m")],
      ["Pente calculée", fmt(relief.slope_pct, " %")],
      ["Exposition (azimut)", fmt(relief.aspect_deg, "°")],
    ],
    14,
    yRel,
    COL_W,
  );

  const yHist = drawSectionTitle(doc, "4. Historique cultural (RPG)", COL2_X, y);
  const history = profile.history.rotation_history;
  const histRows: [string, string][] =
    history.length > 0
      ? history.slice(0, 4).map((h) => [String(h.year), `${h.label ?? h.code_cultu ?? "n.d."}${h.code_cultu ? ` (${h.code_cultu})` : ""}`])
      : [["Rotation PAC", "Aucun historique déclaré"]];
  drawKvList(doc, histRows, COL2_X, yHist, COL_W);
}

function drawInformationPage(
  ctx: ReportContext,
  geometry: ParcelGeometry | null | undefined,
  detectedRegion: DetectedRegion | null | undefined,
): void {
  drawHeader(
    ctx.doc,
    `1/4 Informations et diagnostic pédoclimatique | ${ctx.dateStr} | Objectif : ${ctx.objLabel}`,
    1,
    TOTAL_PAGES,
  );
  let y = drawParcelCard(ctx, geometry, detectedRegion, PAGE_TOP_Y);
  y = drawSiteConstraints(ctx, y);
  y = drawSoilAndClimate(ctx, y);
  drawReliefAndHistory(ctx, y);
  drawFooter(ctx.doc);
}

// ---------------------------------------------------------------------------
// Page 2 : prédictions (associations, calendrier, cultures)
// ---------------------------------------------------------------------------

/** Carte d'une association recommandée ; renvoie l'ordonnée de la carte suivante. */
function drawAssociationCard(doc: jsPDF, assoc: Association, idx: number, y: number): number {
  const cardH = 44;
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, 182, cardH, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...C_DARK);
  doc.text(uneLigne(doc, `#${idx + 1}  ${assoc.name}`, 150), 18, y + 6.5);

  doc.setFillColor(...C_GREEN);
  doc.roundedRect(172, y + 2.5, 20, 6.2, 1.5, 1.5, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.5);
  doc.text(`${assoc.score}/100`, 182, y + 6.7, { align: "center" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  doc.setTextColor(...C_GREEN);
  const waterStr = associationWaterLabel(assoc.irrigation_needed_mm);
  doc.text(
    safe(`LER estimé : ${num(assoc.estimated_ler.min, 2)} - ${num(assoc.estimated_ler.max, 2)}${waterStr} | Sources : ${assoc.sources.join(", ")}`),
    18,
    y + 12,
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(...C_TEXT);
  const spText = assoc.species.map((s) => `${s.common_name} (${s.individual_score}/100 : ${s.role})`).join("  +  ");
  doc.text(clampLines(doc, spText, 174, 2), 18, y + 17);

  doc.setTextColor(...C_MUTED);
  doc.setFontSize(7.5);
  doc.text(clampLines(doc, `Agencement : ${assoc.layout_suggestion}. ${assoc.reasons[0] ?? ""}`, 174, 2), 18, y + 25.5);

  const barY = y + 36;
  const synergy = assoc.synergy_breakdown;
  drawBar(doc, `Niches (${synergy.niche_complementarity})`, synergy.niche_complementarity, 18, barY, 39);
  drawBar(doc, `Azote (${synergy.nitrogen_facilitation})`, synergy.nitrogen_facilitation, 62, barY, 39);
  drawBar(doc, `Répulsif-attractif (${synergy.pest_protection})`, synergy.pest_protection, 106, barY, 39);
  drawBar(doc, `Résilience (${synergy.resilience})`, synergy.resilience, 150, barY, 42);

  return y + cardH + 4;
}

/** Calendrier semis/récolte des 3 premières associations (une case par mois). */
function drawCalendar(doc: jsPDF, associations: Association[], startY: number): number {
  let y = drawSectionTitle(doc, "Calendrier cultural indicatif (semis en vert / récolte en doré)", 14, startY);
  const nameColW = 74;
  const monthW = (182 - nameColW) / 12;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...C_MUTED);
  MONTHS_SHORT.forEach((m, i) => {
    doc.text(m, 14 + nameColW + i * monthW + monthW / 2, y, { align: "center" });
  });
  y += 3;

  for (const assoc of associations) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(...C_TEXT);
    doc.text(uneLigne(doc, assoc.name, nameColW - 2), 14, y + 4);

    for (let m = 1; m <= 12; m++) {
      const cx = 14 + nameColW + (m - 1) * monthW + 0.6;
      // Le semis l'emporte sur la récolte si les deux tombent le même mois.
      if (assoc.calendar.sowing_months.includes(m)) doc.setFillColor(...C_GREEN);
      else if (assoc.calendar.harvest_months.includes(m)) doc.setFillColor(...C_GOLD);
      else doc.setFillColor(236, 239, 237);
      doc.roundedRect(cx, y + 0.5, monthW - 1.2, 4.5, 0.8, 0.8, "F");
    }
    y += 6.5;
  }
  return y;
}

/** Tableau des 6 meilleures cultures individuelles. */
function drawTopCrops(doc: jsPDF, crops: Crop[], startY: number): void {
  let y = drawSectionTitle(doc, "Les 6 cultures seules les mieux adaptées", 14, startY);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...C_MUTED);
  doc.text("Culture", 14, y);
  doc.text("Famille", 66, y);
  doc.text("Score", 108, y, { align: "right" });
  doc.text("Sol", 124, y, { align: "right" });
  doc.text("Climat", 142, y, { align: "right" });
  doc.text("Rot.", 158, y, { align: "right" });
  doc.text("Eau FAO-56", 196, y, { align: "right" });
  doc.setDrawColor(...C_BORDER);
  doc.line(14, y + 1.5, 196, y + 1.5);
  y += 5.5;

  for (const c of crops) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...C_TEXT);
    doc.text(uneLigne(doc, c.common_name, 50), 14, y);

    doc.setFont("helvetica", "normal");
    doc.setTextColor(...C_MUTED);
    doc.text(uneLigne(doc, c.botanical_family, 30), 66, y);

    doc.setFont("helvetica", "bold");
    doc.setTextColor(...C_GREEN);
    doc.text(`${c.score}/100`, 108, y, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setTextColor(...C_TEXT);
    doc.text(String(c.subscores.soil), 124, y, { align: "right" });
    doc.text(String(c.subscores.climate), 142, y, { align: "right" });
    doc.text(String(c.subscores.rotation), 158, y, { align: "right" });
    doc.text(cropWaterLabel(c), 196, y, { align: "right" });

    doc.setDrawColor(238, 241, 239);
    doc.line(14, y + 1.6, 196, y + 1.6);
    y += 5.5;
  }
}

function drawPredictionsPage(ctx: ReportContext): void {
  const { doc, recommendations } = ctx;
  doc.addPage();
  drawHeader(
    doc,
    `2/4 Associations proposées | Parcelle ${ctx.parcelId.slice(0, 28)} | ${ctx.objLabel}`,
    2,
    TOTAL_PAGES,
  );

  let y = drawSectionTitle(doc, "Les 3 associations les mieux classées", 14, PAGE_TOP_Y);
  const top3 = recommendations.top_associations.slice(0, 3);
  top3.forEach((assoc, idx) => {
    y = drawAssociationCard(doc, assoc, idx, y);
  });

  y = drawCalendar(doc, top3, y + 2);
  drawTopCrops(doc, recommendations.top_crops.slice(0, 6), y + 5);
  drawFooter(doc);
}

// ---------------------------------------------------------------------------
// Page 3 : rotation pluriannuelle et itinéraire technique
// ---------------------------------------------------------------------------

type RotationPlan = ReturnType<typeof buildMultiYearRotation>;
type Itinerary = ReturnType<typeof buildTechnicalItinerary>;

/** Bandeau de conformité BCAE 7 (vert si conforme, orange sinon). */
function drawBcaeBanner(doc: jsPDF, plan: RotationPlan, y: number): number {
  const compliant = plan.bcae7GlobalCompliant;
  const bcaeBg = compliant ? C_GREEN_LIGHT : C_WARN_BG;
  const bcaeBorder = compliant ? C_GREEN : C_WARN_BORDER;
  const bcaeText = compliant ? C_GREEN : C_WARN_TEXT;

  // Police du résumé posée avant la coupe, pour que la largeur des lignes soit la bonne
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.4);
  const summaryLines = clampLines(doc, plan.bcae7Summary, 174, 4);
  const boxH = Math.max(15, 9 + summaryLines.length * 3.8);
  doc.setFillColor(...bcaeBg);
  doc.setDrawColor(...bcaeBorder);
  doc.roundedRect(14, y, 182, boxH, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...bcaeText);
  doc.text(safe(compliant ? "Rotation conforme BCAE 7" : "Attention : conformité BCAE 7"), 18, y + 5.2);
  doc.setFontSize(7.6);
  doc.text(
    safe(`Coupure maladies : ${plan.sanitaryBreakScore}/100  |  Coupure adventices : ${plan.weedBreakScore}/100`),
    192,
    y + 5.2,
    { align: "right" },
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.4);
  doc.setTextColor(...C_TEXT);
  doc.text(summaryLines, 18, y + 10.2);
  return y + boxH + 4;
}

/** Carte d'une année de rotation (An 1 à An 4). */
function drawRotationStep(doc: jsPDF, step: RotationPlan["steps"][number], y: number): number {
  const stepH = 20;
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, 182, stepH, 2, 2, "FD");

  doc.setFillColor(...C_GREEN);
  doc.roundedRect(17, y + 3, 25, 6, 1.2, 1.2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.text(safe(`An ${step.yearIndex} (${step.campaignLabel})`), 29.5, y + 7, { align: "center" });

  doc.setTextColor(...C_DARK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.8);
  doc.text(uneLigne(doc, step.association.name, 82), 45, y + 6.8);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.6);
  doc.setTextColor(...C_GREEN);
  doc.text(
    safe(`${step.seasonType} | LER ${num(step.association.estimated_ler.min, 2)}-${num(step.association.estimated_ler.max, 2)} | ${step.association.score}/100`),
    192,
    y + 6.8,
    { align: "right" },
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...C_MUTED);
  const noteLine = safe(
    `Familles : ${step.families.join(" + ")} | Sanitaire : ${step.diseaseBreakNote} | Adventices : ${step.weedBreakNote}`,
  );
  doc.text(clampLines(doc, noteLine, 174, 2), 18, y + 12.2);

  return y + stepH + 2.5;
}

/** Lignes de semis d'une espèce : densité et dose, puis fenêtre de semis (au plus `maxFenetre` lignes). */
function seedingLines(doc: jsPDF, d: Itinerary["seedingDensities"][number], maxFenetre: number): string[] {
  const l = libellesSemis(d);
  const dose = safe(`${l.densite ? `Densité ${l.densite} | ` : ""}Dose ${l.dose} | Source : ${l.sourceCourte}`);
  const fenetre = doc.splitTextToSize(safe(`Semis : ${l.fenetre}`), 174) as string[];
  return [doc.splitTextToSize(dose, 174)[0] ?? "", ...fenetre.slice(0, maxFenetre)];
}

const DOSE_LINE_H = 3.5;

/**
 * Encadré des densités de semis du mélange n° 1. La fenêtre de semis tient sur deux lignes, une seule
 * si l'encadré dépasserait `maxBottom` (la page doit encore contenir récolte, triage et désherbage).
 */
function drawSeedingDensities(doc: jsPDF, itin: Itinerary, y: number, maxBottom: number): number {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  const heightFor = (lines: string[][]) => 12 + lines.reduce((h, ls) => h + 6 + ls.length * DOSE_LINE_H, 0);
  let lines = itin.seedingDensities.map((d) => seedingLines(doc, d, 2));
  if (y + heightFor(lines) > maxBottom) lines = itin.seedingDensities.map((d) => seedingLines(doc, d, 1));
  const doseBoxH = heightFor(lines);

  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, 182, doseBoxH, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...C_DARK);
  doc.text("Densités de semis (% de la dose pure) et implantation", 18, y + 5.2);

  let dy = y + 10.2;
  itin.seedingDensities.forEach((d, i) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(...C_GREEN);
    doc.text(safe(`${d.commonName} (${d.pureDosePct})`), 18, dy);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.3);
    doc.setTextColor(...C_TEXT);
    const meta = safe(`${d.role} | Prof. ${d.sowingDepthCm} - ${d.note}`);
    doc.text(doc.splitTextToSize(meta, 126)[0] ?? "", 68, dy);

    doc.setFontSize(7);
    doc.setTextColor(...C_MUTED);
    lines[i].forEach((line, j) => doc.text(line, 18, dy + DOSE_LINE_H * (j + 1)));
    dy += 6 + lines[i].length * DOSE_LINE_H;
  });
  return y + doseBoxH + 3;
}

/** Deux cartes côte à côte : compatibilité de récolte et triage. */
function drawHarvestAndSorting(doc: jsPDF, itin: Itinerary, y: number): number {
  const halfW = 89;
  const colR = 107;
  const card2H = 30;

  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, halfW, card2H, 2, 2, "FD");
  doc.roundedRect(colR, y, halfW, card2H, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...C_DARK);
  doc.text("Compatibilité de récolte", 18, y + 5.5);
  doc.setFontSize(7.5);
  doc.setTextColor(...C_GREEN);
  doc.text(safe(`${itin.harvestCompatibility.status} (${itin.harvestCompatibility.commonMonths})`), 18, y + 10.2);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...C_MUTED);
  doc.text(doc.splitTextToSize(safe(itin.harvestCompatibility.detail), halfW - 8).slice(0, 4), 18, y + 15);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...C_DARK);
  doc.text(SORTING_LABEL, colR + 4, y + 5.5);
  doc.setFontSize(7.5);
  doc.setTextColor(...C_GREEN);
  doc.text(doc.splitTextToSize(safe(itin.sortingAndSeparation.method), halfW - 8)[0] ?? "", colR + 4, y + 10.2);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...C_MUTED);
  const sortTxt = safe(`Réglage : ${itin.sortingAndSeparation.sieveAdvice}. ${itin.sortingAndSeparation.detail}`);
  doc.text(doc.splitTextToSize(sortTxt, halfW - 8).slice(0, 4), colR + 4, y + 15);

  return y + card2H + 3;
}

/** Encadré du désherbage sans chimie (faux-semis, mécanique, étouffement). */
function drawWeeding(doc: jsPDF, itin: Itinerary, y: number): void {
  const weedBoxH = 29;
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, 182, weedBoxH, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...C_DARK);
  doc.text("Gestion des adventices sans chimie", 18, y + 5.2);

  const weedItems: [string, string][] = [
    ["Faux-semis", itin.nonChemicalWeeding.preSowing],
    ["Mécanique", itin.nonChemicalWeeding.mechanicalPasses],
    ["Étouffement", itin.nonChemicalWeeding.biologicalSuppression],
  ];
  let wy = y + 10.2;
  for (const [lbl, txt] of weedItems) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.3);
    doc.setTextColor(...C_GREEN);
    doc.text(safe(`${lbl} :`), 18, wy);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...C_TEXT);
    doc.text(doc.splitTextToSize(safe(txt), 152).slice(0, 1), 40, wy);
    wy += 6;
  }
}

function drawRotationPage(ctx: ReportContext): void {
  const { doc, profile, recommendations } = ctx;
  doc.addPage();
  drawHeader(
    doc,
    `3/4 Rotation pluriannuelle et itinéraire technique | Parcelle ${ctx.parcelId.slice(0, 28)}`,
    3,
    TOTAL_PAGES,
  );

  const rotationPlan = buildMultiYearRotation(profile, recommendations, 4);
  let y = drawSectionTitle(doc, "1. Planificateur de rotation pluriannuelle (4 ans)", 14, PAGE_TOP_Y);
  y = drawBcaeBanner(doc, rotationPlan, y);
  for (const step of rotationPlan.steps) y = drawRotationStep(doc, step, y);

  // Section 2 : itinéraire technique du mélange n° 1
  const top1 = recommendations.top_associations[0];
  if (top1) {
    const itin = buildTechnicalItinerary(top1, profile);
    y = drawSectionTitle(doc, `2. Itinéraire technique détaillé - #1 ${top1.name}`, 14, y + 4);
    // Récolte et triage (30 + 3), désherbage (29) et marge au-dessus du pied de page (283)
    y = drawSeedingDensities(doc, itin, y, 283 - 3 - 33 - 29);
    y = drawHarvestAndSorting(doc, itin, y);
    drawWeeding(doc, itin, y);
  }

  drawFooter(doc);
}

// ---------------------------------------------------------------------------
// Page 4 : climat 2050, comparatif économique et aides publiques
// ---------------------------------------------------------------------------

type ClimateComparison = ReturnType<typeof compareClimateHorizons>;

/**
 * Quatre tuiles d'écart climatique aujourd'hui / 2050 : [libellé, valeurs, badge]. Arrondis et signes
 * identiques à l'onglet Climat 2050.
 */
function climateTiles(cd: ClimateComparison["climateDeltas"]): [string, string, string][] {
  return [
    [
      "Température moyenne",
      `${num(cd.todayMeanTempC, 1)} -> ${num(cd.futureMeanTempC, 1)} °C`,
      `${ecartSigne(cd.futureMeanTempC - cd.todayMeanTempC, 1)} °C`,
    ],
    [
      "Pluies d'été (juin-août)",
      `${num(cd.todaySummerRainMm)} -> ${num(cd.futureSummerRainMm)} mm`,
      `${ecartSigne(cd.futureSummerRainMm - cd.todaySummerRainMm)} mm`,
    ],
    [
      "Déficit hydrique estival",
      `${num(cd.todaySummerDeficitMm)} -> ${num(cd.futureSummerDeficitMm)} mm`,
      `${ecartSigne(cd.futureSummerDeficitMm - cd.todaySummerDeficitMm)} mm`,
    ],
    [
      "Chaleur (> 32 °C) / Gel",
      `${cd.todayHeatDays}->${cd.futureHeatDays} j | ${cd.todayFrostDays}->${cd.futureFrostDays} j`,
      `Période sèche max ${cd.todayDryDaysMax}->${cd.futureDryDaysMax} j`,
    ],
  ];
}

function drawClimateTiles(doc: jsPDF, proj: ClimateComparison, y: number): number {
  const tileW = 44;
  climateTiles(proj.climateDeltas).forEach(([label, val, badge], i) => {
    const tx = 14 + i * (tileW + 2);
    doc.setFillColor(...C_BG_CARD);
    doc.setDrawColor(...C_BORDER);
    doc.roundedRect(tx, y, tileW, 17, 1.8, 1.8, "FD");

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(...C_MUTED);
    doc.text(uneLigne(doc, label, tileW - 5), tx + 2.5, y + 4.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(...C_DARK);
    doc.text(uneLigne(doc, val, tileW - 5), tx + 2.5, y + 10);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(...C_WARN_TEXT);
    doc.text(uneLigne(doc, badge, tileW - 5), tx + 2.5, y + 14.8);
  });
  return y + 20;
}

/** Classements comparés : top 3 actuel et son évolution, top 3 recommandé en 2050 (comme à l'écran). */
function drawClimateRankings(doc: jsPDF, proj: ClimateComparison, y: number): number {
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, 182, 24, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...C_DARK);
  doc.text("Les 3 meilleures aujourd'hui -> note en 2050", 18, y + 5);
  doc.text("Les 3 meilleures en 2050", 109, y + 5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  proj.todayTop3.slice(0, 3).forEach((item, idx) => {
    doc.setTextColor(...C_TEXT);
    const suffix = ` (${item.todayScore} -> ${item.futureScore}/100, ${signedPoints(item.scoreDelta)})`;
    const name = uneLigne(doc, `#${idx + 1} ${item.name}`, 87 - doc.getTextWidth(safe(suffix)));
    doc.text(name + safe(suffix), 18, y + 10 + idx * 4.5);
  });

  proj.futureTop3.slice(0, 3).forEach((item, idx) => {
    doc.setTextColor(...C_GREEN);
    const rang = item.todayRank ? `était #${item.todayRank}` : "nouveau";
    // « +0 pts » n'apporte rien à côté de « nouveau » (même règle qu'à l'écran)
    const delta = item.todayRank || item.scoreDelta !== 0 ? `, ${signedPoints(item.scoreDelta)}` : "";
    const suffix = ` (${item.futureScore}/100, ${rang}${delta})`;
    const name = uneLigne(doc, `#${idx + 1} ${item.name}`, 83 - doc.getTextWidth(safe(suffix)));
    doc.text(name + safe(suffix), 109, y + 10 + idx * 4.5);
  });
  return y + 26.5;
}

/** Section 1 : projections climatiques 2050 (DRIAS). */
function drawClimateProjection(ctx: ReportContext, startY: number): number {
  const { doc } = ctx;
  const proj = compareClimateHorizons(ctx.profile, "2050");
  let y = drawSectionTitle(doc, "1. Projections climatiques 2050 (DRIAS, indicatif)", 14, startY);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...C_MUTED);
  const scenario = clampLines(doc, `Scénario : ${proj.scenarioLabel}. Écarts projetés appliqués au climat actuel de la parcelle.`, 182, 2);
  doc.text(scenario, 14, y);
  y += scenario.length * 3.4 + 1;
  y = drawClimateTiles(doc, proj, y);
  y = drawClimateRankings(doc, proj, y);

  doc.setFont("helvetica", "italic");
  doc.setFontSize(7.2);
  doc.setTextColor(...C_MUTED);
  const adaptLines = clampLines(doc, proj.adaptationSummary, 182, 3);
  doc.text(adaptLines, 14, y + 2);
  return y + adaptLines.length * 3.8 + 4;
}

/**
 * Section 2 : comparatif économique de l'association retenue, face à la même référence que l'onglet
 * Comparatif (culture principale seule chiffrée sur ce champ, à défaut un repère de marge).
 */
function drawEconomics(ctx: ReportContext, assoc: Association, startY: number): number {
  const { doc, effectiveHa } = ctx;
  const econ = estimateAssociationEconomics(assoc, ctx.profile, effectiveHa);
  const seule = cultureSeule(assoc, ctx.profile);
  const refHa = seule ? seule.margeHa : HYPOTHESES_DEFAUT.profitHa;
  const nomRef = seule ? `${seule.espece} ${seul(seule.espece)}` : "Culture seule";
  const deltaHa = econ.grossMarginEurHa - refHa;
  const totalRef = Math.round(refHa * effectiveHa);
  const totalDelta = econ.grossMarginTotalEur - totalRef;

  const zone = econ.agresteZone.replace(/^Agreste\s*·\s*/, "");
  let y = drawSectionTitle(doc, "2. Comparatif économique (estimations)", 14, startY);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...C_MUTED);
  doc.text(uneLigne(doc, `${assoc.name} | Agreste ${zone} | ${num(effectiveHa, 2)} ha`, 182), 14, y);
  y += 2.5;

  const econBoxH = 52;
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, 182, econBoxH, 2, 2, "FD");

  // Colonne gauche : rendement, produit, marge et référence
  drawKvList(
    doc,
    [
      ["Rendement combiné estimé", `${num(econ.totalYieldQha, 1)} q/ha (LER ${num(econ.lerMid, 2)})`],
      ["Produit brut estimé", `${num(econ.grossRevenueEurHa)}${EUR_HA}`],
      ["Charges opérationnelles estimées", `${num(econ.costs.totalOperationalEurHa)}${EUR_HA}`],
      ["Marge brute estimée / ha", `${num(econ.grossMarginEurHa)}${EUR_HA}`],
      [`Marge ${nomRef.toLowerCase()} (référence)`, `${num(refHa)}${EUR_HA}`],
      ["Écart / ha par rapport à la référence", `${deltaHa >= 0 ? "+" : ""}${num(deltaHa)}${EUR_HA}`],
    ],
    18,
    y + 6,
    83,
    6.4,
  );

  // Colonne droite : détail des charges, comme la bande de l'onglet Comparatif
  drawKvList(
    doc,
    [
      ["Semences (mélange)", `${num(econ.costs.seedsEurHa)}${EUR_HA}`],
      ["Engrais et azote", `${num(econ.costs.fertilizerEurHa)}${EUR_HA}${econ.nSavingRatePct > 0 ? ` (-${econ.nSavingRatePct} % estimé)` : ""}`],
      ["Produits phytosanitaires", `${num(econ.costs.phytoEurHa)}${EUR_HA}${econ.pSavingRatePct > 0 ? ` (-${econ.pSavingRatePct} % estimé)` : ""}`],
      ["Triage et séparation", `${num(econ.costs.sortingEurHa)}${EUR_HA}`],
      ["Semis en deux passages", `${num(econ.costs.mechanizationEurHa)}${EUR_HA}`],
      ["Total charges", `${num(econ.costs.totalOperationalEurHa)}${EUR_HA}`],
    ],
    109,
    y + 6,
    83,
    6.4,
  );

  // Bandeau : marge sur la parcelle et écart annuel avec la référence
  const by = y + econBoxH - 4.5;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...C_DARK);
  doc.text(
    uneLigne(
      doc,
      `Marge brute estimée sur ${num(effectiveHa, 2)} ha, par an : ${num(econ.grossMarginTotalEur)} EUR contre ${num(totalRef)} EUR pour ${nomRef.toLowerCase()} (référence)`,
      140,
    ),
    18,
    by,
  );
  doc.setTextColor(...(totalDelta >= 0 ? C_GREEN : ([160, 50, 50] as [number, number, number])));
  doc.text(`${totalDelta >= 0 ? "+" : ""}${safe(num(totalDelta))} EUR / an`, 192, by, { align: "right" });

  doc.setFont("helvetica", "italic");
  doc.setFontSize(6.8);
  doc.setTextColor(...C_MUTED);
  const note = clampLines(
    doc,
    `Estimations indicatives en année normale : bilan hydrique FAO-56, réponse du rendement FAO-33, facteur régional Agreste x${num(econ.agresteFactor, 2)}, prix moyens indicatifs 2024-2026 (sources : Agreste, FAO). ` +
      (seule
        ? `Référence : ${nomRef.toLowerCase()}, chiffré sur ce champ avec les mêmes données (pas forcément la culture en place).`
        : `Référence : repère de ${HYPOTHESES_DEFAUT.profitHa} EUR/ha (pas de culture seule chiffrable pour ce mélange).`),
    182,
    2,
  );
  doc.text(note, 14, y + econBoxH + 3.5);
  let yRef = y + econBoxH + 3.5 + note.length * 3.2 + 1.5;

  // Repères de l'onglet Comparatif : culture en place (RPG) si elle est chiffrée, puis principale seule
  for (const c of comparaisonsMarge(econ, effectiveHa)) {
    const ecart = `${c.ecartHa >= 0 ? "+" : ""}${num(c.ecartHa)} EUR/ha (${c.ecartTotalEur >= 0 ? "+" : ""}${num(c.ecartTotalEur)} EUR/an)`;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...(c.ecartHa >= 0 ? C_GREEN : ([160, 50, 50] as [number, number, number])));
    doc.text(safe(ecart), 196, yRef, { align: "right" });
    const ecartW = doc.getTextWidth(safe(ecart)) + 4;
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...C_TEXT);
    const detail = `${c.titre} : ${c.libelle}, ${num(c.margeRefHa)} EUR/ha de marge brute${c.rendementNonAjuste ? ", rendement moyen national non ajusté" : ""}`;
    doc.text(uneLigne(doc, detail, 182 - ecartW), 14, yRef);
    yRef += 3.8;
    if (c.note) {
      doc.setFont("helvetica", "italic");
      doc.setTextColor(...C_MUTED);
      doc.text(uneLigne(doc, c.note, 182), 14, yRef);
      yRef += 3.8;
    }
  }
  return yRef + 3;
}

const ELIGIBILITE_LABEL: Record<Eligibilite, string> = {
  oui: "Éligible",
  possible: "Possible",
  non: "Non éligible",
};

/**
 * Section 3 : aides publiques de l'association retenue, calculées comme l'onglet Aides avec ses réglages
 * par défaut (surface de l'exploitation non saisie, ni bio ni montagne) : les points d'écorégime et son
 * estimation supposent que la parcelle est toute la surface de l'exploitation, et le PDF le dit.
 */
function drawSubsidies(ctx: ReportContext, assoc: Association, detectedRegion: DetectedRegion | null | undefined, startY: number): void {
  const { doc, effectiveHa } = ctx;
  const saisie = ctx.terresArablesHa;
  const res = computeAides(assoc, effectiveHa, {
    terresArablesHa: saisie ?? effectiveHa,
    surfaceExploitationConnue: saisie != null,
    bio: false,
    montagne: false,
  });
  const regTitleSuffix = detectedRegion ? ` - ${detectedRegion.regionName}` : "";
  let y = drawSectionTitle(doc, `3. Aides publiques ${AIDES_CAMPAGNE} (indicatif)${regTitleSuffix}`, 14, startY);

  const eco = res.ecoRegime;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.4);
  doc.setTextColor(...C_DARK);
  const code = res.codeTelepac ? `${res.codeTelepac.code} (${res.codeTelepac.libelle})` : `Culture principale (${res.sansCode})`;
  doc.text(uneLigne(doc, `${res.typeMelange} | Code de déclaration proposé : ${code}`, 182), 14, y);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...C_TEXT);
  const ecoLine = `Écorégime (${eco.categorie}) : ${eco.points} point${eco.points > 1 ? "s" : ""}, ${
    eco.surfaceConnue
      ? `${num(eco.partTerresArables * 100, 1)} % des terres arables`
      : "si cette parcelle était toute votre surface (terres arables de l'exploitation à saisir dans l'onglet Aides)"
  } | 4 points pour le niveau de base, 5 pour le supérieur`;
  const ecoLines = clampLines(doc, ecoLine, 182, 2);
  doc.text(ecoLines, 14, y + 3.8);
  y += 3.8 + ecoLines.length * 3.4 + 3;

  for (const a of res.aides) {
    // Bas de page atteint : les aides restantes sont omises plutôt que de déborder sur le pied de page.
    if (y > 268) break;
    const est = a.estimationEur != null ? `~ ${Math.round(a.estimationEur).toLocaleString("fr-FR")} EUR/an` : "";

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(...(a.eligibilite === "non" ? C_MUTED : C_GREEN));
    const badge = `[${ELIGIBILITE_LABEL[a.eligibilite]}]`;
    doc.text(badge, 14, y);

    doc.setTextColor(...C_DARK);
    const estW = est ? doc.getTextWidth(safe(est)) + 4 : 0;
    doc.text(uneLigne(doc, a.titre, 182 - 22 - estW), 36, y);
    if (est) {
      doc.setTextColor(...C_GREEN);
      doc.text(safe(est), 196, y, { align: "right" });
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.9);
    doc.setTextColor(...C_MUTED);
    const detail = est && a.estimationLabel ? `Estimation ${a.estimationLabel}. ${a.montant ?? ""}` : (a.montant ?? a.pourquoi);
    doc.text(uneLigne(doc, detail, 182), 14, y + 3.6);

    doc.setDrawColor(238, 241, 239);
    doc.line(14, y + 5.2, 196, y + 5.2);
    y += 8.6;
  }

  if (y <= 274) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(6.9);
    doc.setTextColor(...C_MUTED);
    const note = clampLines(
      doc,
      `Montants indicatifs : ${AIDES_ANNEE_MONTANTS} ; fixés chaque année par arrêté, à confirmer sur telepac ou auprès de votre DDT(M) avant toute décision. Sources : notices telepac, arrêtés publiés sur Légifrance, instruction DGPE sur l'écorégime.`,
      182,
      2,
    );
    doc.text(note, 14, y);
  }
}

function drawOutlookPage(ctx: ReportContext, detectedRegion: DetectedRegion | null | undefined): void {
  const { doc } = ctx;
  doc.addPage();
  drawHeader(
    doc,
    `4/4 Climat 2050, comparatif économique et aides publiques | Parcelle ${ctx.parcelId.slice(0, 22)}`,
    4,
    TOTAL_PAGES,
  );

  let y = drawClimateProjection(ctx, PAGE_TOP_Y);
  const assoc = ctx.association;
  if (assoc) {
    y = drawEconomics(ctx, assoc, y);
    drawSubsidies(ctx, assoc, detectedRegion, y);
  }
  drawFooter(doc);
}

/**
 * Génère le rapport agronomique PDF complet (4 pages A4) résumant l'ensemble des 7 onglets :
 * Page 1 : Informations (Parcelle, Sol, Climat, Relief, Historique RPG)
 * Page 2 : Prédictions (Top 3 associations, Calendrier, Top 6 cultures)
 * Page 3 : Rotation pluriannuelle (4 ans + BCAE 7) & Itinéraire technique (#1)
 * Page 4 : Projections Climat 2050 (DRIAS), Comparatif économique (Agreste) & Aides publiques
 */
export function buildReportPdf({
  profile,
  recommendations,
  geometry,
  surfaceHa,
  detectedRegion,
  association,
  terresArablesHa,
}: ReportPdfInput): jsPDF {
  const hasValidSurface = surfaceHa != null && Number.isFinite(surfaceHa) && surfaceHa > 0;
  const ctx: ReportContext = {
    doc: new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" }),
    profile,
    recommendations,
    parcelId: profile.parcel.id_parc ?? "Non identifiée",
    objLabel: OBJECTIVE_LABELS[recommendations.objective] ?? recommendations.objective,
    effectiveHa: hasValidSurface ? surfaceHa : (profile.parcel.surface_ha ?? 1),
    dateStr: new Date().toLocaleDateString("fr-FR"),
    association: association ?? recommendations.top_associations[0],
    terresArablesHa: terresArablesHa != null && Number.isFinite(terresArablesHa) && terresArablesHa > 0 ? terresArablesHa : null,
  };

  drawInformationPage(ctx, geometry, detectedRegion);
  drawPredictionsPage(ctx);
  drawRotationPage(ctx);
  drawOutlookPage(ctx, detectedRegion);
  return ctx.doc;
}


/** Déclenche le téléchargement du rapport PDF dans le navigateur. */
export function downloadReportPdf(input: ReportPdfInput): void {
  const doc = buildReportPdf(input);
  const rawId = input.profile.parcel.id_parc ?? "parcelle";
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 48);
  doc.save(`rapport_terra_${safeId}.pdf`);
}
