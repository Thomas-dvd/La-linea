const MODE = process.env.MODE ?? "";
const L = (process.env.ENGINE_DIR ?? import.meta.dir + "/../..") + "/src/lib/engine";
const THOMAS = process.env.THOMAS_DIR ?? "../thomas";
const { recommendCrops: medhiRec } = await import(`${L}/programme2/index.ts`);
const { cropFromRpgCode } = await import(`${L}/crops.ts`);
const { PLANTS } = await import(THOMAS + "/Recommendation/matcher.ts");
const { scorePlant } = await import(THOMAS + "/Recommendation/suitability.ts");

// Identifiant commun aux deux catalogues ← identifiant TERRA (Medhi)
const M2C: Record<string, string> = { ble_tendre: "ble_tendre", ble_dur: "ble_dur", orge_hiver: "orge", orge_printemps: "orge", mais_grain: "mais", sorgho: "sorgho", tournesol: "tournesol", colza: "colza", soja: "soja", pois: "pois", feverole: "feverole", lentille: "lentille", pois_chiche: "pois_chiche", luzerne: "luzerne", betterave: "betterave", pomme_de_terre: "pomme_de_terre", chanvre: "chanvre" };
const COMMON = [...new Set(Object.values(M2C))];
const rpgToCommon = (code: string) => { const c = cropFromRpgCode(code); return c ? M2C[c.id] : undefined; };

const prof = JSON.parse(await Bun.file(import.meta.dir + "/data/profiles.json").text());
const rpg = JSON.parse(await Bun.file(import.meta.dir + "/data/rpg.json").text());

function withHistory(p: any, hist: { year: number; code: string }[]) {
  const q = structuredClone(p);
  q.history.rotation_history = hist.map((h) => ({ year: h.year, code_cultu: h.code, label: h.code }));
  q.history.previous_crop = hist[0] ? { year: hist[0].year, code_cultu: hist[0].code, label: null, botanical_family: null } : { year: null, code_cultu: null, label: null, botanical_family: null };
  return q;
}
function scores(p: any, irrigable: boolean) {
  const m: Record<string, number> = {}, t: Record<string, number> = {};
  const margin: Record<string, number> = {};
  for (const r of medhiRec(p, { irrigable, limit: 200 })) { const c = M2C[r.cropId]; if (c) { m[c] = Math.max(m[c] ?? -1, MODE === "eco" ? r.score * Math.max(0, r.referenceMarginPerHa ?? 0) : r.score); margin[c] = Math.max(margin[c] ?? 0, r.referenceMarginPerHa ?? 0); } }
  for (const pl of PLANTS) if (COMMON.includes(pl.id)) t[pl.id] = scorePlant(pl, p).score * (MODE === "eco" ? margin[pl.id] ?? 0 : 1);
  return { m, t };
}
/** Probabilité qu'une culture cultivée (pondérée par la surface) soit mieux notée qu'une culture absente : 0,5 = hasard, 1 = parfait */
function auc(s: Record<string, number>, grown: Record<string, number>) {
  const pos = Object.entries(grown).filter(([c]) => c in s), neg = COMMON.filter((c) => c in s && !(c in grown));
  let num = 0, den = 0;
  for (const [c, w] of pos) for (const n of neg) { den += w; num += w * (s[c] > s[n] ? 1 : s[c] === s[n] ? 0.5 : 0); }
  return den ? num / den : NaN;
}
const pct = (s: Record<string, number>, c: string) => { const v = Object.values(s); return v.filter((x) => x < s[c]).length / (v.length - 1) + 0.5 * (v.filter((x) => x === s[c]).length - 1) / (v.length - 1); };

const rows: any[] = [];
let rotM: number[] = [], rotT: number[] = [], rotMi: number[] = [];
for (const [id, { region, profile }] of Object.entries<any>(prof)) {
  const r = rpg[id]; if (!r) continue;
  const tot = Object.values<number>(r.area).reduce((a, b) => a + b, 0);
  const grown: Record<string, number> = {};
  for (const [code, a] of Object.entries<number>(r.area)) { const c = rpgToCommon(code); if (c) grown[c] = (grown[c] ?? 0) + a / tot; }
  for (const c of Object.keys(grown)) if (grown[c] < 0.005) delete grown[c];
  const cover = Object.values(grown).reduce((a, b) => a + b, 0);
  const neutral = withHistory(profile, []);
  const s = scores(neutral, false), si = scores(neutral, true);
  const top = (x: Record<string, number>) => Object.entries(x).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, v]) => `${c} ${v}`).join(", ");
  rows.push({ id, region, cover: Math.round(cover * 100), grown: Object.entries(grown).sort((a, b) => b[1] - a[1]).map(([c, w]) => `${c} ${Math.round(w * 100)}%`).join(", "), aucM: auc(s.m, grown), aucMi: auc(si.m, grown), aucT: auc(s.t, grown), topM: top(s.m), topMi: top(si.m), topT: top(s.t) });
  // Rotation : historique réel 2022 → 2023 → prédire 2024
  for (const h of r.hist) {
    if (h.length < 3) continue;
    const target = rpgToCommon(h[0].code); if (!target) continue;
    const prev = h.slice(1);
    const p = withHistory(profile, prev);
    const a = scores(p, false), b = scores(p, true);
    if (target in a.m && target in a.t) { rotM.push(pct(a.m, target)); rotT.push(pct(a.t, target)); rotMi.push(pct(b.m, target)); }
  }
}
for (const r of rows) console.log(`\n## ${r.region} (cultures communes = ${r.cover} % de la surface)\n   cultivé : ${r.grown}\n   AUC Medhi sec ${r.aucM.toFixed(2)} | Medhi irrigable ${r.aucMi.toFixed(2)} | Thomas ${r.aucT.toFixed(2)}\n   top Medhi : ${r.topM}\n   top Medhi irr : ${r.topMi}\n   top Thomas : ${r.topT}`);
const mean = (a: number[]) => a.filter(Number.isFinite).reduce((x, y) => x + y, 0) / a.filter(Number.isFinite).length;
console.log(`\nAUC moyenne : Medhi sec ${mean(rows.map((r) => r.aucM)).toFixed(3)}, Medhi irrigable ${mean(rows.map((r) => r.aucMi)).toFixed(3)}, Thomas ${mean(rows.map((r) => r.aucT)).toFixed(3)}`);
console.log(`Rotation (n=${rotM.length}) : rang centile moyen de la culture réellement semée en 2024 — Medhi ${mean(rotM).toFixed(3)}, Medhi irr ${mean(rotMi).toFixed(3)}, Thomas ${mean(rotT).toFixed(3)}`);

// --- Catalogue élargi : cultures reprises du catalogue de Thomas (prairie, céréales secondaires, lin, sarrasin, lupin)
// Les prairies permanentes et surfaces pastorales (PPH, SPH, SPL) comptent comme « prairie » : elles signalent un milieu
// où l'herbe est la vocation du sol. Une culture absente d'un catalogue reçoit une note nulle (jamais recommandée).
const EXT_M: Record<string, string> = { ...M2C, avoine: "avoine", seigle: "seigle", epeautre: "epeautre", lin: "lin", sarrasin: "sarrasin", lupin: "lupin", prairie_temporaire: "prairie" };
const EXT_T: Record<string, string[]> = { avoine: ["avoine"], seigle: ["seigle"], epeautre: ["epeautre"], lin: ["lin"], sarrasin: ["sarrasin"], lupin: ["lupin_blanc"], prairie: ["ray_grass", "dactyle", "trefle_violet"] };
const EXT = [...new Set(Object.values(EXT_M))];
const GRASS = new Set(["PPH", "SPH", "SPL", "PTR", "RGA", "FET", "MLG", "TRE", "PRL"]);
const rpgToExt = (code: string) => { if (GRASS.has(code)) return "prairie"; const c = cropFromRpgCode(code); return c ? EXT_M[c.id] : undefined; };
function extScores(p: any) {
  const m: Record<string, number> = Object.fromEntries(EXT.map((c) => [c, 0])), t: Record<string, number> = Object.fromEntries(EXT.map((c) => [c, 0]));
  for (const r of medhiRec(p, { irrigable: false, limit: 200 })) { const c = EXT_M[r.cropId]; if (c) m[c] = Math.max(m[c], r.score); }
  for (const pl of PLANTS) { const c = COMMON.includes(pl.id) ? pl.id : Object.keys(EXT_T).find((k) => EXT_T[k].includes(pl.id)); if (c) t[c] = Math.max(t[c], scorePlant(pl, p).score); }
  return { m, t };
}
function aucExt(s: Record<string, number>, grown: Record<string, number>) {
  const neg = EXT.filter((c) => !(c in grown)); let num = 0, den = 0;
  for (const [c, w] of Object.entries(grown)) for (const n of neg) { den += w; num += w * (s[c] > s[n] ? 1 : s[c] === s[n] ? 0.5 : 0); }
  return den ? num / den : NaN;
}
const ext: any[] = [];
for (const [id, { region, profile }] of Object.entries<any>(prof)) {
  const r = rpg[id]; if (!r) continue;
  const tot = Object.values<number>(r.area).reduce((a, b) => a + b, 0);
  const grown: Record<string, number> = {};
  for (const [code, a] of Object.entries<number>(r.area)) { const c = rpgToExt(code); if (c) grown[c] = (grown[c] ?? 0) + a / tot; }
  for (const c of Object.keys(grown)) if (grown[c] < 0.005) delete grown[c];
  const s = extScores(withHistory(profile, []));
  const covM = Object.entries(grown).filter(([c]) => Object.values(EXT_M).includes(c) && medhiRec(withHistory(profile, []), { limit: 200 }).some((x: any) => EXT_M[x.cropId] === c)).reduce((a, [, w]) => a + w, 0);
  ext.push({ id, region, cover: Math.round(covM * 100), aucM: aucExt(s.m, grown), aucT: aucExt(s.t, grown), prairieM: s.m.prairie, prairieT: s.t.prairie });
}
console.log("\n## Catalogue élargi (" + EXT.length + " cultures, prairies comprises)");
for (const e of ext) console.log(`   ${e.region} : surface reconnue ${e.cover} % | AUC Medhi ${e.aucM.toFixed(2)} | Thomas ${e.aucT.toFixed(2)} | note prairie Medhi ${e.prairieM} / Thomas ${e.prairieT}`);
console.log(`AUC catalogue élargi : Medhi ${mean(ext.map((e) => e.aucM)).toFixed(3)}, Thomas ${mean(ext.map((e) => e.aucT)).toFixed(3)} ; surface reconnue par le catalogue TERRA ${Math.round(mean(ext.map((e) => e.cover)))} %`);
await Bun.write(import.meta.dir + "/data/results.json", JSON.stringify({ rows, rotM, rotT, rotMi, ext }));
