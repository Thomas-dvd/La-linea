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
import {
  EUROPEAN_SUBSIDIES,
  NATIONAL_SUBSIDIES,
  REGIONAL_SUBSIDIES,
  type DetectedRegion,
} from "../src/lib/data/subsidies";
import type { ParcelGeometry } from "../src/lib/types";

export interface ReportPdfInput {
  profile: ParcelProfile;
  recommendations: RecommendationResult;
  geometry?: ParcelGeometry | null;
  surfaceHa?: number | null;
  detectedRegion?: DetectedRegion | null;
}

const OBJECTIVE_LABELS: Record<string, string> = {
  rendement: "Rendement & synergies",
  resilience_secheresse: "Résilience sécheresse",
  zero_intrant: "Zéro intrant (azote & push-pull)",
  maraichage: "Maraîchage diversifié",
};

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

function fmt(val: number | string | null | undefined, suffix = ""): string {
  if (val == null || val === "") return "-";
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "-";
    return `${val.toLocaleString("fr-FR")}${suffix}`;
  }
  return `${val}${suffix}`;
}

/** Normalise les caractères spéciaux non supportés par la police Helvetica intégrée de jsPDF. */
function safe(text: string): string {
  return text
    .replaceAll("\u202f", " ")
    .replaceAll("\u00a0", " ")
    .replaceAll("–", "-")
    .replaceAll("—", "-")
    .replaceAll("’", "'")
    .replaceAll("«", '"')
    .replaceAll("»", '"')
    .replaceAll("œ", "oe")
    .replaceAll("Œ", "OE")
    .replaceAll("→", "->")
    .replaceAll("↔", "<->")
    .replaceAll("≥", ">=")
    .replaceAll("≤", "<=")
    .replaceAll("≈", "~")
    .replaceAll("€", "EUR")
    .replaceAll("·", "|");
}

/**
 * Contours extérieurs à dessiner : un par polygone. Un îlot ou une parcelle en plusieurs morceaux est un
 * MultiPolygon ; seul le premier morceau était dessiné, agrandi comme s'il était toute la parcelle.
 */
export function contoursExterieurs(geometry: ParcelGeometry | null | undefined): number[][][] {
  if (!geometry) return [];
  const polygones = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygones.map((p) => p[0]).filter((ring): ring is number[][] => Array.isArray(ring) && ring.length >= 3);
}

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
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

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
    safe("Outil d'aide a la decision agronomique - a valider sur le terrain avec un conseiller ou une analyse de terre."),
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

    doc.setFont("helvetica", "bold");
    doc.setTextColor(...C_TEXT);
    doc.text(safe(v), x + width, cy, { align: "right" });

    doc.setDrawColor(235, 238, 236);
    doc.line(x, cy + 1.5, x + width, cy + 1.5);
    cy += lineH;
  }
  return cy;
}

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
}: ReportPdfInput): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const totalPages = 4;
  const dateStr = new Date().toLocaleDateString("fr-FR");
  const objLabel = OBJECTIVE_LABELS[recommendations.objective] ?? recommendations.objective;
  const parcelId = profile.parcel.id_parc ?? "Non identifiee";
  const effectiveHa =
    surfaceHa != null && Number.isFinite(surfaceHa) && surfaceHa > 0
      ? surfaceHa
      : profile.parcel.surface_ha ?? 1;

  // =========================================================================
  // PAGE 1 : ONGLET INFORMATIONS (PARCELLE & DIAGNOSTIC PÉDOCLIMATIQUE)
  // =========================================================================
  drawHeader(
    doc,
    `1/4 Informations & Diagnostic pedoclimatique | ${dateStr} | Objectif : ${objLabel}`,
    1,
    totalPages,
  );

  let y = 32;

  const leftW = 132;
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, leftW, 34, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...C_TEXT);
  doc.text(safe(`Parcelle ${parcelId.slice(0, 38)}`), 19, y + 7.5);

  const regionLine = detectedRegion
    ? `${detectedRegion.commune ? `${detectedRegion.commune} (${detectedRegion.departmentCode}) - ` : ""}${detectedRegion.regionName}`
    : `${profile.parcel.lat.toFixed(5)}, ${profile.parcel.lon.toFixed(5)}`;

  drawKvList(
    doc,
    [
      ["Localisation / GPS", regionLine],
      [
        "Surface",
        `${fmt(effectiveHa, " ha")} (${fmt(Math.round(effectiveHa * 10000), " m2")})`,
      ],
      ["Agriculture Biologique", profile.parcel.bio === true ? "Oui" : profile.parcel.bio === false ? "Non" : "Non renseigne"],
      ["Objectif selectionne", objLabel],
    ],
    19,
    y + 13.5,
    leftW - 10,
    5.1,
  );

  drawPolygonSilhouette(doc, geometry, 150, y, 46, 34);
  y += 40;

  if (recommendations.site_constraints.length > 0) {
    doc.setFillColor(...C_WARN_BG);
    doc.setDrawColor(...C_WARN_BORDER);
    const constraintText = safe("Points d'attention : " + recommendations.site_constraints.join("  |  "));
    const lines = doc.splitTextToSize(constraintText, 174);
    const boxH = Math.max(10, lines.length * 4.5 + 5);
    doc.roundedRect(14, y, 182, boxH, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...C_WARN_TEXT);
    doc.text(lines, 18, y + 5.5);
    y += boxH + 6;
  }

  const colW = 87;
  const col2X = 109;
  const yColsStart = y;

  let yLeft = drawSectionTitle(doc, "1. Diagnostic Sol (0-30 cm)", 14, yColsStart);
  yLeft = drawKvList(
    doc,
    [
      ["pH eau", fmt(profile.soil.ph)],
      ["Classe texturale", fmt(profile.soil.texture.texture_class)],
      [
        "Argile / Limon / Sable",
        `${fmt(profile.soil.texture.clay_pct, "%")} / ${fmt(profile.soil.texture.silt_pct, "%")} / ${fmt(profile.soil.texture.sand_pct, "%")}`,
      ],
      ["Drainage", fmt(profile.soil.drainage.class)],
      ["Reserve utile (RU)", fmt(profile.soil.drainage.available_water_capacity_mm, " mm")],
      ["Pierrosite", fmt(profile.soil.depth_and_stoniness.coarse_fragments_pct, " %")],
      ["Matiere organique", fmt(profile.soil.fertility.organic_matter_pct, " %")],
      ["Carbone organique", fmt(profile.soil.fertility.organic_carbon_g_kg, " g/kg")],
      ["Azote total (N)", fmt(profile.soil.fertility.nitrogen_g_kg, " g/kg")],
      ["CEC", fmt(profile.soil.fertility.cec_cmol_kg, " cmol/kg")],
      ["Densite apparente", fmt(profile.soil.compaction.bulk_density_g_cm3, " g/cm3")],
    ],
    14,
    yLeft,
    colW,
  );

  let yRight = drawSectionTitle(doc, "2. Climat (moyenne 10 ans)", col2X, yColsStart);
  const seas = profile.climate.precipitation.seasonal_mm;
  yRight = drawKvList(
    doc,
    [
      ["Temperature moyenne", fmt(profile.climate.temperatures.annual_mean_c, " C")],
      [
        "Extremes min / max",
        `${fmt(profile.climate.temperatures.min_extreme_c, " C")} / ${fmt(profile.climate.temperatures.max_extreme_c, " C")}`,
      ],
      ["Degres-jours ete / hiver", `${fmt(profile.climate.temperatures.growing_degree_days_base10)} / ${fmt(profile.climate.temperatures.gdd_winter_crops)}`],
      ["Jours chauds (> 32 C)", fmt(profile.climate.temperatures.heat_days_per_year, " j/an")],
      ["Jours de gel / saison sans gel", `${fmt(profile.climate.frost.frost_days_per_year, " j")} / ${fmt(profile.climate.frost.frost_free_days, " j")}`],
      ["Pluviometrie annuelle", fmt(profile.climate.precipitation.annual_mm, " mm")],
      ["Pluie Pr/Et/Au/Hi", `${fmt(seas.spring)}/${fmt(seas.summer)}/${fmt(seas.autumn)}/${fmt(seas.winter)} mm`],
      ["ETP annuelle / Bilan", `${fmt(profile.climate.evapotranspiration.annual_etp_mm, " mm")} / ${fmt(profile.climate.evapotranspiration.water_balance_mm, " mm")}`],
      ["Deficit estival / Seq. seche", `${fmt(profile.climate.evapotranspiration.summer_deficit_mm, " mm")} / ${fmt(profile.climate.evapotranspiration.max_consecutive_dry_days, " j")}`],
      ["Ensoleillement / Rayonnement", `${fmt(profile.climate.sunshine.annual_hours, " h")} / ${fmt(profile.climate.sunshine.solar_radiation_mj_m2_day, " MJ")}`],
      ["Vent moyen / rafales", `${fmt(profile.climate.wind.mean_speed_kmh)} / ${fmt(profile.climate.wind.max_gust_kmh, " km/h")}`],
    ],
    col2X,
    yRight,
    colW,
  );

  y = Math.max(yLeft, yRight) + 7;

  const yBotStart = y;
  let yRel = drawSectionTitle(doc, "3. Relief & Topographie", 14, yBotStart);
  drawKvList(
    doc,
    [
      ["Altitude moyenne", fmt(profile.relief_and_environment.altitude_m, " m")],
      ["Pente calculee", fmt(profile.relief_and_environment.slope_pct, " %")],
      ["Exposition (azimut)", fmt(profile.relief_and_environment.aspect_deg, " deg")],
    ],
    14,
    yRel,
    colW,
  );

  let yHist = drawSectionTitle(doc, "4. Historique Cultural (RPG)", col2X, yBotStart);
  const histRows: [string, string][] =
    profile.history.rotation_history.length > 0
      ? profile.history.rotation_history.slice(0, 4).map((h) => [String(h.year), `${h.label} (${h.code_cultu})`])
      : [["Rotation PAC", "Aucun historique declare"]];
  drawKvList(doc, histRows, col2X, yHist, colW);

  drawFooter(doc);

  // =========================================================================
  // PAGE 2 : ONGLET PRÉDICTIONS (TOP 3 ASSOCIATIONS, CALENDRIER & CULTURES)
  // =========================================================================
  doc.addPage();
  drawHeader(
    doc,
    `2/4 Predictions de cultures mixtes | Parcelle ${parcelId.slice(0, 28)} | ${objLabel}`,
    2,
    totalPages,
  );

  y = 32;
  y = drawSectionTitle(doc, "Top 3 des associations recommandees", 14, y);

  recommendations.top_associations.slice(0, 3).forEach((assoc, idx) => {
    const cardH = 44;
    doc.setFillColor(...C_BG_CARD);
    doc.setDrawColor(...C_BORDER);
    doc.roundedRect(14, y, 182, cardH, 2, 2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...C_DARK);
    doc.text(safe(`#${idx + 1}  ${assoc.name}`), 18, y + 6.5);

    doc.setFillColor(...C_GREEN);
    doc.roundedRect(172, y + 2.5, 20, 6.2, 1.5, 1.5, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8.5);
    doc.text(`${assoc.score}/100`, 182, y + 6.7, { align: "center" });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(...C_GREEN);
    const waterStr =
      assoc.irrigation_needed_mm != null
        ? assoc.irrigation_needed_mm === 0
          ? " | Eau FAO-56 : autonome"
          : ` | Irrigation FAO-56 : ${assoc.irrigation_needed_mm} mm`
        : "";
    doc.text(
      safe(`LER estime : ${assoc.estimated_ler.min.toFixed(2)} - ${assoc.estimated_ler.max.toFixed(2)}${waterStr} | Sources : ${assoc.sources.join(", ")}`),
      18,
      y + 12,
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(...C_TEXT);
    const spText = assoc.species.map((s) => `${s.common_name} (${s.individual_score}/100 : ${s.role})`).join("  +  ");
    const spLines = doc.splitTextToSize(safe(spText), 174);
    doc.text(spLines.slice(0, 2), 18, y + 17);

    doc.setTextColor(...C_MUTED);
    doc.setFontSize(7.5);
    const reasonLines = doc.splitTextToSize(safe(`Agencement : ${assoc.layout_suggestion}. ${assoc.reasons[0] ?? ""}`), 174);
    doc.text(reasonLines.slice(0, 2), 18, y + 25.5);

    const barY = y + 36;
    drawBar(doc, `Niches (${assoc.synergy_breakdown.niche_complementarity})`, assoc.synergy_breakdown.niche_complementarity, 18, barY, 39);
    drawBar(doc, `Azote (${assoc.synergy_breakdown.nitrogen_facilitation})`, assoc.synergy_breakdown.nitrogen_facilitation, 62, barY, 39);
    drawBar(doc, `Push-Pull (${assoc.synergy_breakdown.pest_protection})`, assoc.synergy_breakdown.pest_protection, 106, barY, 39);
    drawBar(doc, `Resilience (${assoc.synergy_breakdown.resilience})`, assoc.synergy_breakdown.resilience, 150, barY, 42);

    y += cardH + 4;
  });

  y += 2;
  y = drawSectionTitle(doc, "Calendrier cultural indicatif (Semis en vert / Recolte en dore)", 14, y);
  const nameColW = 74;
  const monthW = (182 - nameColW) / 12;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...C_MUTED);
  MONTHS_SHORT.forEach((m, i) => {
    doc.text(m, 14 + nameColW + i * monthW + monthW / 2, y, { align: "center" });
  });
  y += 3;

  recommendations.top_associations.slice(0, 3).forEach((assoc) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(...C_TEXT);
    doc.text(safe(assoc.name.slice(0, 40)), 14, y + 4);

    for (let m = 1; m <= 12; m++) {
      const cx = 14 + nameColW + (m - 1) * monthW + 0.6;
      const isSow = assoc.calendar.sowing_months.includes(m);
      const isHarv = assoc.calendar.harvest_months.includes(m);
      if (isSow) doc.setFillColor(...C_GREEN);
      else if (isHarv) doc.setFillColor(...C_GOLD);
      else doc.setFillColor(236, 239, 237);
      doc.roundedRect(cx, y + 0.5, monthW - 1.2, 4.5, 0.8, 0.8, "F");
    }
    y += 6.5;
  });

  y += 5;
  y = drawSectionTitle(doc, "Top 6 cultures individuelles adaptees", 14, y);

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

  recommendations.top_crops.slice(0, 6).forEach((c) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...C_TEXT);
    doc.text(safe(c.common_name), 14, y);

    doc.setFont("helvetica", "normal");
    doc.setTextColor(...C_MUTED);
    doc.text(safe(c.botanical_family), 66, y);

    doc.setFont("helvetica", "bold");
    doc.setTextColor(...C_GREEN);
    doc.text(`${c.score}/100`, 108, y, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setTextColor(...C_TEXT);
    doc.text(String(c.subscores.soil), 124, y, { align: "right" });
    doc.text(String(c.subscores.climate), 142, y, { align: "right" });
    doc.text(String(c.subscores.rotation), 158, y, { align: "right" });

    const wb = c.water_balance;
    const wbStr = wb ? (wb.irrigation_needed_mm === 0 ? "Autonome" : `${wb.irrigation_needed_mm} mm`) : "-";
    doc.text(wbStr, 196, y, { align: "right" });

    doc.setDrawColor(238, 241, 239);
    doc.line(14, y + 1.6, 196, y + 1.6);
    y += 5.5;
  });

  drawFooter(doc);

  // =========================================================================
  // PAGE 3 : ONGLETS ROTATION (4 ANS / BCAE 7) & ITINÉRAIRE TECHNIQUE (#1)
  // =========================================================================
  doc.addPage();
  drawHeader(
    doc,
    `3/4 Rotation pluriannuelle & Itineraire technique | Parcelle ${parcelId.slice(0, 28)}`,
    3,
    totalPages,
  );

  y = 32;
  const rotationPlan = buildMultiYearRotation(profile, recommendations, 4);

  y = drawSectionTitle(doc, "1. Planificateur de rotation pluriannuelle (4 ans)", 14, y);

  // Bandeau BCAE 7
  const bcaeBg = rotationPlan.bcae7GlobalCompliant ? C_GREEN_LIGHT : C_WARN_BG;
  const bcaeBorder = rotationPlan.bcae7GlobalCompliant ? C_GREEN : C_WARN_BORDER;
  const bcaeText = rotationPlan.bcae7GlobalCompliant ? C_GREEN : C_WARN_TEXT;

  const bcaeSummaryLines = doc.splitTextToSize(safe(rotationPlan.bcae7Summary), 174);
  const bcaeBoxH = Math.max(15, 9 + bcaeSummaryLines.length * 3.8);
  doc.setFillColor(...bcaeBg);
  doc.setDrawColor(...bcaeBorder);
  doc.roundedRect(14, y, 182, bcaeBoxH, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...bcaeText);
  doc.text(
    safe(rotationPlan.bcae7GlobalCompliant ? "Rotation conforme BCAE 7" : "Attention conformite BCAE 7"),
    18,
    y + 5.2,
  );
  doc.setFontSize(7.6);
  doc.text(
    safe(`Coupure maladies : ${rotationPlan.sanitaryBreakScore}/100  |  Coupure adventices : ${rotationPlan.weedBreakScore}/100`),
    192,
    y + 5.2,
    { align: "right" },
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.4);
  doc.setTextColor(...C_TEXT);
  doc.text(bcaeSummaryLines.slice(0, 2), 18, y + 10.2);
  y += bcaeBoxH + 4;

  // Étapes de rotation (An 1 -> An 4)
  rotationPlan.steps.forEach((step) => {
    const stepH = 20;
    doc.setFillColor(...C_BG_CARD);
    doc.setDrawColor(...C_BORDER);
    doc.roundedRect(14, y, 182, stepH, 2, 2, "FD");

    doc.setFillColor(...C_GREEN);
    doc.roundedRect(17, y + 3, 21, 6, 1.2, 1.2, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.text(safe(`An ${step.yearIndex} (${step.campaignLabel})`), 27.5, y + 7, { align: "center" });

    doc.setTextColor(...C_DARK);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.8);
    doc.text(safe(step.association.name), 42, y + 6.8);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(...C_GREEN);
    doc.text(
      safe(`${step.seasonType} | LER ${step.association.estimated_ler.min}-${step.association.estimated_ler.max} | ${step.association.score}/100`),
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
    const wrapped = doc.splitTextToSize(noteLine, 174);
    doc.text(wrapped.slice(0, 2), 18, y + 12.2);

    y += stepH + 2.5;
  });

  // Section 2 : Itinéraire technique du mélange #1
  const top1 = recommendations.top_associations[0];
  if (top1) {
    const itin = buildTechnicalItinerary(top1, profile);
    y += 4;
    y = drawSectionTitle(doc, `2. Itineraire technique detaille - #1 ${top1.name}`, 14, y);

    // Densités de semis
    doc.setFillColor(...C_BG_CARD);
    doc.setDrawColor(...C_BORDER);
    const doseBoxH = 12 + itin.seedingDensities.length * 6.2;
    doc.roundedRect(14, y, 182, doseBoxH, 2, 2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...C_DARK);
    doc.text("Densites de semis (% de la dose pure) & implantation", 18, y + 5.2);

    let dy = y + 10.2;
    itin.seedingDensities.forEach((d) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.6);
      doc.setTextColor(...C_GREEN);
      doc.text(safe(`${d.commonName} (${d.pureDosePct})`), 18, dy);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.3);
      doc.setTextColor(...C_TEXT);
      const meta = safe(`${d.role} | Prof. ${d.sowingDepthCm} - ${d.note}`);
      doc.text(doc.splitTextToSize(meta, 126)[0] ?? "", 68, dy);
      dy += 6;
    });

    y += doseBoxH + 3;

    // 2 colonnes : Récolte & Triage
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
    doc.text("Compatibilite de recolte", 18, y + 5.5);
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
    doc.text("Triage & separation", colR + 4, y + 5.5);
    doc.setFontSize(7.5);
    doc.setTextColor(...C_GREEN);
    doc.text(doc.splitTextToSize(safe(itin.sortingAndSeparation.method), halfW - 8)[0] ?? "", colR + 4, y + 10.2);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...C_MUTED);
    const sortTxt = safe(`Reglage : ${itin.sortingAndSeparation.sieveAdvice}. ${itin.sortingAndSeparation.detail}`);
    doc.text(doc.splitTextToSize(sortTxt, halfW - 8).slice(0, 4), colR + 4, y + 15);

    y += card2H + 3;

    // Désherbage sans chimie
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
      ["Mecanique", itin.nonChemicalWeeding.mechanicalPasses],
      ["Etouffement", itin.nonChemicalWeeding.biologicalSuppression],
    ];
    let wy = y + 10.2;
    weedItems.forEach(([lbl, txt]) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.3);
      doc.setTextColor(...C_GREEN);
      doc.text(safe(`${lbl} :`), 18, wy);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...C_TEXT);
      doc.text(doc.splitTextToSize(safe(txt), 152).slice(0, 1), 40, wy);
      wy += 6;
    });
  }

  drawFooter(doc);

  // =========================================================================
  // PAGE 4 : ONGLETS CLIMAT 2050 (DRIAS), COMPARATIF (AGRESTE) & AIDES
  // =========================================================================
  doc.addPage();
  drawHeader(
    doc,
    `4/4 Climat 2050, Comparatif economique & Aides publiques | Parcelle ${parcelId.slice(0, 22)}`,
    4,
    totalPages,
  );

  y = 32;

  // --- SECTION 1 : CLIMAT 2050 (DRIAS) ---
  const proj = compareClimateHorizons(profile, "2050");
  const cd = proj.climateDeltas;
  y = drawSectionTitle(doc, `1. Projections climatiques (${proj.scenarioLabel})`, 14, y);

  // 4 tuiles delta
  const tileW = 44;
  const tiles: [string, string, string][] = [
    [
      "Temp. moyenne",
      `${cd.todayMeanTempC.toFixed(1)} -> ${cd.futureMeanTempC.toFixed(1)} C`,
      `+${(cd.futureMeanTempC - cd.todayMeanTempC).toFixed(1)} C`,
    ],
    [
      "Pluies d'ete",
      `${Math.round(cd.todaySummerRainMm)} -> ${Math.round(cd.futureSummerRainMm)} mm`,
      `${Math.round(cd.futureSummerRainMm - cd.todaySummerRainMm)} mm`,
    ],
    [
      "Deficit estival",
      `${Math.round(cd.todaySummerDeficitMm)} -> ${Math.round(cd.futureSummerDeficitMm)} mm`,
      `+${Math.round(cd.futureSummerDeficitMm - cd.todaySummerDeficitMm)} mm`,
    ],
    [
      "Chaleur / Gel",
      `${cd.todayHeatDays}->${cd.futureHeatDays} j | ${cd.todayFrostDays}->${cd.futureFrostDays} j`,
      `Sec max ${cd.todayDryDaysMax}->${cd.futureDryDaysMax} j`,
    ],
  ];

  tiles.forEach(([label, val, badge], i) => {
    const tx = 14 + i * (tileW + 2);
    doc.setFillColor(...C_BG_CARD);
    doc.setDrawColor(...C_BORDER);
    doc.roundedRect(tx, y, tileW, 17, 1.8, 1.8, "FD");

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(...C_MUTED);
    doc.text(safe(label), tx + 2.5, y + 4.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(...C_DARK);
    doc.text(safe(val), tx + 2.5, y + 10);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(...C_WARN_TEXT);
    doc.text(safe(badge), tx + 2.5, y + 14.8);
  });
  y += 20;

  // Top 3 Aujourd'hui vs 2050
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, 182, 24, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...C_DARK);
  doc.text("Top 3 aujourd'hui -> evolution 2050", 18, y + 5);
  doc.text("Top 3 recommande en 2050", 109, y + 5);

  proj.todayTop3.slice(0, 3).forEach((item, idx) => {
    const ry = y + 10 + idx * 4.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...C_TEXT);
    const deltaStr = `${item.scoreDelta >= 0 ? "+" : ""}${item.scoreDelta} pts`;
    doc.text(safe(`#${idx + 1} ${item.name.slice(0, 30)} (${item.todayScore} -> ${item.futureScore}, ${deltaStr})`), 18, ry);
  });

  proj.futureTop3.slice(0, 3).forEach((item, idx) => {
    const ry = y + 10 + idx * 4.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...C_GREEN);
    const deltaStr = `${item.scoreDelta >= 0 ? "+" : ""}${item.scoreDelta} pts`;
    doc.text(safe(`#${idx + 1} ${item.name.slice(0, 30)} (${item.futureScore}/100, ${deltaStr})`), 109, ry);
  });
  y += 26.5;

  doc.setFont("helvetica", "italic");
  doc.setFontSize(7.2);
  doc.setTextColor(...C_MUTED);
  const adaptLines = doc.splitTextToSize(safe(proj.adaptationSummary), 182);
  doc.text(adaptLines.slice(0, 2), 14, y + 2);
  y += adaptLines.slice(0, 2).length * 3.8 + 4;

  // --- SECTION 2 : COMPARATIF ÉCONOMIQUE (AGRESTE) ---
  if (top1) {
    const econ = estimateAssociationEconomics(top1, profile, effectiveHa);
    y = drawSectionTitle(
      doc,
      `2. Comparatif economique (${econ.agresteZone} | #1 ${top1.name})`,
      14,
      y,
    );

    const econBoxH = 42;
    doc.setFillColor(...C_BG_CARD);
    doc.setDrawColor(...C_BORDER);
    doc.roundedRect(14, y, 182, econBoxH, 2, 2, "FD");

    // Colonne gauche : Rendements & Produit brut
    drawKvList(
      doc,
      [
        ["Rendement combine estime", `${fmt(econ.totalYieldQha, " q/ha")} (LER ${econ.lerMid.toFixed(2)})`],
        ["Produit brut estime", `${fmt(econ.grossRevenueEurHa, " EUR/ha")}`],
        ["Charges operationnelles", `${fmt(econ.costs.totalOperationalEurHa, " EUR/ha")}`],
        ["Marge brute / ha", `${fmt(econ.grossMarginEurHa, " EUR/ha")}`],
        [`Marge brute (${fmt(effectiveHa, " ha")})`, `${fmt(econ.grossMarginTotalEur, " EUR")}`],
      ],
      18,
      y + 6.5,
      83,
      6.4,
    );

    // Colonne droite : Détail charges & économies intrants
    drawKvList(
      doc,
      [
        ["Semences (melange)", `${fmt(econ.costs.seedsEurHa, " EUR/ha")}`],
        ["Engrais & azote", `${fmt(econ.costs.fertilizerEurHa, " EUR/ha")} (-${econ.nSavingRatePct}%)`],
        ["Produits phytosanitaires", `${fmt(econ.costs.phytoEurHa, " EUR/ha")} (-${econ.pSavingRatePct}%)`],
        ["Triage & separation", `${fmt(econ.costs.sortingEurHa, " EUR/ha")}`],
        ["Semis en deux passages", `${fmt(econ.costs.mechanizationEurHa, " EUR/ha")}`],
      ],
      109,
      y + 6.5,
      83,
      6.4,
    );

    y += econBoxH + 6;
  }

  // --- SECTION 3 : AIDES PUBLIQUES (EUROPE, FRANCE & RÉGION) ---
  const regTitleSuffix = detectedRegion ? ` - ${detectedRegion.regionName}` : "";
  y = drawSectionTitle(doc, `3. Aides publiques a la culture mixte${regTitleSuffix}`, 14, y);

  const regionalMatch = detectedRegion?.regionCode
    ? REGIONAL_SUBSIDIES.find((r) => r.regionCode === detectedRegion.regionCode)
    : undefined;

  const summarySubsidies = [
    EUROPEAN_SUBSIDIES[0], // Aide couplée légumineuses à graines & mélanges
    EUROPEAN_SUBSIDIES[1], // Aide couplée fourragères & méteils
    EUROPEAN_SUBSIDIES[2], // Écorégime
    EUROPEAN_SUBSIDIES[3], // MAEC
    NATIONAL_SUBSIDIES[0], // Plan Protéines FranceAgriMer matériel
    NATIONAL_SUBSIDIES[2], // Crédits d'impôt Bio / HVE
    ...(regionalMatch ? [regionalMatch] : []),
  ];

  const scopeBadge: Record<string, string> = {
    europe: "PAC / UE",
    france: "France",
    region: regionalMatch?.regionName ?? "Region",
  };

  summarySubsidies.forEach((sub) => {
    if (y > 270) return;
    const estStr =
      sub.perHaEur && effectiveHa > 0
        ? ` (~${Math.round(sub.perHaEur[0] * effectiveHa).toLocaleString("fr-FR")}-${Math.round(sub.perHaEur[1] * effectiveHa).toLocaleString("fr-FR")} EUR/an)`
        : "";

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(...C_GREEN);
    doc.text(safe(`[${scopeBadge[sub.scope]}]`), 14, y);

    doc.setTextColor(...C_DARK);
    doc.text(safe(sub.title.slice(0, 62)), 36, y);

    doc.setTextColor(...C_GREEN);
    doc.text(safe(`${sub.amountLabel.slice(0, 32)}${estStr}`), 196, y, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.9);
    doc.setTextColor(...C_MUTED);
    const condLine = doc.splitTextToSize(safe(sub.conditions), 182)[0] ?? "";
    doc.text(condLine, 14, y + 3.6);

    doc.setDrawColor(238, 241, 239);
    doc.line(14, y + 5.2, 196, y + 5.2);
    y += 8.6;
  });

  if (!regionalMatch && y <= 272) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(7.1);
    doc.setTextColor(...C_MUTED);
    doc.text(
      safe("Aides regionales (FEADER / PCAE) : consultez le portail de votre Conseil regional ou l'onglet Aides de l'application."),
      14,
      y + 1,
    );
  }

  drawFooter(doc);
  return doc;
}

/** Déclenche le téléchargement du rapport PDF dans le navigateur. */
export function downloadReportPdf(input: ReportPdfInput): void {
  const doc = buildReportPdf(input);
  const rawId = input.profile.parcel.id_parc ?? "parcelle";
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 48);
  doc.save(`rapport_terra_${safeId}.pdf`);
}
