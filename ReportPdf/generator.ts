import { jsPDF } from "jspdf";
import type { ParcelProfile, RecommendationResult } from "../Recommendation";
import type { ParcelGeometry } from "../src/lib/types";

export interface ReportPdfInput {
  profile: ParcelProfile;
  recommendations: RecommendationResult;
  geometry?: ParcelGeometry | null;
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
const C_TEXT: [number, number, number] = [30, 36, 33];
const C_MUTED: [number, number, number] = [105, 114, 110];
const C_BORDER: [number, number, number] = [220, 226, 222];
const C_BG_CARD: [number, number, number] = [248, 250, 249];

function fmt(val: number | string | null | undefined, suffix = ""): string {
  if (val == null || val === "") return "—";
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "—";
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
    .replaceAll("·", "|");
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

  const ring: number[][] | null =
    geometry?.type === "Polygon"
      ? geometry.coordinates[0]
      : geometry?.type === "MultiPolygon"
        ? geometry.coordinates[0]?.[0]
        : null;

  if (!ring || ring.length < 3) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...C_MUTED);
    doc.text("Contour non fourni", boxX + boxW / 2, boxY + boxH / 2 + 1, { align: "center" });
    return;
  }

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const pad = 4;
  const spanX = Math.max(1e-7, maxX - minX);
  const spanY = Math.max(1e-7, maxY - minY);
  const scale = Math.min((boxW - pad * 2) / spanX, (boxH - pad * 2) / spanY);
  const offsetX = boxX + (boxW - spanX * scale) / 2;
  const offsetY = boxY + (boxH - spanY * scale) / 2;

  const pts = ring.map(([x, y]) => [offsetX + (x - minX) * scale, offsetY + (maxY - y) * scale]);
  const deltas: number[][] = [];
  for (let i = 1; i < pts.length; i++) {
    deltas.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
  }

  doc.setFillColor(...C_GREEN_LIGHT);
  doc.setDrawColor(...C_GREEN);
  doc.setLineWidth(0.5);
  doc.lines(deltas, pts[0][0], pts[0][1], [1, 1], "FD", true);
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
  doc.setFontSize(7);
  doc.setTextColor(...C_MUTED);
  doc.text(
    safe(
      "Sources : IGN RPG & RGE ALTI, SoilGrids 2.0 (ISRIC), Open-Meteo ERA5, FAO EcoCrop, FAO-56/33, ReMIX H2020, ITAB, Terres Inovia.",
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
  doc.setFontSize(10);
  doc.setTextColor(...C_GREEN);
  doc.text(safe(title.toUpperCase()), x, y);
  doc.setDrawColor(...C_GREEN);
  doc.setLineWidth(0.35);
  doc.line(x, y + 1.5, x + 22, y + 1.5);
  doc.setLineWidth(0.2);
  return y + 6;
}

function drawKvList(
  doc: jsPDF,
  rows: [string, string][],
  x: number,
  y: number,
  width: number,
  lineH = 5.2,
): number {
  let cy = y;
  for (const [k, v] of rows) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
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
 * Génère le rapport agronomique PDF complet (2 pages A4) à partir du profil sol/climat/relief
 * (Programme 1) et des recommandations de cultures mixtes (Programme 2).
 */
export function buildReportPdf({ profile, recommendations, geometry }: ReportPdfInput): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const dateStr = new Date().toLocaleDateString("fr-FR");
  const objLabel = OBJECTIVE_LABELS[recommendations.objective] ?? recommendations.objective;

  // =========================================================================
  // PAGE 1 : SYNTHÈSE PARCELLE & DIAGNOSTIC PÉDOCLIMATIQUE
  // =========================================================================
  drawHeader(
    doc,
    `Rapport agronomique de parcelle | ${dateStr} | Objectif : ${objLabel}`,
    1,
    2,
  );

  let y = 32;

  // Bloc Identité Parcelle + Silhouette vectorielle
  const leftW = 132;
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, leftW, 34, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...C_TEXT);
  doc.text(safe(`Parcelle ${profile.parcel.id_parc ?? "Non identifiee"}`), 19, y + 7.5);

  drawKvList(
    doc,
    [
      ["Coordonnees GPS", `${profile.parcel.lat.toFixed(5)}, ${profile.parcel.lon.toFixed(5)}`],
      [
        "Surface",
        `${fmt(profile.parcel.surface_ha, " ha")} (${fmt(profile.parcel.surface_m2, " m2")})`,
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

  // Bandeau Contraintes détectées
  if (recommendations.site_constraints.length > 0) {
    doc.setFillColor(254, 247, 232);
    doc.setDrawColor(235, 198, 120);
    const constraintText = safe("Points d'attention : " + recommendations.site_constraints.join("  |  "));
    const lines = doc.splitTextToSize(constraintText, 174);
    const boxH = Math.max(10, lines.length * 4.5 + 5);
    doc.roundedRect(14, y, 182, boxH, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(140, 92, 14);
    doc.text(lines, 18, y + 5.5);
    y += boxH + 6;
  }

  // Grille 2 colonnes : Sol (gauche) & Climat (droite)
  const colW = 87;
  const col2X = 109;
  const yColsStart = y;

  // Colonne 1 : Sol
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

  // Colonne 2 : Climat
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

  y = Math.max(yLeft, yRight) + 8;

  // Section 3 (Relief) & Section 4 (Historique RPG) côte à côte
  const yBotStart = y;
  let yRel = drawSectionTitle(doc, "3. Relief & Topographie", 14, yBotStart);
  yRel = drawKvList(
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
  // PAGE 2 : TOP 3 ASSOCIATIONS, CALENDRIER & TOP CULTURES
  // =========================================================================
  doc.addPage();
  drawHeader(
    doc,
    `Recommandations de cultures mixtes | Parcelle ${profile.parcel.id_parc ?? "—"} | ${objLabel}`,
    2,
    2,
  );

  y = 32;
  y = drawSectionTitle(doc, "Top 3 des associations recommandees", 14, y);

  recommendations.top_associations.forEach((assoc, idx) => {
    const cardH = 44;
    doc.setFillColor(...C_BG_CARD);
    doc.setDrawColor(...C_BORDER);
    doc.roundedRect(14, y, 182, cardH, 2, 2, "FD");

    // En-tête carte
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...C_DARK);
    doc.text(safe(`#${idx + 1}  ${assoc.name}`), 18, y + 6.5);

    // Badge score
    doc.setFillColor(...C_GREEN);
    doc.roundedRect(172, y + 2.5, 20, 6.2, 1.5, 1.5, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8.5);
    doc.text(`${assoc.score}/100`, 182, y + 6.7, { align: "center" });

    // Ligne LER + Eau FAO-56 + Sources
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

    // Espèces & rôles
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(...C_TEXT);
    const spText = assoc.species.map((s) => `${s.common_name} (${s.individual_score}/100 : ${s.role})`).join("  +  ");
    const spLines = doc.splitTextToSize(safe(spText), 174);
    doc.text(spLines.slice(0, 2), 18, y + 17);

    // Agencement & Raison principale
    doc.setTextColor(...C_MUTED);
    doc.setFontSize(7.5);
    const reasonLines = doc.splitTextToSize(safe(`Agencement : ${assoc.layout_suggestion}. ${assoc.reasons[0] ?? ""}`), 174);
    doc.text(reasonLines.slice(0, 2), 18, y + 25.5);

    // 4 barres de synergies
    const barY = y + 36;
    drawBar(doc, `Niches (${assoc.synergy_breakdown.niche_complementarity})`, assoc.synergy_breakdown.niche_complementarity, 18, barY, 39);
    drawBar(doc, `Azote (${assoc.synergy_breakdown.nitrogen_facilitation})`, assoc.synergy_breakdown.nitrogen_facilitation, 62, barY, 39);
    drawBar(doc, `Push-Pull (${assoc.synergy_breakdown.pest_protection})`, assoc.synergy_breakdown.pest_protection, 106, barY, 39);
    drawBar(doc, `Resilience (${assoc.synergy_breakdown.resilience})`, assoc.synergy_breakdown.resilience, 150, barY, 42);

    y += cardH + 4;
  });

  // Calendrier 12 mois (Semis / Récolte)
  y += 2;
  y = drawSectionTitle(doc, "Calendrier cultural indicatif (Semis en vert / Recolte en dore)", 14, y);
  const nameColW = 74;
  const monthW = (182 - nameColW) / 12;

  // En-tête mois
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...C_MUTED);
  MONTHS_SHORT.forEach((m, i) => {
    doc.text(m, 14 + nameColW + i * monthW + monthW / 2, y, { align: "center" });
  });
  y += 3;

  recommendations.top_associations.forEach((assoc) => {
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

  // Tableau Top 6 cultures individuelles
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
    const wbStr = wb ? (wb.irrigation_needed_mm === 0 ? "Autonome" : `${wb.irrigation_needed_mm} mm`) : "—";
    doc.text(wbStr, 196, y, { align: "right" });

    doc.setDrawColor(238, 241, 239);
    doc.line(14, y + 1.6, 196, y + 1.6);
    y += 5.5;
  });

  drawFooter(doc);
  return doc;
}

/** Déclenche le téléchargement du rapport PDF dans le navigateur. */
export function downloadReportPdf(input: ReportPdfInput): void {
  const doc = buildReportPdf(input);
  const id = input.profile.parcel.id_parc ?? "parcelle";
  doc.save(`rapport_terra_${id}.pdf`);
}
