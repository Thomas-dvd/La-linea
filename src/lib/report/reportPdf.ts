import type { jsPDF } from "jspdf";
import type { AssocScore } from "../engine/associations";
import { normalizeProfile, type CatchCropAdvice, type CropRecommendation, type ParcelProfile } from "../engine/programme2";
import type { ParcelGeometry } from "../types";

/**
 * Rapport agronomique PDF d'une parcelle (2 pages A4).
 * Mise en page reprise du module ReportPdf de Thomas (branche Recommendation), alimentée par le
 * Programme 2 de TERRA : profil sol/climat/relief, classement des cultures (EcoCrop, FAO-56/33,
 * rotation, débouchés), associations de plein champ et couverts d'interculture.
 */
export interface ReportPdfInput {
  name: string;
  profile: ParcelProfile;
  crops: CropRecommendation[];
  associations: AssocScore[];
  catchCrops: CatchCropAdvice[];
  irrigable: boolean;
  geometry?: ParcelGeometry | null;
}

const MONTHS_SHORT = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

type RGB = [number, number, number];
const C_DARK: RGB = [29, 29, 30];
const C_GREEN: RGB = [46, 107, 74];
const C_GREEN_LIGHT: RGB = [235, 243, 237];
const C_GOLD: RGB = [196, 146, 36];
const C_TEXT: RGB = [30, 36, 33];
const C_MUTED: RGB = [105, 114, 110];
const C_BORDER: RGB = [220, 226, 222];
const C_BG_CARD: RGB = [248, 248, 246];

export function fmt(val: number | string | null | undefined, suffix = ""): string {
  if (val == null || val === "") return "-";
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "-";
    return `${val.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}${suffix}`;
  }
  return `${val}${suffix}`;
}

/** Remplace les caractères absents de la police Helvetica intégrée à jsPDF. */
export function safe(text: string): string {
  return text
    .replace(/[  ]/g, " ")
    .replace(/[–—]/g, "-")
    .replace(/[’‘]/g, "'")
    .replace(/[«»“”]/g, '"')
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .replace(/→/g, "->")
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=")
    .replace(/·/g, "|");
}

function silhouette(doc: jsPDF, geometry: ParcelGeometry | null | undefined, x: number, y: number, w: number, h: number) {
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(x, y, w, h, 2, 2, "FD");
  const ring = geometry?.type === "Polygon" ? geometry.coordinates[0] : geometry?.type === "MultiPolygon" ? geometry.coordinates[0]?.[0] : null;
  if (!ring || ring.length < 3) return;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [px, py] of ring) {
    minX = Math.min(minX, px); maxX = Math.max(maxX, px);
    minY = Math.min(minY, py); maxY = Math.max(maxY, py);
  }
  // Correction de la latitude : un degré de longitude est plus court qu'un degré de latitude
  const kx = Math.cos((((minY + maxY) / 2) * Math.PI) / 180);
  const pad = 4;
  const spanX = Math.max(1e-7, (maxX - minX) * kx), spanY = Math.max(1e-7, maxY - minY);
  const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
  const ox = x + (w - spanX * scale) / 2, oy = y + (h - spanY * scale) / 2;
  const pts = ring.map(([px, py]) => [ox + (px - minX) * kx * scale, oy + (maxY - py) * scale]);
  const deltas = pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]);
  doc.setFillColor(...C_GREEN_LIGHT);
  doc.setDrawColor(...C_GREEN);
  doc.setLineWidth(0.5);
  doc.lines(deltas, pts[0][0], pts[0][1], [1, 1], "FD", true);
  doc.setLineWidth(0.2);
}

function header(doc: jsPDF, subtitle: string, page: number, pages: number) {
  doc.setFillColor(...C_DARK);
  doc.rect(0, 0, 210, 24, "F");
  doc.setFillColor(...C_GREEN);
  doc.rect(0, 23, 210, 1.2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("TERRA", 14, 11.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(205, 210, 206);
  doc.text(safe(subtitle), 14, 18);
  doc.setFontSize(8);
  doc.text(`Page ${page} / ${pages}`, 196, 14, { align: "right" });
}

function footer(doc: jsPDF) {
  doc.setDrawColor(...C_BORDER);
  doc.line(14, 283, 196, 283);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...C_MUTED);
  doc.text(safe("Sources : IGN (RPG, RGE ALTI), SoilGrids 2.0 (ISRIC), Open-Meteo ERA5, FAO EcoCrop, FAO-56, FAO-33, Agreste, Terres Inovia, Arvalis, ITAB."), 14, 287.5);
  doc.text(safe("Outil d'aide à la décision : à valider sur le terrain avec un conseiller et une analyse de terre."), 14, 291.5);
}

function section(doc: jsPDF, title: string, x: number, y: number): number {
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

function kv(doc: jsPDF, rows: [string, string][], x: number, y: number, width: number, lineH = 5.2): number {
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

const windDir = (deg: number | null | undefined) =>
  deg == null ? "" : ` ${["N", "NE", "E", "SE", "S", "SO", "O", "NO"][Math.round((((deg % 360) + 360) % 360) / 45) % 8]}`;

/** Construit le document (fonction pure, testée sans navigateur). */
export function buildReportPdf(JsPDF: typeof jsPDF, input: ReportPdfInput): jsPDF {
  const { crops, associations, catchCrops, irrigable, geometry, name } = input;
  const p = normalizeProfile(input.profile);
  const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const date = new Date().toLocaleDateString("fr-FR");
  const c = p.climate, s = p.soil;

  // --- Page 1 : la parcelle -------------------------------------------------
  header(doc, `Rapport agronomique de parcelle | ${date}`, 1, 2);
  let y = 32;
  doc.setFillColor(...C_BG_CARD);
  doc.setDrawColor(...C_BORDER);
  doc.roundedRect(14, y, 132, 34, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...C_TEXT);
  doc.text(safe(name), 19, y + 7.5);
  kv(doc, [
    ["Identifiant RPG", fmt(p.parcel.id_parc)],
    ["Coordonnées GPS", `${p.parcel.lat.toFixed(5)}, ${p.parcel.lon.toFixed(5)}`],
    ["Surface", fmt(p.parcel.surface_ha != null ? Math.round(p.parcel.surface_ha * 100) / 100 : null, " ha")],
    ["Irrigation", irrigable ? "Possible" : "Non"],
  ], 19, y + 13.5, 122, 5.1);
  silhouette(doc, geometry, 150, y, 46, 34);
  y += 42;

  const yCols = y;
  let yl = section(doc, "1. Sol (0-30 cm)", 14, yCols);
  yl = kv(doc, [
    ["pH eau", fmt(s.ph)],
    ["Texture", fmt(s.texture.texture_class)],
    ["Argile / limon / sable", `${fmt(s.texture.clay_pct, " %")} / ${fmt(s.texture.silt_pct, " %")} / ${fmt(s.texture.sand_pct, " %")}`],
    ["Drainage", fmt(s.drainage?.class)],
    ["Réserve utile (1 m)", fmt(s.drainage?.available_water_capacity_mm, " mm")],
    ["Cailloux", fmt(s.depth_and_stoniness?.coarse_fragments_pct, " %")],
    ["Matière organique", fmt(s.fertility?.organic_matter_pct, " %")],
    ["Azote total", fmt(s.fertility?.nitrogen_g_kg, " g/kg")],
    ["CEC", fmt(s.fertility?.cec_cmol_kg, " cmol/kg")],
  ], 14, yl, 87);

  let yr = section(doc, "2. Climat (10 ans)", 109, yCols);
  yr = kv(doc, [
    ["Température moyenne", fmt(c.temperatures.annual_mean_c, " °C")],
    ["Extrêmes min / max", `${fmt(c.temperatures.min_extreme_c, " °C")} / ${fmt(c.temperatures.max_extreme_c, " °C")}`],
    ["Jours > 32 °C (mai-juil.)", fmt(c.temperatures.heat_days_per_year, " j/an")],
    ["Jours de gel", fmt(c.frost.frost_days_per_year, " j/an")],
    ["Dernière gelée (médiane)", fmt(c.frost.last_spring_frost_mm_dd?.split("-").reverse().join("/"))],
    ["Pluie annuelle", fmt(c.precipitation.annual_mm, " mm")],
    ["ETP / déficit d'été", `${fmt(c.evapotranspiration.annual_etp_mm, " mm")} / ${fmt(c.evapotranspiration.summer_deficit_mm, " mm")}`],
    ["Plus longue période sèche", fmt(c.evapotranspiration.max_consecutive_dry_days, " j")],
    ["Vent moyen / rafale max", `${fmt(c.wind?.mean_speed_kmh)}${windDir(c.wind?.dominant_direction_deg)} / ${fmt(c.wind?.max_gust_kmh, " km/h")}`],
  ], 109, yr, 87);

  y = Math.max(yl, yr) + 8;
  let yRel = section(doc, "3. Relief", 14, y);
  yRel = kv(doc, [
    ["Altitude", fmt(p.relief_and_environment?.altitude_m, " m")],
    ["Pente", fmt(p.relief_and_environment?.slope_pct, " %")],
  ], 14, yRel, 87);
  const yHist = section(doc, "4. Historique cultural", 109, y);
  const hist = p.history.rotation_history;
  kv(doc, hist.length ? hist.slice(0, 4).map((h) => [String(h.year), `${h.label || h.code_cultu} (${h.code_cultu})`]) : [["Rotation", "Aucun historique déclaré"]], 109, yHist, 87);

  // Pluie et ETP mensuelles
  y = Math.max(yRel, yHist + 5.2 * Math.max(1, Math.min(4, hist.length))) + 8;
  const rain = c.precipitation.monthly_mm, et0 = c.evapotranspiration.monthly_et0_mm;
  if (rain.length === 12) {
    y = section(doc, "5. Pluie (barres) et ETP (trait) par mois, mm", 14, y);
    const h = 36, w = 182, bw = w / 12, max = Math.max(...rain, ...(et0 ?? [0]), 1);
    rain.forEach((r, i) => {
      doc.setFillColor(127, 179, 209);
      const bh = (r / max) * h;
      doc.rect(14 + i * bw + 2, y + h - bh, bw - 4, bh, "F");
      doc.setFontSize(7);
      doc.setTextColor(...C_MUTED);
      doc.text(MONTHS_SHORT[i], 14 + i * bw + bw / 2, y + h + 4, { align: "center" });
    });
    if (et0?.length === 12) {
      doc.setDrawColor(208, 101, 42);
      doc.setLineWidth(0.6);
      for (let i = 1; i < 12; i++) doc.line(14 + (i - 0.5) * bw, y + h - (et0[i - 1] / max) * h, 14 + (i + 0.5) * bw, y + h - (et0[i] / max) * h);
      doc.setLineWidth(0.2);
    }
  }
  footer(doc);

  // --- Page 2 : recommandations ------------------------------------------
  doc.addPage();
  header(doc, `Recommandations | ${name} | ${irrigable ? "avec irrigation" : "sans irrigation"}`, 2, 2);
  y = 32;
  y = section(doc, "Cultures les mieux adaptées", 14, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...C_MUTED);
  doc.text("Culture", 14, y);
  doc.text("Note", 82, y, { align: "right" });
  doc.text("Facteur limitant", 88, y);
  doc.text("Irrigation", 160, y, { align: "right" });
  doc.text("Marge réf.", 196, y, { align: "right" });
  doc.setDrawColor(...C_BORDER);
  doc.line(14, y + 1.5, 196, y + 1.5);
  y += 5.5;
  for (const r of crops.slice(0, 6)) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...C_TEXT);
    doc.text(safe(r.label.slice(0, 42)), 14, y);
    doc.setTextColor(...C_GREEN);
    doc.text(`${r.score}/100`, 82, y, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...C_MUTED);
    doc.text(safe(r.ecocrop?.limiting ?? (r.score >= 70 ? "aucun" : "rotation ou débouché")), 88, y);
    doc.setTextColor(...C_TEXT);
    doc.text(r.water ? (r.water.irrigationMm <= 25 ? "non" : `${Math.round(r.water.irrigationMm)} mm`) : "-", 160, y, { align: "right" });
    doc.text(`${r.referenceMarginPerHa.toLocaleString("fr-FR")} EUR/ha`.replace(/ | /g, " "), 196, y, { align: "right" });
    doc.setDrawColor(238, 241, 239);
    doc.line(14, y + 1.6, 196, y + 1.6);
    y += 5.5;
  }
  const first = crops[0];
  if (first?.actions.length) {
    doc.setFontSize(7.6);
    doc.setTextColor(...C_TEXT);
    const lines = doc.splitTextToSize(safe(`Pour ${first.label.toLowerCase()} : ${first.actions.slice(0, 3).join(" ; ")}.`), 182);
    doc.text(lines.slice(0, 4), 14, y + 2);
    y += 4 * Math.min(4, lines.length) + 4;
  }

  y += 3;
  y = section(doc, "Associations de cultures à essayer", 14, y);
  for (const a of associations.slice(0, 3)) {
    const cardH = 26;
    doc.setFillColor(...C_BG_CARD);
    doc.setDrawColor(...C_BORDER);
    doc.roundedRect(14, y, 182, cardH, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...C_DARK);
    doc.text(safe(a.assoc.label), 18, y + 6);
    doc.setFillColor(...C_GREEN);
    doc.roundedRect(172, y + 2.3, 20, 6, 1.5, 1.5, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8.5);
    doc.text(`${a.score}/100`, 182, y + 6.3, { align: "center" });
    doc.setFontSize(7.6);
    doc.setTextColor(...C_GREEN);
    doc.text(safe(`Gain de surface (LER) ${a.assoc.ler[0].toLocaleString("fr-FR", { minimumFractionDigits: 2 })} à ${a.assoc.ler[1].toLocaleString("fr-FR", { minimumFractionDigits: 2 })} | preuve ${a.assoc.evidence} | ${a.assoc.layout}`), 18, y + 11);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...C_TEXT);
    doc.text(doc.splitTextToSize(safe(a.assoc.benefits), 174).slice(0, 2), 18, y + 15.5);
    doc.setTextColor(...C_MUTED);
    doc.text(doc.splitTextToSize(safe(`Attention : ${a.assoc.watchouts}`), 174).slice(0, 1), 18, y + 23.5);
    y += cardH + 3;
  }

  // Calendrier des associations
  y += 6;
  y = section(doc, "Calendrier (semis en vert, récolte en doré)", 14, y);
  const nameW = 74, mw = (182 - nameW) / 12;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...C_MUTED);
  MONTHS_SHORT.forEach((m, i) => doc.text(m, 14 + nameW + i * mw + mw / 2, y, { align: "center" }));
  y += 2;
  for (const a of associations.slice(0, 3)) {
    for (const m of a.assoc.members) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.4);
      doc.setTextColor(...C_TEXT);
      doc.text(safe(m.name.slice(0, 44)), 14, y + 4);
      for (let k = 1; k <= 12; k++) {
        const sow = m.sowMonths.includes(k), harvest = m.harvestMonths.includes(k);
        doc.setFillColor(...(sow ? C_GREEN : harvest ? C_GOLD : ([236, 239, 237] as RGB)));
        doc.roundedRect(14 + nameW + (k - 1) * mw + 0.6, y + 0.8, mw - 1.2, 4, 0.8, 0.8, "F");
      }
      y += 5.6;
    }
  }

  if (catchCrops.length && y < 262) {
    y += 4;
    y = section(doc, "Couverts d'interculture", 14, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(...C_TEXT);
    for (const cc of catchCrops.slice(0, 3)) {
      if (y > 278) break;
      doc.text(doc.splitTextToSize(safe(`${cc.label} (${cc.score}/100)${cc.why ? ` : ${cc.why}` : ""}`), 182).slice(0, 1), 14, y);
      y += 4.6;
    }
  }
  footer(doc);
  return doc;
}

/** Charge jsPDF à la demande (il n'alourdit pas le chargement de l'application) et télécharge le rapport. */
export async function downloadReportPdf(input: ReportPdfInput): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = buildReportPdf(jsPDF, input);
  const slug = input.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").toLowerCase() || "parcelle";
  doc.save(`rapport_terra_${slug}.pdf`);
}
