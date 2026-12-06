/**
 * Scénarios des démos (/demo1, /demo2, /demo3) : trois exploitations contrastées des Hauts-de-France, de vraies parcelles
 * déclarées au RPG 2024 (vérifiées sur l'API Carto IGN) et le parcours réel de l'application.
 */
import type { EtapeDemo, ScenarioDemo } from "./moteur";

/** Fin de parcours commune aux trois démos : économie, climat, aides, rapport */
function suite(eco: string, secheresse: string, climat: string, aides: string): EtapeDemo[] {
  return [
    { legende: eco, action: { type: "page", page: "compare", defiler: true }, duree: 5000 },
    { legende: secheresse, action: { type: "page", page: "synthese", defiler: true }, duree: 4500 },
    { legende: climat, action: { type: "page", page: "climate", defiler: true }, duree: 4500 },
    { legende: aides, action: { type: "page", page: "subsidies", defiler: true }, duree: 4500 },
    {
      legende: "Le rapport PDF est prêt : fiche de semis, chiffres et sources, à imprimer pour le technicien.",
      action: { type: "pdf" },
      duree: 3500,
      delaiMax: 12000,
    },
  ];
}

export const SCENARIOS: Record<string, ScenarioDemo> = {
  demo1: {
    id: "demo1",
    titre: "Céréalier dans la Pévèle",
    personnage: "Paul, céréalier dans la Pévèle, à 20 km de Lille : 90 ha de blé, de lin et de betterave.",
    commune: { nom: "Bersée", lon: 3.15, lat: 50.4813 },
    etapes: [
      { legende: "Paul, céréalier dans la Pévèle, à 20 minutes de Lille. Peut-il réduire ses engrais en mélangeant ses cultures ?", action: { type: "intro" }, duree: 4000 },
      { legende: "Il cherche sa commune : Bersée, dans le Nord.", action: { type: "recherche", texte: "Bersée" }, duree: 2500, delaiMax: 8000 },
      { legende: "Il clique sur son champ de blé tendre de 13 ha, déclaré à la PAC (RPG 2024).", action: { type: "parcelle", lon: 3.15, lat: 50.49 }, duree: 2500, delaiMax: 20000 },
      { legende: "TERRA lit le sol, dix ans de climat, le relief et l'historique des cultures.", action: { type: "page", page: "info", defiler: true }, duree: 4500, delaiMax: 25000 },
      { legende: "9 associations retenues pour ce champ, sur 28 étudiées, avec leurs raisons et leurs limites.", action: { type: "page", page: "reco", defiler: true }, duree: 5000 },
      { legende: "Paul retient le colza associé à la féverole et au trèfle : une tête de rotation après son blé, sans céréale sur céréale.", action: { type: "choix", rang: 0, prefere: "colza associé" }, duree: 2500 },
      ...suite(
        "Comparatif : la marge du mélange face à son blé en place, puis face au colza seul, avec moins d'engrais.",
        "Sécheresse : ce que garde le mélange face au colza seul quand l'année manque d'eau.",
        "Climat 2050 : ce que deviennent la chaleur et la pluie dans la Pévèle.",
        "Aides PAC : ce que le mélange peut rapporter en plus.",
      ),
      { legende: "Paul sait quoi semer, ce qu'il peut y gagner (estimation) et comment s'y prendre.", action: { type: "fin" }, duree: 5000 },
    ],
  },
  demo2: {
    id: "demo2",
    titre: "Grandes cultures dans le Santerre",
    personnage: "Sophie, agricultrice dans le Santerre, près de Péronne : 150 ha de limons profonds, betterave, blé et pomme de terre.",
    commune: { nom: "Estrées-Deniécourt", lon: 2.8231, lat: 49.8715 },
    etapes: [
      { legende: "Sophie cultive 150 ha dans le Santerre. Ses limons sont parmi les meilleurs de France : comment les garder fertiles ?", action: { type: "intro" }, duree: 4000 },
      { legende: "Elle cherche sa commune : Estrées-Deniécourt, dans la Somme.", action: { type: "recherche", texte: "Estrées-Deniécourt" }, duree: 2500, delaiMax: 8000 },
      { legende: "Sa parcelle de betteraves de 11 ha, déclarée à la PAC (RPG 2024).", action: { type: "parcelle", lon: 2.83, lat: 49.88 }, duree: 2500, delaiMax: 20000 },
      { legende: "Sol, climat, relief et historique des cultures : TERRA dresse le profil du champ.", action: { type: "page", page: "info", defiler: true }, duree: 4500, delaiMax: 25000 },
      { legende: "Les associations adaptées à une rotation betterave et blé, classées.", action: { type: "page", page: "reco", defiler: true }, duree: 5000 },
      { legende: "Sophie retient l'orge et le pois protéagineux, parmi les premières associations du classement.", action: { type: "choix", rang: 0, prefere: "pois" }, duree: 2500 },
      ...suite(
        "Comparatif : le mélange face à sa betterave en place (rendement moyen national), puis face à l'orge seule.",
        "Sécheresse : ce que garde le mélange face à l'orge seule quand le printemps est sec.",
        "Climat 2050 : des étés plus chauds sur le plateau picard.",
        "Aides PAC : diversification et légumineuses, le détail par hectare.",
      ),
      { legende: "Sophie peut allonger sa rotation et enrichir son sol sans engrais supplémentaire.", action: { type: "fin" }, duree: 5000 },
    ],
  },
  demo3: {
    id: "demo3",
    titre: "Éleveur dans l'Avesnois",
    personnage: "Marc, éleveur laitier dans l'Avesnois, au pays du Maroilles : 70 vaches, prairies et maïs fourrage.",
    commune: { nom: "Cartignies", lon: 3.8421, lat: 50.0753 },
    etapes: [
      { legende: "Marc, éleveur laitier dans l'Avesnois. Objectif : nourrir ses vaches sans acheter de soja.", action: { type: "intro" }, duree: 4000 },
      { legende: "Il cherche sa commune : Cartignies, près d'Avesnes-sur-Helpe.", action: { type: "recherche", texte: "Cartignies" }, duree: 2500, delaiMax: 8000 },
      { legende: "Son champ de maïs de 3,5 ha, entre les prairies du bocage (RPG 2024).", action: { type: "parcelle", lon: 3.85, lat: 50.08 }, duree: 2500, delaiMax: 20000 },
      { legende: "Sol, pluie et évaporation, relief : TERRA mesure ce que ce champ peut porter.", action: { type: "page", page: "info", defiler: true }, duree: 4500, delaiMax: 25000 },
      { legende: "Méteils, céréales et protéagineux : les associations utiles à un élevage.", action: { type: "page", page: "reco", defiler: true }, duree: 5000 },
      { legende: "Marc retient le méteil seigle + vesce, récolté en grain : des protéines produites à la ferme. TERRA le prévient du risque de fusariose après son maïs.", action: { type: "choix", rang: 0, prefere: "vesce" }, duree: 2500 },
      ...suite(
        "Comparatif : la marge du méteil face au seigle seul, en euros par hectare.",
        "Sécheresse : ce que garde le méteil quand les étés secs reviennent dans le bocage.",
        "Climat 2050 : moins de pluie l'été, plus de jours chauds sur ses prairies.",
        "Aides PAC : protéagineux et diversification, le détail par hectare.",
      ),
      { legende: "Marc peut produire une partie de ses protéines à la ferme, champ par champ.", action: { type: "fin" }, duree: 5000 },
    ],
  },
};
