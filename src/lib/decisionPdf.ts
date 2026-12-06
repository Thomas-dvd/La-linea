/**
 * Page « Synthèse de la décision » du rapport PDF (jsPDF) : verdict, chiffres clés, pour et vigilance,
 * questions à se poser. Le texte est ramené aux caractères de la police standard du PDF.
 */
import type { jsPDF } from "jspdf";
import type { FeatureCollection } from "geojson";
import type { AssociationRecommendation, ParcelProfile } from "../../Recommendation";
import { ANNEES, aidesCulturesMixtes, decision, economie, exploitation, HYPOTHESES_DEFAUT, resilience, type Verdict } from "./decision";
import { ficheAssociation, monthsLabel } from "./implantation";
import { nombreFr, signeFr } from "./format";

/**
 * Page « Votre décision » placée en tête du rapport PDF : la synthèse de l'onglet Synthèse
 * (verdict, chiffres clés, année sèche, fiche de semis, questions avant de semer, exploitation).
 * Ajoutée après le rapport détaillé, sans modifier son générateur.
 */
export interface DecisionPageInput {
  assoc: AssociationRecommendation;
  profile: ParcelProfile | null;
  parcelHa: number;
  /** Plan affiché sur la carte, pour les surfaces réelles des bandes */
  plan?: FeatureCollection | null;
  /** Terres arables de l'exploitation (parcelles enregistrées), au moins la parcelle */
  terresArablesHa: number;
  /** « Commune (dép.) - Région » ou coordonnées */
  lieu?: string | null;
}

type RGB = [number, number, number];
const C_DARK: RGB = [17, 22, 19];
const C_GREEN: RGB = [46, 139, 97];
const C_GREEN_LIGHT: RGB = [235, 246, 240];
const C_TEXT: RGB = [30, 36, 33];
const C_MUTED: RGB = [105, 114, 110];
const C_BORDER: RGB = [220, 226, 222];
const C_CARD: RGB = [248, 250, 249];
const C_GREY_BAR: RGB = [176, 184, 180];
const VERDICT: Record<Verdict, { bg: RGB; border: RGB; ink: RGB; label: string }> = {
  recommande: { bg: [235, 246, 240], border: [46, 139, 97], ink: [31, 104, 72], label: "RECOMMANDE" },
  tester: { bg: [254, 247, 232], border: [235, 198, 120], ink: [140, 92, 14], label: "A TESTER" },
  deconseille: { bg: [252, 236, 236], border: [214, 120, 120], ink: [160, 50, 50], label: "DECONSEILLE" },
};

const X0 = 14;
const W = 182;

/** Caractères hors de la police Helvetica intégrée de jsPDF. */
export function pdfSafe(text: string): string {
  return text
    .replace(/[  ]/g, " ")
    .replace(/[–—−]/g, "-")
    .replace(/[’‘]/g, "'")
    .replace(/[«»]/g, '"')
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .replace(/→/g, "->")
    .replace(/≈/g, "~")
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=")
    .replace(/€/g, "EUR")
    .replace(/₂/g, "2")
    .replace(/·/g, "|")
    .replace(/…/g, "...")
    .replace(/[“”„]/g, '"')
    .replace(/[•◦]/g, "-")
    .replace(/[\u2010\u2011]/g, "-")
    .replace(/×/g, "x")
    .replace(/Ł/g, "L")
    .replace(/ł/g, "l")
    .replace(/[^\x00-\xff]/g, (c) =>
      // Reste hors Latin-1 (nom de commune ou de lieu-dit étranger, symbole) : lettre sans accent, sinon rien,
      // pour que jsPDF n'écrive pas une suite de caractères illisibles
      c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x00-\xff]/g, ""),
    );
}

/** Texte tenu sur une seule ligne de largeur `w` (mm), coupé avec « ... » s'il est trop long */
export function uneLigne(doc: jsPDF, texte: string, w: number): string {
  const t = pdfSafe(texte);
  if (doc.getTextWidth(t) <= w) return t;
  let n = t.length;
  while (n > 1 && doc.getTextWidth(`${t.slice(0, n).trimEnd()}...`) > w) n--;
  return `${t.slice(0, n).trimEnd()}...`;
}

// Sans « -0 », « NaN » ni « ∞ » (voir lib/format)
const nb = (n: number, digits = 0) => pdfSafe(nombreFr(n, digits, "n.d.", digits));
const euros = (n: number) => `${nb(Math.round(n))} EUR`;
const signe = (n: number) => (signeFr(n) === "−" ? "-" : "+");

function header(doc: jsPDF, sousTitre: string) {
  doc.setFillColor(...C_DARK);
  doc.rect(0, 0, 210, 24, "F");
  doc.setFillColor(...C_GREEN);
  doc.rect(0, 23, 210, 1.2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("TERRA / LA LINEA", X0, 11.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(195, 212, 203);
  // Commune au nom long : la ligne ne doit pas passer sous « Votre decision » ni sortir de la page
  doc.text(uneLigne(doc, sousTitre, W - 30), X0, 18);
  doc.setFontSize(8);
  doc.text("Votre decision", 196, 14, { align: "right" });
}

function footer(doc: jsPDF) {
  doc.setDrawColor(...C_BORDER);
  doc.line(X0, 283, X0 + W, 283);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(...C_MUTED);
  doc.text(
    pdfSafe(
      `Gain compare a la culture principale seule sur ce champ, chiffree avec les memes donnees (a defaut, et pour un couvert, a un repere de ${HYPOTHESES_DEFAUT.profitHa} EUR/ha). Rendements Agreste, bilan hydrique FAO-56/33, aides PAC 2023-2027 : le montant officiel est celui de telepac.`,
    ),
    X0,
    287.5,
  );
  doc.text(pdfSafe("Rapport detaille (sol, climat, rotation, itineraire, climat 2050, aides) dans les pages suivantes."), X0, 291.5);
}

function titre(doc: jsPDF, texte: string, y: number): number {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...C_GREEN);
  doc.text(pdfSafe(texte.toUpperCase()), X0, y);
  doc.setDrawColor(...C_GREEN);
  doc.setLineWidth(0.35);
  doc.line(X0, y + 1.5, X0 + 22, y + 1.5);
  doc.setLineWidth(0.2);
  return y + 6;
}

/** Texte sur plusieurs lignes ; renvoie le y suivant. */
function para(doc: jsPDF, texte: string, x: number, y: number, w: number, size = 8, color: RGB = C_TEXT, lh = 3.8): number {
  doc.setFontSize(size);
  doc.setTextColor(...color);
  const lines = doc.splitTextToSize(pdfSafe(texte), w) as string[];
  doc.text(lines, x, y);
  return y + lines.length * lh;
}

/** Insère la page « Votre décision » en première position du document. */
export function addDecisionPage(doc: jsPDF, input: DecisionPageInput): void {
  const { assoc, profile, parcelHa, plan, terresArablesHa, lieu } = input;
  const eco = economie(assoc, undefined, profile);
  const aides = aidesCulturesMixtes(assoc, parcelHa, terresArablesHa);
  const res = profile ? resilience(profile, assoc) : null;
  const dec = decision(assoc, eco, res, parcelHa);
  const fiche = ficheAssociation(assoc, parcelHa, plan);
  const dateStr = new Date().toLocaleDateString("fr-FR");

  doc.insertPage(1);
  doc.setPage(1);
  let pageEnCours = 1;
  const suffixeLieu = lieu ? " | " + lieu : "";
  header(doc, `Synthese de la decision | ${dateStr} | ${nb(parcelHa, 2)} ha${suffixeLieu}`);
  footer(doc);

  /** Passe sur une page de suite si le bloc ne tient pas. */
  const place = (y: number, h: number): number => {
    if (y + h <= 279) return y;
    pageEnCours += 1;
    doc.insertPage(pageEnCours);
    doc.setPage(pageEnCours);
    header(doc, `Synthese de la decision (suite) | ${dateStr}`);
    footer(doc);
    return 32;
  };

  // --- Verdict ---------------------------------------------------------------
  let y = 31;
  const v = VERDICT[dec.verdict];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const phrase = doc.splitTextToSize(pdfSafe(dec.phrase), W - 12) as string[];
  const hV = 17 + phrase.length * 4.2;
  doc.setFillColor(...v.bg);
  doc.setDrawColor(...v.border);
  doc.roundedRect(X0, y, W, hV, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...v.ink);
  doc.text(uneLigne(doc, `${v.label}  |  ${assoc.name}`, W - 12), X0 + 6, y + 6);
  doc.setFontSize(13);
  doc.setTextColor(...C_TEXT);
  doc.text(uneLigne(doc, dec.titre, W - 12), X0 + 6, y + 12.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...C_TEXT);
  doc.text(phrase, X0 + 6, y + 18);
  y += hV + 5;

  // --- Chiffres clés -----------------------------------------------------------
  const gainAn = eco.gainHa * parcelHa;
  const kpis: { label: string; valeur: string; detail: string }[] = [
    {
      label: "Marge en plus",
      valeur: eco.nonChiffre ? "Non chiffree" : `${signe(gainAn)}${euros(Math.abs(gainAn))}/an`,
      detail: eco.nonChiffre
        ? "Pas de reference economique fiable pour ces legumes"
        : `${signe(eco.gainHa)}${nb(Math.abs(Math.round(eco.gainHa)))} EUR/ha | marge ${nb(Math.round(eco.margeMixteHa))} contre ${nb(eco.margeActuelleHa)}`,
    },
    {
      label: "Aide couplee possible",
      valeur: aides.eur > 0 ? `${euros(aides.eur)}/an` : "Aucune",
      detail: [
        aides.eur > 0 ? "Sous conditions" : null,
        aides.code ? "code telepac " + aides.code : null,
        `${aides.points} point${aides.points > 1 ? "s" : ""} d'ecoregime`,
      ]
        .filter(Boolean)
        .join(" | "),
    },
    {
      label: "Azote mineral evite",
      valeur: `${nb(Math.round(eco.azoteEviteKgHa * parcelHa))} kg`,
      detail: `~ ${nb((eco.co2eEviteKgHa * parcelHa) / 1000, 1)} t CO2e evitees par an`,
    },
    {
      label: "Semences a commander",
      valeur: fiche.totalKg > 0 ? `${nb(Math.round(fiche.totalKg))} kg` : "-",
      detail: `Semis : ${monthsLabel(fiche.fenetreSemis)}`,
    },
  ];
  const kW = (W - 3 * 3) / 4;
  kpis.forEach((k, i) => {
    const x = X0 + i * (kW + 3);
    doc.setFillColor(...C_CARD);
    doc.setDrawColor(...C_BORDER);
    doc.roundedRect(x, y, kW, 24, 2, 2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...C_MUTED);
    doc.text(pdfSafe(k.label), x + 3.5, y + 5.5);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(...(i === 0 && gainAn < 0 ? ([160, 50, 50] as RGB) : C_GREEN));
    doc.text(pdfSafe(k.valeur), x + 3.5, y + 12.5);
    doc.setFont("helvetica", "normal");
    para(doc, k.detail, x + 3.5, y + 17, kW - 7, 6.6, C_MUTED, 3);
  });
  y += 30;

  // --- Année sèche ---------------------------------------------------------------
  if (res) {
    y = place(y, 32);
    y = titre(doc, "Et si l'annee est seche ?", y);
    doc.setFont("helvetica", "normal");
    y = para(doc, `Rendement relatif, 100 = ${res.reference.nom.toLowerCase()} seul en annee normale.`, X0, y, W, 7.4, C_MUTED) + 1;
    const max = Math.max(100, ...res.annees.flatMap((a) => [a.mono, a.mixte]));
    const labelW = 32;
    const barW = (W - labelW - 6) / 2 - 22;
    // légende
    doc.setFontSize(7.2);
    doc.setFillColor(...C_GREY_BAR);
    doc.rect(X0 + labelW, y - 2.4, 3, 3, "F");
    doc.setTextColor(...C_MUTED);
    doc.text(pdfSafe(`${res.reference.nom} seul`), X0 + labelW + 4.5, y);
    doc.setFillColor(...C_GREEN);
    doc.rect(X0 + labelW + 3 + barW + 22, y - 2.4, 3, 3, "F");
    doc.text("Culture mixte", X0 + labelW + 3 + barW + 26.5, y);
    y += 4;
    for (const a of res.annees) {
      const lab = ANNEES.find((x) => x.id === a.annee)?.label ?? a.annee;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...C_TEXT);
      doc.text(pdfSafe(lab), X0, y + 3);
      doc.setFont("helvetica", "normal");
      const cols: [number, RGB, number][] = [
        [a.mono, C_GREY_BAR, X0 + labelW],
        [a.mixte, C_GREEN, X0 + labelW + 3 + barW + 22],
      ];
      for (const [val, color, x] of cols) {
        doc.setFillColor(238, 241, 239);
        doc.rect(x, y, barW, 4, "F");
        doc.setFillColor(...color);
        doc.rect(x, y, Math.max(1, (barW * val) / max), 4, "F");
        doc.setFontSize(7.6);
        doc.setTextColor(...C_TEXT);
        doc.text(String(val), x + barW + 2, y + 3.2);
      }
      y += 6;
    }
    y += 5;
  }

  // --- Pour / vigilance -------------------------------------------------------------
  const colW = (W - 6) / 2;
  const liste = (items: string[], x: number, y0: number) => {
    let cy = y0;
    doc.setFont("helvetica", "normal");
    for (const it of items) cy = para(doc, `- ${it}`, x, cy, colW, 7.8, C_TEXT, 3.6) + 1.2;
    return cy;
  };
  const hauteur = (items: string[]) =>
    items.reduce((h, it) => h + (doc.splitTextToSize(pdfSafe(`- ${it}`), colW) as string[]).length * 3.6 + 1.2, 0);
  if (dec.pour.length || dec.vigilance.length) {
    doc.setFontSize(7.8);
    y = place(y, 8 + Math.max(hauteur(dec.pour), hauteur(dec.vigilance)));
    const yT = y;
    titre(doc, "Pourquoi cette association", yT);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...C_GREEN);
    doc.text("POINTS DE VIGILANCE", X0 + colW + 6, yT);
    doc.setDrawColor(...C_GREEN);
    doc.line(X0 + colW + 6, yT + 1.5, X0 + colW + 28, yT + 1.5);
    const y1 = liste(dec.pour, X0, yT + 6);
    const y2 = liste(dec.vigilance, X0 + colW + 6, yT + 6);
    y = Math.max(y1, y2) + 3;
  }

  // --- Fiche de semis ---------------------------------------------------------------
  if (fiche.rows.length) {
    y = place(y, 14 + fiche.rows.length * 5.5);
    y = titre(doc, `Fiche de semis${fiche.couvert ? " (couvert, non recolte)" : ""}`, y);
    // Colonnes : x de départ, largeur, alignement
    const cols = [
      { t: "Espece", x: X0, w: 34, a: "left" as const },
      { t: "Surface", x: X0 + 36, w: 18, a: "left" as const },
      { t: "Dose", x: X0 + 56, w: 50, a: "left" as const },
      { t: "A commander", x: X0 + 108, w: 22, a: "left" as const },
      { t: "Profondeur", x: X0 + 132, w: 18, a: "left" as const },
      { t: "Semis", x: X0 + 152, w: W - 152, a: "left" as const },
    ];
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...C_MUTED);
    cols.forEach((c) => doc.text(c.t, c.x, y));
    doc.setDrawColor(...C_BORDER);
    doc.line(X0, y + 1.5, X0 + W, y + 1.5);
    y += 5.2;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.6);
    for (const r of fiche.rows) {
      const vals = [r.name, `${nb(r.surfaceHa, 2)} ha`, r.dose, r.quantite, r.profondeur, monthsLabel(r.semis)];
      const cells = cols.map((c, i) => doc.splitTextToSize(pdfSafe(vals[i]), c.w) as string[]);
      const lignes = Math.max(...cells.map((l) => l.length));
      y = place(y, lignes * 3.4 + 2);
      doc.setTextColor(...C_TEXT);
      cols.forEach((c, i) => doc.text(cells[i], c.x, y));
      doc.setDrawColor(238, 241, 239);
      doc.line(X0, y + (lignes - 1) * 3.4 + 1.6, X0 + W, y + (lignes - 1) * 3.4 + 1.6);
      y += lignes * 3.4 + 2;
    }
    if (fiche.totalKg > 0) {
      doc.setFont("helvetica", "bold");
      doc.text(pdfSafe(`Total : ${nb(Math.round(fiche.totalKg))} kg de semences`), X0 + 108, y);
      y += 5;
    }
    y += 2;
  }

  // --- Questions avant de semer ----------------------------------------------------------
  if (dec.questions.length) {
    doc.setFontSize(7.4);
    const hQ = dec.questions.reduce((h, q) => h + 4.2 + (doc.splitTextToSize(pdfSafe(`Sinon : ${q.aide}`), W - 8) as string[]).length * 3.4 + 1.5, 0);
    y = place(y, 8 + hQ);
    y = titre(doc, "Avant de semer, verifiez", y);
    for (const q of dec.questions) {
      y = place(y, 9);
      doc.setDrawColor(...C_MUTED);
      doc.rect(X0, y - 2.8, 3.2, 3.2);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...C_TEXT);
      doc.text(pdfSafe(q.question), X0 + 5.5, y);
      doc.setFont("helvetica", "normal");
      y = para(doc, `Sinon : ${q.aide}`, X0 + 5.5, y + 4, W - 8, 7.4, C_MUTED, 3.4) + 1.5;
    }
    y += 2;
  }

  // --- Exploitation -----------------------------------------------------------------
  if (terresArablesHa > 0) {
    y = place(y, 30);
    y = titre(doc, "Sur votre exploitation", y);
    doc.setFont("helvetica", "normal");
    y = para(doc, `Si l'association couvre une part de vos ${nb(terresArablesHa, 1)} ha de terres arables :`, X0, y, W, 7.4, C_MUTED) + 1;
    const paliers = [0.1, 0.2, 0.3].map((p) => exploitation(assoc, terresArablesHa, p, HYPOTHESES_DEFAUT, profile));
    const pW = (W - 2 * 3) / 3;
    paliers.forEach((p, i) => {
      const x = X0 + i * (pW + 3);
      doc.setFillColor(...C_GREEN_LIGHT);
      doc.setDrawColor(...C_BORDER);
      doc.roundedRect(x, y, pW, 19, 2, 2, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...C_TEXT);
      doc.text(pdfSafe(`${Math.round(p.part * 100)} % | ${nb(p.surfaceHa, 1)} ha`), x + 3.5, y + 5.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.4);
      doc.setTextColor(...C_TEXT);
      doc.text(pdfSafe(p.margeNonChiffree ? "Marge : non chiffree" : `Marge : ${signe(p.gainMargeEur)}${euros(Math.abs(p.gainMargeEur))}/an`), x + 3.5, y + 10);
      doc.text(pdfSafe(`Aide couplee possible : ${euros(p.aidesEur)}/an | ${p.points} pt${p.points > 1 ? "s" : ""} ecoregime`), x + 3.5, y + 13.6);
      doc.text(pdfSafe(`Azote evite : ${nb(Math.round(p.azoteEviteKg))} kg | ${nb(p.co2eEviteT, 1)} t CO2e`), x + 3.5, y + 17.2);
    });
  }
}
