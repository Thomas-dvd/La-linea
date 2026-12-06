/**
 * Choix de l'association dans l'en-tête de la version complète : un bouton (l'association retenue) et le
 * menu des associations recommandées.
 *
 * Le menu s'ouvre au survol, avec un court délai à la fermeture pour laisser la souris passer du bouton
 * au menu, et au clic. Au clavier : flèches, Début et Fin parcourent le menu, Échap le referme et rend le
 * focus au bouton ; quitter le menu avec Tab le referme aussi.
 */
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { ChevronDown, Sprout } from "lucide-react";
import type { AssociationRecommendation } from "../../Recommendation";
import { deplacerFocus, itemsDuMenu } from "./menuDeroulant";

/** Délai avant fermeture quand la souris quitte le bouton ou le menu */
const DELAI_FERMETURE_MS = 280;
/** Associations montrées avant « Afficher plus » */
const NB_REPLIE = 3;

interface MenuAssociationProps {
  choisie: AssociationRecommendation;
  /** Associations recommandées, de la meilleure à la moins bonne (peut être vide) */
  associations: AssociationRecommendation[];
  onChoisir: (a: AssociationRecommendation) => void;
}

export default function MenuAssociation({ choisie, associations, onChoisir }: Readonly<MenuAssociationProps>) {
  const [ouvert, setOuvert] = useState(false);
  const [deplie, setDeplie] = useState(false);
  const minuterie = useRef<number | null>(null);
  const boutonRef = useRef<HTMLButtonElement | null>(null);
  /** Conteneur du bouton et du menu : sert à retrouver les entrées et à détecter la sortie du focus */
  const conteneurRef = useRef<HTMLDivElement | null>(null);
  const avecMenu = associations.length > 0;

  const annulerFermeture = () => {
    if (minuterie.current) window.clearTimeout(minuterie.current);
    minuterie.current = null;
  };
  useEffect(() => annulerFermeture, []);

  const ouvrir = () => {
    annulerFermeture();
    setOuvert(true);
  };
  const fermer = () => {
    annulerFermeture();
    setOuvert(false);
    setDeplie(false);
  };
  const fermerApresDelai = () => {
    annulerFermeture();
    minuterie.current = window.setTimeout(fermer, DELAI_FERMETURE_MS);
  };
  /** Referme et rend le focus au bouton, pour que le clavier ne se perde pas sur la page */
  const fermerVersBouton = () => {
    fermer();
    boutonRef.current?.focus();
  };

  /** Clavier sur le bouton et dans le menu (éléments interactifs, pas sur le conteneur) */
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!avecMenu) return;
    if (e.key === "Escape") {
      if (!ouvert) return;
      e.preventDefault();
      // l'assistant se ferme aussi à Échap : seul le menu doit se fermer ici
      e.stopPropagation();
      fermerVersBouton();
      return;
    }
    // Ouvrir avant de déplacer le focus : une entrée encore masquée ne peut pas le recevoir
    if (!ouvert && (e.key === "ArrowDown" || e.key === "ArrowUp")) flushSync(ouvrir);
    if (conteneurRef.current) deplacerFocus(e, itemsDuMenu(conteneurRef.current));
  };

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) fermer();
  };

  return (
    <div
      ref={conteneurRef}
      className={`main-assoc-wrap ${ouvert ? "is-open" : ""}`}
      onMouseEnter={ouvrir}
      onMouseLeave={fermerApresDelai}
      onBlur={onBlur}
    >
      <button
        ref={boutonRef}
        type="button"
        className="main-assoc"
        onClick={() => (ouvert ? fermer() : ouvrir())}
        onKeyDown={onKeyDown}
        aria-haspopup={avecMenu ? "menu" : undefined}
        aria-expanded={avecMenu ? ouvert : undefined}
      >
        <Sprout size={15} />
        <span>{choisie.name}</span>
        {avecMenu && <ChevronDown size={14} className="main-assoc-chevron" aria-hidden="true" />}
      </button>
      {avecMenu && (
        <div
          className="main-assoc-menu"
          role="menu"
          aria-label="Recommandations de cultures mixtes"
          tabIndex={-1}
          onKeyDown={onKeyDown}
        >
          <span className="main-assoc-menu-head">Cultures mixtes recommandées</span>
          {(deplie ? associations : associations.slice(0, NB_REPLIE)).map((a) => (
            <button
              key={a.id}
              type="button"
              role="menuitem"
              className={`main-assoc-menu-item ${a.id === choisie.id ? "is-active" : ""}`}
              onClick={() => {
                onChoisir(a);
                fermerVersBouton();
              }}
            >
              <strong>{a.name}</strong>
              <small>{Math.round(a.score)} %</small>
            </button>
          ))}
          {associations.length > NB_REPLIE && (
            <button
              type="button"
              role="menuitem"
              className="main-assoc-menu-more"
              aria-expanded={deplie}
              onClick={() => setDeplie((v) => !v)}
            >
              {deplie ? "Afficher moins" : "Afficher plus"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
