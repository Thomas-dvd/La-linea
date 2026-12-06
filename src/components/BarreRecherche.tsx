/**
 * Barre de recherche de lieu (commune, adresse ou coordonnées) posée sur la carte.
 *
 * `useRecherche` porte l'état (saisie, suggestions, erreurs) et reste dans App : l'accueil choisit aussi un
 * lieu et doit remplir la même barre. `BarreRecherche` n'en est que l'affichage.
 */
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { prechaufferConnexions } from "../lib/prechauffage";
import { Loader2, MapPin, Search, X } from "lucide-react";
import { geocode, type GeocodeResult } from "../lib/data/geocode";

/** Attente après la dernière frappe avant d'interroger le service de recherche */
const DELAI_SUGGESTIONS_MS = 220;
/** En dessous, les suggestions seraient trop vagues pour être utiles */
const LONGUEUR_MIN = 3;

/** Suggestions obtenues pour une saisie donnée */
export interface Suggestions {
  pour: string;
  lieux: GeocodeResult[];
}

/**
 * Lieu retenu quand on valide la saisie (Entrée) : la première suggestion si elle répond bien au texte
 * validé ; null s'il faut d'abord interroger le service. Les suggestions arrivent après un délai : valider
 * juste après avoir retapé la saisie choisissait la suggestion de l'ancien texte (« Paris » pour « Lyon »).
 */
export function lieuValide(saisie: string, suggestions: Suggestions): GeocodeResult | null {
  return suggestions.pour === saisie.trim() ? (suggestions.lieux[0] ?? null) : null;
}

export function useRecherche(onChoisir: (lieu: GeocodeResult) => void) {
  const [saisie, setSaisie] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestions>({ pour: "", lieux: [] });
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [listeOuverte, setListeOuverte] = useState(false);
  const boiteRef = useRef<HTMLDivElement | null>(null);

  // Suggestions au fil de la frappe ; une réponse arrivée après une nouvelle frappe est ignorée
  useEffect(() => {
    const texte = saisie.trim();
    if (texte.length < LONGUEUR_MIN) {
      setSuggestions({ pour: texte, lieux: [] });
      setErreur(null);
      return;
    }

    let annule = false;
    // Recherche différée : les erreurs sont traitées dans la fonction, la minuterie ne reçoit pas de promesse
    const chercher = async () => {
      try {
        const lieux = await geocode(texte);
        if (!annule) {
          setSuggestions({ pour: texte, lieux });
          setErreur(null);
        }
      } catch {
        // Service de recherche en panne (502, délai dépassé) : le dire plutôt qu'une liste vide muette
        if (!annule) {
          setSuggestions({ pour: texte, lieux: [] });
          setErreur("La recherche est indisponible pour le moment. Réessayez dans un instant.");
        }
      }
    };
    const minuterie = window.setTimeout(() => void chercher(), DELAI_SUGGESTIONS_MS);

    return () => {
      annule = true;
      window.clearTimeout(minuterie);
    };
  }, [saisie]);

  // Un clic hors de la barre referme la liste des suggestions
  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      if (boiteRef.current && !boiteRef.current.contains(e.target as Node)) setListeOuverte(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  function choisir(lieu: GeocodeResult) {
    // L'utilisateur va cliquer sur un champ : les services du profil sont contactés à l'avance
    prechaufferConnexions();
    setSaisie(lieu.label);
    setListeOuverte(false);
    setErreur(null);
    onChoisir(lieu);
  }

  async function valider(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const texte = saisie.trim();
    if (!texte) return;

    const deja = lieuValide(texte, suggestions);
    if (deja) {
      choisir(deja);
      return;
    }

    setEnCours(true);
    setErreur(null);
    try {
      const lieux = await geocode(texte);
      if (lieux.length > 0) choisir(lieux[0]);
      else setErreur("Aucun lieu trouvé pour cette recherche.");
    } catch {
      setErreur("Impossible de contacter le service de recherche.");
    } finally {
      setEnCours(false);
    }
  }

  function effacer() {
    setSaisie("");
    setSuggestions({ pour: "", lieux: [] });
    setErreur(null);
  }

  /** Donne le focus au champ de saisie (bouton « Rechercher » de l'écran d'accueil) */
  function focaliser() {
    boiteRef.current?.querySelector("input")?.focus();
  }

  return {
    saisie,
    setSaisie,
    lieux: suggestions.lieux,
    enCours,
    erreur,
    listeOuverte,
    setListeOuverte,
    boiteRef,
    choisir,
    valider,
    effacer,
    focaliser,
  };
}

export default function BarreRecherche({ recherche: r }: Readonly<{ recherche: ReturnType<typeof useRecherche> }>) {
  return (
    <div className="search-wrap" ref={r.boiteRef}>
      <form className="search-bar" role="search" onSubmit={(e) => void r.valider(e)}>
        {r.enCours ? (
          <Loader2 className="search-icon spin" size={17} strokeWidth={2} aria-hidden="true" />
        ) : (
          <Search className="search-icon" size={17} strokeWidth={2} aria-hidden="true" />
        )}
        <input
          type="text"
          className="search-input"
          value={r.saisie}
          onFocus={() => r.setListeOuverte(true)}
          onChange={(e) => {
            r.setSaisie(e.target.value);
            r.setListeOuverte(true);
          }}
          placeholder="Rechercher une commune, une adresse ou des coordonnées…"
          aria-label="Rechercher une commune, une adresse ou des coordonnées"
        />
        {r.saisie && (
          <button type="button" className="search-clear" onClick={r.effacer} aria-label="Effacer la recherche">
            <X size={16} strokeWidth={2} />
          </button>
        )}
      </form>

      {r.listeOuverte && r.lieux.length > 0 && (
        <ul className="search-dropdown">
          {r.lieux.map((item, i) => (
            <li key={`${item.lon}-${item.lat}-${i}`}>
              <button type="button" className="search-option" onClick={() => r.choisir(item)}>
                <MapPin size={15} className="option-icon" aria-hidden="true" />
                <span className="option-text">
                  <strong>{item.label}</strong>
                  {item.context && <small>{item.context}</small>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {r.erreur && <p className="search-error">{r.erreur}</p>}
    </div>
  );
}
