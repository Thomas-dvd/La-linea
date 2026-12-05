import type { RiskIndicator, RiskLevel, SiteDiagnostic } from "../types";

const level = (s: number): RiskLevel => (s >= 75 ? "très élevé" : s >= 50 ? "élevé" : s >= 25 ? "modéré" : "faible");
const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)));

/** Indicateurs de risque agroclimatique d'une parcelle (règles transparentes, calculées sur 10 ans). */
export function computeRisks(d: SiteDiagnostic): RiskIndicator[] {
  const out: RiskIndicator[] = [];
  const { climate: c, soil: s, relief: r } = d;

  if (c) {
    // Sécheresse : déficit estival + réserve utile approximée par la texture
    const ruFactor = s ? (s.sandPct > 60 ? 1.3 : s.clayPct > 30 || s.siltPct > 50 ? 0.85 : 1) : 1;
    const sd = clamp(((c.summerDeficitMm - 150) / 350) * 100 * ruFactor + c.rainVariability * 40);
    out.push({
      id: "secheresse", label: "Sécheresse estivale", score: sd, level: level(sd),
      explanation: `Déficit ET0 − pluie de juin à août : ${c.summerDeficitMm.toFixed(0)} mm/an en moyenne ; variabilité interannuelle des pluies ${(c.rainVariability * 100).toFixed(0)} %${s ? ` ; sol ${s.textureClass.toLowerCase()}` : ""}.`,
    });

    const lf = c.lastSpringFrostDoy ?? 0;
    const gs = clamp(((lf - 75) / 60) * 100);
    out.push({
      id: "gel", label: "Gel de printemps", score: gs, level: level(gs),
      explanation: `${c.frostDaysPerYear.toFixed(0)} jours de gel par an ; dernière gelée médiane le ${lf ? new Date(Date.UTC(2023, 0, lf)).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" }) : "— (pas de gel)"}.`,
    });

    const hs = clamp((c.heatDaysPerYear / 20) * 100);
    out.push({
      id: "chaleur", label: "Échaudage / fortes chaleurs", score: hs, level: level(hs),
      explanation: `${c.heatDaysPerYear.toFixed(1)} jours par an au-dessus de 32 °C entre mai et juillet.`,
    });
  }

  if (r) {
    const erod = s ? (s.siltPct > 50 ? 1.3 : s.sandPct > 60 ? 1.1 : s.clayPct > 35 ? 0.8 : 1) : 1;
    const heavy = c ? 1 + c.heavyRainDaysPerYear / 10 : 1;
    const es = clamp(((r.slopePct - 1) / 10) * 100 * erod * heavy);
    out.push({
      id: "erosion", label: "Érosion / ruissellement", score: es, level: level(es),
      explanation: `Pente ${r.slopePct.toFixed(1)} % exposée ${r.aspectLabel.toLowerCase()}${c ? ` ; ${c.heavyRainDaysPerYear.toFixed(1)} jours/an > 30 mm` : ""}${s && s.siltPct > 50 ? " ; sol limoneux battant" : ""}.`,
    });
  }

  if (s && c) {
    const ws = clamp(((s.clayPct - 25) / 25) * 60 + ((c.annualRainMm - 700) / 400) * 40);
    out.push({
      id: "engorgement", label: "Excès d'eau / hydromorphie", score: ws, level: level(ws),
      explanation: `${s.clayPct.toFixed(0)} % d'argile, ${c.annualRainMm.toFixed(0)} mm de pluie par an.`,
    });
  }
  return out;
}

/** Risque de concentration de l'assolement (part de la culture dominante). */
export function concentrationRisk(shares: Record<string, number>): RiskIndicator {
  const max = Math.max(0, ...Object.values(shares));
  const score = clamp(((max - 0.3) / 0.5) * 100);
  return {
    id: "concentration", label: "Concentration de l'assolement", score, level: level(score),
    explanation: `La culture principale occupe ${(max * 100).toFixed(0)} % de la surface.`,
  };
}
