/**
 * Mesure du temps de construction d'un profil de parcelle (réseau réel).
 * Usage : bun Soildata/scripts/mesure-latence.ts [lat] [lon] [répétitions]
 * Premier passage à froid (aucun cache), puis passages suivants sur la même parcelle (cache mémoire).
 */
import { buildParcelProfile } from "../profile";

const lat = Number(process.argv[2] ?? 48.35);
const lon = Number(process.argv[3] ?? 1.55);
const repetitions = Number(process.argv[4] ?? 2);

for (let i = 0; i < repetitions; i++) {
  const t0 = performance.now();
  const arrivees: string[] = [];
  const profil = await buildParcelProfile({ id_parc: null, lat, lon }, (_p, pending) => {
    arrivees.push(`${pending.join(",") || "fin"}@${Math.round(performance.now() - t0)}ms`);
  });
  const ms = Math.round(performance.now() - t0);
  console.log(`passage ${i + 1} : ${ms} ms`);
  console.log("  étapes :", arrivees.join(" | "));
  console.log("  sources :", JSON.stringify(profil.metadata.sources));
  if ("errors" in profil.metadata) console.log("  erreurs :", JSON.stringify(profil.metadata.errors));
}
