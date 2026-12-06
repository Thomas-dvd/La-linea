/**
 * Écran d'accueil plein écran : recherche du champ, exploration libre de la carte ou tracé à la main.
 */
import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Loader2, MapPin, Pencil, Search, Map as MapIcon } from "lucide-react";
import { geocode, type GeocodeResult } from "../lib/data/geocode";
import terraLogo from "../assets/logos/terra-logo-horizontal.svg";
import byLaLineaLogo from "../assets/logos/by-la-linea-logo.svg";
import "./Onboarding.css";

interface Props {
  onPick: (r: GeocodeResult) => void;
  onExplore: () => void;
  onDraw: () => void;
  /** Titre et phrase d'accroche, si la version de l'interface les change */
  titre?: string;
  sousTitre?: string;
  /** Mise en page de la V1 : mot « cultures mixtes » en tête et accueil qui tient dans la hauteur de l'écran */
  v1?: boolean;
}

const STEPS_V1 = [
  "Trouvez votre parcelle",
  "Comparez les associations de cultures",
  "Récupérez votre plan et votre rapport PDF",
];

const STEPS = [
  "Trouvez votre parcelle",
  "Comparez les associations de cultures",
  "Récupérez votre plan et votre rapport PDF",
];

/** Écran d'accueil plein écran : recherche du champ puis entrée dans l'application. */
export default function Onboarding({ onPick, onExplore, onDraw, titre, sousTitre, v1 = false }: Readonly<Props>) {
  const etapes = v1 ? STEPS_V1 : STEPS;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const listId = useId();

  // Recherche différée de 250 ms ; seules les réponses de la dernière requête sont gardées.
  useEffect(() => {
    const q = query.trim();
    const id = ++request.current;
    // Les suggestions de l'ancienne saisie ne valent plus : Entrée ne doit pas les reprendre
    setResults([]);
    setActive(-1);
    if (q.length < 3) {
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    // Recherche différée : les erreurs sont traitées dans la fonction, la minuterie ne reçoit pas de promesse
    const chercher = async () => {
      try {
        const found = await geocode(q);
        if (id !== request.current) return;
        setResults(found);
        setActive(found.length ? 0 : -1);
        setOpen(true);
        setError(found.length ? null : "Aucun lieu trouvé. Essayez une commune ou des coordonnées GPS.");
      } catch {
        if (id !== request.current) return;
        setResults([]);
        setError("La recherche est indisponible pour le moment.");
      } finally {
        if (id === request.current) setLoading(false);
      }
    };
    const timer = window.setTimeout(() => void chercher(), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const pick = (r: GeocodeResult) => {
    setOpen(false);
    onPick(r);
  };

  const submit = async () => {
    const q = query.trim();
    if (q.length < 3) return;
    if (results.length) return pick(results[active >= 0 ? active : 0]);
    // Résultats pas encore arrivés : recherche immédiate.
    const id = ++request.current;
    setLoading(true);
    try {
      const found = await geocode(q);
      if (id !== request.current) return;
      if (found.length) pick(found[0]);
      else setError("Aucun lieu trouvé. Essayez une commune ou des coordonnées GPS.");
    } catch {
      if (id === request.current) setError("La recherche est indisponible pour le moment.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && results.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp" && results.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const showList = open && results.length > 0;

  return (
    <div className={v1 ? "onb onb-v1" : "onb"} role="dialog" aria-modal="true" aria-labelledby="onb-title">
      <div className="onb-left">
        <header className="onb-brand onb-in" style={{ "--d": 0 } as React.CSSProperties}>
          <img className="onb-logo" src={terraLogo} alt="TERRA" />
          <a className="onb-partner" href="https://vca.euratechnologies.com/" target="_blank" rel="noopener noreferrer">
            <img src={byLaLineaLogo} alt="by La Linea" />
          </a>
        </header>

        <main className="onb-main">
          {v1 && (
            <span className="onb-kicker onb-in" style={{ "--d": 1 } as React.CSSProperties}>
              Cultures mixtes, champ par champ
            </span>
          )}
          <h1 id="onb-title" className="onb-title onb-in" style={{ "--d": 1 } as React.CSSProperties}>
            {titre ?? "Où se trouve votre champ\u00a0?"}
          </h1>
          <p className="onb-sub onb-in" style={{ "--d": 2 } as React.CSSProperties}>
            {sousTitre ??
              "Trouvez votre parcelle : TERRA vous dit quelles cultures associer, ce que vous pouvez y gagner (estimation) et comment les semer."}
          </p>

          <form
            className="onb-form onb-in"
            style={{ "--d": 3 } as React.CSSProperties}
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="onb-field">
              <Search size={18} className="onb-field-ico" aria-hidden="true" />
              <input
                autoFocus
                type="text"
                enterKeyHint="search"
                autoComplete="off"
                spellCheck={false}
                aria-label="Adresse, commune ou coordonnées GPS de votre champ"
                role="combobox"
                aria-expanded={showList}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
                placeholder={v1 ? "Commune, adresse ou GPS" : "Commune, adresse ou coordonnées GPS"}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setOpen(true);
                }}
                onFocus={() => setOpen(true)}
                onBlur={() => window.setTimeout(() => setOpen(false), 120)}
                onKeyDown={onKeyDown}
              />
              {loading && <Loader2 size={18} className="spin onb-field-load" role="status" aria-label="Recherche en cours" />}
              {showList && (
                <ul className="onb-list" id={listId} role="listbox">
                  {results.map((r, i) => (
                    <li
                      key={`${r.lon},${r.lat},${i}`}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === active}
                      className={i === active ? "onb-opt is-active" : "onb-opt"}
                      onMouseEnter={() => setActive(i)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        pick(r);
                      }}
                    >
                      <MapPin size={16} aria-hidden="true" />
                      <span>
                        <strong>{r.label}</strong>
                        {r.context && <small>{r.context}</small>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button className="onb-cta" type="submit" disabled={query.trim().length < 3}>
              Trouver mon champ <ArrowRight size={18} aria-hidden="true" />
            </button>
          </form>
          {error && <p className="onb-error" role="status">{error}</p>}

          <div className="onb-links onb-in" style={{ "--d": 4 } as React.CSSProperties}>
            <button type="button" onClick={onDraw}><Pencil size={15} aria-hidden="true" /> Tracer mon champ sur la carte</button>
            <button type="button" onClick={onExplore}><MapIcon size={15} aria-hidden="true" /> Explorer la carte</button>
          </div>

          <ol className="onb-steps onb-in" style={{ "--d": 5 } as React.CSSProperties} aria-label="Comment ça marche">
            {etapes.map((s, i) => (
              <li key={s}>
                <span className="onb-step-num">{i + 1}</span>
                <span>{s}</span>
              </li>
            ))}
          </ol>

          <details className="onb-sources onb-in" style={{ "--d": 6 } as React.CSSProperties}>
            <summary>D'où viennent les données&nbsp;?</summary>
            <dl>
              <div><dt>Parcelles</dt><dd>RPG (IGN)</dd></div>
              <div><dt>Sols</dt><dd>SoilGrids (ISRIC)</dd></div>
              <div><dt>Climat</dt><dd>Open-Meteo et DRIAS</dd></div>
              <div><dt>Aides</dt><dd>Notices telepac 2025</dd></div>
            </dl>
          </details>
        </main>
      </div>

      <aside className="onb-visual" aria-hidden="true">
        {v1 ? (
          <img
            src={`${import.meta.env.BASE_URL}images/terra-bandes-1440.jpg`}
            srcSet={`${import.meta.env.BASE_URL}images/terra-bandes-960.jpg 960w, ${import.meta.env.BASE_URL}images/terra-bandes-1440.jpg 1440w, ${import.meta.env.BASE_URL}images/terra-bandes-1920.jpg 1920w`}
            sizes="(max-width: 900px) 100vw, 55vw"
            alt=""
            fetchPriority="high"
          />
        ) : (
          <img src={`${import.meta.env.BASE_URL}images/terra-champs.jpg`} alt="" fetchPriority="high" />
        )}
        {v1 && (
          <small className="onb-credit">Photo : Konstantin Zhdanov, CC BY-SA 4.0, Wikimedia Commons</small>
        )}
        <div className="onb-glass">
          <span className="onb-glass-kicker">{v1 ? "Exemple de culture mixte" : "Exemple de résultat"}</span>
          <strong className="onb-glass-title">Blé tendre + Pois protéagineux</strong>
          <div className="onb-glass-row">
            <span className="onb-chip">LER estimé 1,15 à 1,28 (rendement combiné)</span>
            <span className="onb-chip is-wheat">Aide couplée possible sous conditions</span>
          </div>
        </div>
      </aside>
    </div>
  );
}
