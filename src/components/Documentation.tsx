import DocumentationCard from "./DocumentationCard";
import { DOC_SECTIONS } from "../lib/docSections";

/**
 * Tout ce qui touche au dossier scientifique (texte Markdown, mise en forme) dans un fichier à part,
 * chargé par App.tsx seulement quand la Documentation est ouverte. `activeId` nul : première section.
 */

function sectionActive(activeId: string | null) {
  return DOC_SECTIONS.find((s) => s.id === activeId) ?? DOC_SECTIONS[0];
}

/** Sous-menu de la barre latérale : une entrée par section */
export function DocumentationNav({ activeId, onSelect }: Readonly<{ activeId: string | null; onSelect: (id: string) => void }>) {
  const courant = activeId ?? DOC_SECTIONS[0]?.id ?? "sec-1";
  return (
    <div className="sb-sub">
      {DOC_SECTIONS.map((sec) => (
        <button
          key={sec.id}
          type="button"
          className={`sb-subitem ${courant === sec.id ? "is-active" : ""}`}
          onClick={() => onSelect(sec.id)}
        >
          {sec.shortLabel}
        </button>
      ))}
    </div>
  );
}

/** Section choisie */
export function DocumentationSection({ activeId }: Readonly<{ activeId: string | null }>) {
  return <DocumentationCard section={sectionActive(activeId)} />;
}

/** Toutes les sections à la suite */
export function DocumentationComplete() {
  return (
    <>
      {DOC_SECTIONS.map((sec) => (
        <DocumentationCard key={sec.id} section={sec} />
      ))}
    </>
  );
}
