/**
 * Lecteur des démos (/demo1, /demo2, /demo3) : déroule seul le parcours réel de l'application, avec des
 * légendes, une barre de progression et des contrôles discrets (pause, rejouer, passer, quitter).
 * L'application est pilotée par `pilote` (fourni par App.tsx) ; les données viennent des vraies API.
 */
import { useEffect, useRef, useState } from "react";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { Pause, Play, RotateCcw, SkipForward, X } from "lucide-react";
import { geocode, type GeocodeResult } from "../lib/data/geocode";
import { fetchRpgInBbox, type RpgFeature } from "../lib/data/rpg";
import {
  avancer,
  demarrer,
  etapePrete,
  etapeSuivante,
  mettreEnPause,
  progression,
  rangChoisi,
  reprendre,
  type ActionDemo,
  type EtatApp,
  type Lecture,
  type PageDemo,
} from "./moteur";
import { SCENARIOS } from "./scenarios";
import "./LecteurDemo.css";

/** Ce que App.tsx expose à la démo */
export interface PiloteDemo {
  fermerAccueil: () => void;
  saisir: (texte: string) => void;
  choisirLieu: (lieu: GeocodeResult) => void;
  allerVers: (cible: { label: string; context: string; lon: number; lat: number; zoom?: number }) => void;
  selectionner: (parcelle: RpgFeature) => void;
  ouvrir: (page: PageDemo) => void;
  choisir: (rang: number) => void;
  exporterPdf: () => void;
  etat: EtatApp;
}

const attendre = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Parcelle RPG qui contient le point (bbox de 300 m autour) ; null si l'API ne répond pas */
async function parcelleAuPoint(lon: number, lat: number): Promise<RpgFeature | null> {
  const d = 0.002;
  const features = await fetchRpgInBbox([lon - d, lat - d, lon + d, lat + d]).catch(() => []);
  return features.find((f) => booleanPointInPolygon([lon, lat], f.geometry)) ?? null;
}

/** Sur téléphone, contenu à amener au-dessus de la barre de démo (sinon, on descend de 420 px) */
const CIBLE_MOBILE: Partial<Record<PageDemo, string>> = { synthese: ".syn-conclusion" };

/**
 * Fait défiler le panneau. Sur ordinateur, c'est la colonne `.left-content` qui défile ; sur téléphone,
 * c'est la page entière : on descend alors sans jamais laisser le contenu visé sous la barre ou la légende,
 * ni faire remonter la carte qui suit le panneau.
 */
function defiler(page: PageDemo): number | null {
  const zone = document.querySelector<HTMLElement>(".left-content");
  if (!zone) return null;
  if (zone.scrollHeight > zone.clientHeight + 1) {
    zone.scrollTo({ top: Math.min(420, zone.scrollHeight), behavior: "smooth" });
    return null;
  }
  if (document.documentElement.scrollHeight <= window.innerHeight + 1) return null;
  const barre = document.querySelector(".demo-barre")?.getBoundingClientRect();
  const legende = document.querySelector(".demo-legende")?.getBoundingClientRect();
  const legendeEnHaut = !!legende && legende.top < window.innerHeight / 2;
  const haut = legendeEnHaut ? legende.bottom + 12 : 12;
  const bas = Math.min(barre?.top ?? window.innerHeight, legende && !legendeEnHaut ? legende.top : Infinity) - 12;
  const selecteur = CIBLE_MOBILE[page];
  const cible = selecteur ? document.querySelector(selecteur)?.getBoundingClientRect() : undefined;
  // Bas de la cible juste au-dessus de la barre, mais jamais son haut sous la légende du haut
  let delta = cible ? Math.min(cible.bottom - bas, cible.top - haut) : 420;
  delta = Math.min(delta, zone.getBoundingClientRect().bottom - bas);
  if (delta <= 0) return null;
  const depart = window.scrollY;
  window.scrollBy({ top: delta, behavior: "smooth" });
  return depart;
}

export default function LecteurDemo({ id, pilote }: { id: string; pilote: PiloteDemo }) {
  const scenario = SCENARIOS[id] ?? SCENARIOS.demo1;
  const piloteRef = useRef(pilote);
  piloteRef.current = pilote;
  const [lecture, setLecture] = useState<Lecture>(() => demarrer(performance.now()));
  const [maintenant, setMaintenant] = useState(() => performance.now());
  // Action de l'étape en cours terminée (recherche tapée, parcelle trouvée…)
  const actionFaite = useRef<number>(-1);
  const lancee = useRef<number>(-1);
  // Position de la page avant le défilement de l'étape (téléphone), pour y revenir à l'étape suivante
  const departPage = useRef<number | null>(null);

  // Lance l'action de chaque nouvelle étape, une seule fois
  useEffect(() => {
    if (lecture.termine || lancee.current === lecture.index) return;
    const index = lecture.index;
    lancee.current = index;
    actionFaite.current = -1;
    void executer(scenario.etapes[index].action, scenario.commune).finally(() => {
      if (lancee.current === index) actionFaite.current = index;
    });
  }, [lecture.index, lecture.termine, scenario]);

  // Horloge : 10 images par seconde suffisent pour la barre et les décisions
  useEffect(() => {
    const t = window.setInterval(() => {
      const n = performance.now();
      setMaintenant(n);
      setLecture((l) => {
        if (l.termine) return l;
        const etape = scenario.etapes[l.index];
        const pret = actionFaite.current === l.index && etapePrete(etape.action, piloteRef.current.etat);
        return avancer(scenario, l, n, pret);
      });
    }, 100);
    return () => window.clearInterval(t);
  }, [scenario]);

  async function executer(action: ActionDemo, commune: { nom: string; lon: number; lat: number }) {
    const p = () => piloteRef.current;
    switch (action.type) {
      case "intro":
        p().fermerAccueil();
        return;
      case "recherche": {
        // Saisie lettre à lettre, comme au clavier, puis choix du premier lieu trouvé
        for (let i = 1; i <= action.texte.length; i++) {
          p().saisir(action.texte.slice(0, i));
          await attendre(55);
        }
        const lieux = await geocode(action.texte).catch(() => []);
        const lieu = lieux.find((l) => l.type === "municipality") ?? lieux[0];
        p().choisirLieu(lieu ?? { label: commune.nom, context: "", lon: commune.lon, lat: commune.lat, type: "municipality" });
        return;
      }
      case "parcelle": {
        p().allerVers({ label: "", context: "", lon: action.lon, lat: action.lat, zoom: 15.5 });
        const [parcelle] = await Promise.all([parcelleAuPoint(action.lon, action.lat), attendre(1500)]);
        if (parcelle) p().selectionner(parcelle);
        return;
      }
      case "page":
        p().ouvrir(action.page);
        if (action.page === "info") {
          // L'application passe d'elle-même aux recommandations quand le profil est prêt : on revient
          // sur le profil pour le montrer
          for (let t = 0; t < 25000 && !(p().etat.profilPret && p().etat.solPret); t += 200) await attendre(200);
          await attendre(300);
          p().ouvrir("info");
        }
        if (action.defiler) {
          // Défilement doux du panneau, pour montrer le contenu sous la ligne de flottaison
          await attendre(1800);
          departPage.current = defiler(action.page);
        }
        return;
      case "choix":
        p().choisir(rangChoisi(action, p().etat.associations ?? []));
        return;
      case "pdf":
        p().exporterPdf();
        await attendre(400);
        return;
      default:
        return;
    }
  }

  // Remet le panneau en haut à chaque changement de page (sur téléphone, la page là où elle était)
  useEffect(() => {
    document.querySelector(".left-content")?.scrollTo({ top: 0 });
    if (departPage.current !== null) window.scrollTo({ top: departPage.current, behavior: "instant" });
    departPage.current = null;
  }, [lecture.index]);

  const etape = scenario.etapes[Math.min(lecture.index, scenario.etapes.length - 1)];
  const enPause = lecture.pauseDepuis !== null;
  const attente = lecture.pretDepuis === null && maintenant - lecture.debut > 1500;
  const intro = etape.action.type === "intro" && !lecture.termine;
  // Sur mobile, la conclusion de l'écran Sécheresse tombe en bas de l'écran : la légende passe en haut
  const enHaut = etape.action.type === "page" && etape.action.page === "synthese";
  const legendeMasquee = lecture.pretDepuis === null && etape.action.type === "page" && etape.action.page === "info";
  const fin = lecture.termine || etape.action.type === "fin";
  const accueil = import.meta.env.BASE_URL;

  return (
    <div className="demo" data-demo-etat={lecture.termine ? "fin" : "lecture"} aria-live="polite">
      {(intro || fin) && (
        <div className="demo-carton">
          <span className="demo-carton-tag">TERRA · démo {scenario.id.replace("demo", "")}</span>
          <h2>{scenario.titre}</h2>
          <p>{fin ? etape.legende : scenario.personnage}</p>
          {fin && (
            <div className="demo-carton-actions">
              <button type="button" onClick={() => window.location.reload()}>
                <RotateCcw size={15} /> Rejouer
              </button>
              <a href={accueil}>Essayer TERRA sur mon champ</a>
            </div>
          )}
        </div>
      )}
      {!intro && !fin && (
        <p className={`demo-legende${enHaut ? " demo-legende-haut" : ""}`} key={lecture.index}>
          {/* La légende du profil décrit le sol et le climat : elle attend que les données soient arrivées */}
          {legendeMasquee ? <span className="demo-attente">Chargement des données…</span> : etape.legende}
          {!legendeMasquee && attente && <span className="demo-attente"> Chargement des données…</span>}
        </p>
      )}
      <div className="demo-barre">
        <div className="demo-progression">
          <span style={{ width: `${progression(scenario, lecture, maintenant) * 100}%` }} />
        </div>
        <div className="demo-controles">
          <button
            type="button"
            onClick={() => setLecture((l) => (l.pauseDepuis !== null ? reprendre(l, performance.now()) : mettreEnPause(l, performance.now())))}
            aria-label={enPause ? "Reprendre" : "Pause"}
            title={enPause ? "Reprendre" : "Pause"}
          >
            {enPause ? <Play size={14} /> : <Pause size={14} />}
          </button>
          <button type="button" onClick={() => window.location.reload()} aria-label="Rejouer" title="Rejouer">
            <RotateCcw size={14} />
          </button>
          <button
            type="button"
            onClick={() => setLecture((l) => etapeSuivante(scenario, l, performance.now()))}
            aria-label="Passer l'étape"
            title="Passer l'étape"
          >
            <SkipForward size={14} />
          </button>
          <a href={accueil} aria-label="Quitter la démo" title="Quitter la démo">
            <X size={14} />
          </a>
        </div>
      </div>
    </div>
  );
}
