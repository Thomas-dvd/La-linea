import { describe, expect, it } from "vitest";
import {
  avancer,
  demarrer,
  dureeTotale,
  etapePrete,
  etapeSuivante,
  mettreEnPause,
  progression,
  reprendre,
  rangChoisi,
  routeDemo,
  type EtatApp,
  type ScenarioDemo,
} from "./moteur";
import { SCENARIOS } from "./scenarios";

const SCENARIO: ScenarioDemo = {
  id: "test",
  titre: "Test",
  personnage: "",
  commune: { nom: "X", lon: 0, lat: 0 },
  etapes: [
    { legende: "a", action: { type: "intro" }, duree: 1000 },
    { legende: "b", action: { type: "parcelle", lon: 0, lat: 0 }, duree: 2000, delaiMax: 5000 },
    { legende: "c", action: { type: "fin" }, duree: 1000 },
  ],
};

const APP: EtatApp = { parcelle: false, profilPret: false, solPret: false, associations: null, choisie: null, pdfEnCours: false };

describe("moteur de lecture des démos", () => {
  it("attend l'état prêt puis affiche l'étape pendant sa durée", () => {
    let l = demarrer(0);
    l = avancer(SCENARIO, l, 0, true);
    expect(l.pretDepuis).toBe(0);
    expect(avancer(SCENARIO, l, 999, true)).toBe(l);
    l = avancer(SCENARIO, l, 1000, true);
    expect(l.index).toBe(1);
    // Pas prête : on attend
    expect(avancer(SCENARIO, l, 3000, false).pretDepuis).toBeNull();
  });

  it("continue après le délai maximal si l'API tarde", () => {
    let l = { ...demarrer(0), index: 1 };
    l = avancer(SCENARIO, l, 5000, false);
    expect(l.pretDepuis).toBe(5000);
    l = avancer(SCENARIO, l, 7000, false);
    expect(l.index).toBe(2);
  });

  it("termine après la dernière étape", () => {
    let l = { ...demarrer(0), index: 2 };
    l = avancer(SCENARIO, l, 0, true);
    l = avancer(SCENARIO, l, 1000, true);
    expect(l.termine).toBe(true);
    expect(progression(SCENARIO, l, 1000)).toBe(1);
  });

  it("la pause gèle le temps et la reprise le décale", () => {
    let l = avancer(SCENARIO, demarrer(0), 0, true);
    l = mettreEnPause(l, 500);
    expect(avancer(SCENARIO, l, 10_000, true)).toBe(l);
    l = reprendre(l, 10_000);
    expect(l.pretDepuis).toBe(9500);
    expect(avancer(SCENARIO, l, 10_400, true).index).toBe(0);
    expect(avancer(SCENARIO, l, 10_500, true).index).toBe(1);
  });

  it("passer une étape repart de zéro sur la suivante", () => {
    const l = etapeSuivante(SCENARIO, demarrer(0), 300);
    expect(l).toMatchObject({ index: 1, debut: 300, pretDepuis: null });
  });

  it("calcule la progression au prorata des durées", () => {
    expect(dureeTotale(SCENARIO)).toBe(4000);
    const l = avancer(SCENARIO, demarrer(0), 0, true);
    expect(progression(SCENARIO, l, 500)).toBeCloseTo(0.125);
    expect(progression(SCENARIO, { ...l, index: 1, pretDepuis: null }, 500)).toBeCloseTo(0.25);
  });

  it("lit l'état de l'application selon l'action", () => {
    expect(etapePrete({ type: "intro" }, APP)).toBe(true);
    expect(etapePrete({ type: "parcelle", lon: 0, lat: 0 }, APP)).toBe(false);
    expect(etapePrete({ type: "page", page: "info" }, { ...APP, profilPret: true })).toBe(false);
    expect(etapePrete({ type: "page", page: "info" }, { ...APP, profilPret: true, solPret: true })).toBe(true);
    expect(etapePrete({ type: "page", page: "reco" }, { ...APP, profilPret: true })).toBe(false);
    expect(etapePrete({ type: "page", page: "reco" }, { ...APP, profilPret: true, associations: [] })).toBe(true);
    expect(etapePrete({ type: "choix", rang: 0 }, { ...APP, choisie: "a" })).toBe(true);
    expect(etapePrete({ type: "pdf" }, { ...APP, pdfEnCours: true })).toBe(false);
  });

  it("retient l'association préférée parmi les quatre premières, sinon le rang", () => {
    const noms = ["Tournesol + Soja", "Colza associé", "Orge + Pois", "Blé + Féverole", "Avoine + Vesce"];
    expect(rangChoisi({ rang: 0, prefere: "colza" }, noms)).toBe(1);
    expect(rangChoisi({ rang: 0, prefere: "vesce" }, noms)).toBe(0);
    expect(rangChoisi({ rang: 9 }, noms)).toBe(4);
    expect(rangChoisi({ rang: 0 }, [])).toBe(0);
  });

  it("reconnaît les adresses des démos, avec ou sans /terra", () => {
    expect(routeDemo("/demo1")).toBe("demo1");
    expect(routeDemo("/demo2/")).toBe("demo2");
    expect(routeDemo("/terra/demo3", "/terra/")).toBe("demo3");
    expect(routeDemo("/terra/demo1")).toBe("demo1");
    expect(routeDemo("/")).toBeNull();
    expect(routeDemo("/demo")).toBeNull();
    expect(routeDemo("/terra/", "/terra/")).toBeNull();
  });

  it("chaque scénario tient en moins d'une minute et sans tiret cadratin", () => {
    for (const s of Object.values(SCENARIOS)) {
      expect(dureeTotale(s)).toBeLessThanOrEqual(60_000);
      const textes = [s.titre, s.personnage, ...s.etapes.map((e) => e.legende)].join(" ");
      expect(textes).not.toContain("—");
    }
  });
});
