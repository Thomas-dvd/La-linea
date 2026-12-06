/**
 * Barre latérale de la version complète et de la version agriculteur : logos, parcelle affichée
 * (avec le menu des parcelles sauvegardées), menu des pages, assistant et rapport PDF.
 * Repliée, elle s'ouvre au survol du bord gauche ou se ré-ancre par son bouton.
 */
import { type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ChevronDown, FileDown, Loader2, MapPin, MessageSquareText, PanelLeftClose, PanelLeftOpen, X, type LucideIcon } from "lucide-react";
import type { RpgFeature } from "../../lib/data/rpg";
import type { SavedParcel } from "../SavedParcelsCard";
import { askAssistant } from "../Assistant";
import type { useMenuDeroulant } from "../menuDeroulant";
import type { LeftPanel } from "./contexteApp";
import terraLogo from "../../assets/logos/terra-logo-horizontal.svg";
import byLaLineaLogo from "../../assets/logos/by-la-linea-logo.svg";

/** Groupe du menu latéral : sections et pages */
export type NavGroup = { label: string; collapsible?: boolean; items: { id: LeftPanel; label: string; icon: LucideIcon }[] };

/** Libellé du bouton PDF selon l'état de l'export. */
function libelleBoutonPdf(enCours: boolean, echec: unknown): string {
  if (enCours) return "Préparation…";
  return echec ? "Échec du PDF, réessayer" : "Télécharger le PDF";
}

interface ProprietesParcelleBarre {
  activeParcel: RpgFeature | null;
  savedParcels: SavedParcel[];
  menuParcelles: ReturnType<typeof useMenuDeroulant>;
  parcelTitle: string;
  parcelSub: string;
  openLeftPanel: (panel: LeftPanel) => void;
  focusSearch: () => void;
  handleSelectSaved: (item: SavedParcel) => void;
  handleRemoveSaved: (id: string) => void;
}

/** Parcelle affichée ; au survol ou au clic, le menu des parcelles sauvegardées */
function ParcelleBarre({
  activeParcel,
  savedParcels,
  menuParcelles,
  parcelTitle,
  parcelSub,
  openLeftPanel,
  focusSearch,
  handleSelectSaved,
  handleRemoveSaved,
}: Readonly<ProprietesParcelleBarre>) {
  return (
    <div className="sb-parcel-wrap" {...(savedParcels.length > 0 ? menuParcelles.conteneur : {})}>
      <button
        type="button"
        className={`sb-parcel ${activeParcel ? "" : "is-empty"}`}
        onClick={(e) => {
          if (savedParcels.length > 0) menuParcelles.ouvrirAuClic(e);
          if (activeParcel) openLeftPanel("info");
          else focusSearch();
        }}
        title={activeParcel ? `${parcelTitle} · ${parcelSub}` : "Aucune parcelle"}
        aria-haspopup={savedParcels.length > 0 ? "menu" : undefined}
        aria-expanded={savedParcels.length > 0 ? menuParcelles.ouvert : undefined}
      >
        <span className="sb-parcel-icon" aria-hidden="true">
          <MapPin size={15} />
        </span>
        <span className="sb-parcel-text">
          <strong>{activeParcel ? parcelTitle : "Aucune parcelle"}</strong>
          <small>{activeParcel ? parcelSub : "Cherchez ou cliquez sur la carte"}</small>
        </span>
        {savedParcels.length > 0 && (
          <ChevronDown size={14} className="sb-parcel-chevron" aria-hidden="true" />
        )}
      </button>

      {savedParcels.length > 0 && (
        <div className="sb-parcel-menu" role="menu" aria-label="Parcelles sauvegardées">
          <span className="sb-parcel-menu-head">Parcelles sauvegardées</span>
          {savedParcels.map((item) => {
            const isActive = activeParcel && String(activeParcel.properties.id_parcel) === item.id;
            return (
              <div key={item.id} className={`sb-parcel-menu-row ${isActive ? "is-active" : ""}`}>
                <button
                  type="button"
                  className="sb-parcel-menu-item"
                  role="menuitem"
                  aria-current={isActive ? "true" : undefined}
                  onClick={() => {
                    handleSelectSaved(item);
                    menuParcelles.fermer();
                  }}
                >
                  <strong>{item.label}</strong>
                  <small>{item.surfaceHa.toFixed(2).replace(".", ",")} ha</small>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="sb-parcel-menu-remove"
                  onClick={() => handleRemoveSaved(item.id)}
                  aria-label={`Supprimer ${item.label}`}
                  title="Supprimer"
                >
                  <X size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ProprietesNavBarre {
  nav: NavGroup[];
  moreOpen: boolean;
  setMoreOpen: Dispatch<SetStateAction<boolean>>;
  activePanel: LeftPanel;
  isDisabled: (id: LeftPanel) => boolean;
  calculating: boolean;
  openLeftPanel: (panel: LeftPanel) => void;
  /** Sommaire de la documentation, affiché sous son entrée quand elle est ouverte */
  navDocumentation: ReactNode;
}

/** Menu des pages, par groupe ; un groupe repliable s'ouvre aussi quand il contient la page active */
function NavBarre({ nav, moreOpen, setMoreOpen, activePanel, isDisabled, calculating, openLeftPanel, navDocumentation }: Readonly<ProprietesNavBarre>) {
  return (
    <nav className="sb-nav">
      {nav.map((group) => {
        const showItems = !group.collapsible || moreOpen || group.items.some((i) => i.id === activePanel);
        return (
        <div className="sb-group" key={group.label}>
          {group.collapsible ? (
            <button
              type="button"
              className={`sb-group-label sb-group-toggle ${showItems ? "is-open" : ""}`}
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={showItems}
            >
              {group.label}
              <ChevronDown size={13} />
            </button>
          ) : (
            <span className="sb-group-label">{group.label}</span>
          )}
          {showItems && group.items.map((item) => {
            const Icon = item.icon;
            const disabled = isDisabled(item.id);
            const active = activePanel === item.id;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  className={`sb-item ${active ? "is-active" : ""}`}
                  onClick={() => openLeftPanel(item.id)}
                  disabled={disabled}
                  aria-current={active ? "page" : undefined}
                  title={item.label}
                >
                  {calculating && active ? <Loader2 size={16} className="spin" /> : <Icon size={16} />}
                  <span>{item.label}</span>
                </button>
                {item.id === "doc" && active && navDocumentation}
              </div>
            );
          })}
        </div>
        );
      })}
    </nav>
  );
}

interface ProprietesPiedBarre {
  montrerPdf: boolean;
  dataReady: boolean;
  exportingPdf: boolean;
  pdfError: boolean;
  exporter: () => void;
}

/** Pied de la barre : assistant et rapport PDF */
function PiedBarre({ montrerPdf, dataReady, exportingPdf, pdfError, exporter }: Readonly<ProprietesPiedBarre>) {
  return (
    <div className="sb-foot">
      <button
        type="button"
        className="sb-item sb-assistant"
        onClick={() => askAssistant("")}
        title="Poser une question sur la parcelle"
      >
        <MessageSquareText size={16} />
        <span>Assistant</span>
      </button>
      {montrerPdf && (
      <button
        type="button"
        className="sb-pdf"
        onClick={exporter}
        disabled={!dataReady || exportingPdf}
        title={pdfError ? "Le rapport n'a pas pu être créé. Cliquez pour réessayer." : "Télécharger le rapport PDF"}
      >
        {exportingPdf ? <Loader2 size={16} className="spin" /> : <FileDown size={16} />}
        <span aria-live="polite">
          {libelleBoutonPdf(exportingPdf, pdfError)}
        </span>
      </button>
      )}
    </div>
  );
}

export interface ProprietesBarreLaterale
  extends ProprietesParcelleBarre,
    ProprietesNavBarre,
    Omit<ProprietesPiedBarre, "montrerPdf"> {
  v1: boolean;
  menuReduit: boolean;
  navOpen: boolean;
  setNavOpen: Dispatch<SetStateAction<boolean>>;
  navPeek: boolean;
  setNavPeek: Dispatch<SetStateAction<boolean>>;
}

export default function BarreLaterale(p: Readonly<ProprietesBarreLaterale>) {
  const { v1, menuReduit, navOpen, setNavOpen, navPeek, setNavPeek, activeParcel, savedParcels } = p;
  const montrerParcelle = !v1 || Boolean(activeParcel) || savedParcels.length > 0;
  const libelleToggle = navOpen ? "Replier le menu" : "Épingler le menu";
  return (
    <>
      {menuReduit && (
        <>
          <div
            className="sb-edge-trigger"
            onMouseEnter={() => setNavPeek(true)}
            aria-hidden="true"
          />
          {!navPeek && (
            <button
              type="button"
              className="sb-reopen-btn"
              onClick={() => {
                setNavOpen(true);
                setNavPeek(false);
              }}
              title="Ré-ancrer le menu"
              aria-label="Ré-ancrer le menu"
            >
              <PanelLeftOpen size={16} />
            </button>
          )}
        </>
      )}
      <aside
        className={`app-sidebar ${!navOpen && navPeek ? "is-peek" : ""}`}
        aria-label="Navigation"
        onMouseLeave={() => setNavPeek(false)}
      >
        <div className="sb-brand">
          <div className="sb-brand-row">
            <div className="sb-logos">
              <img src={terraLogo} alt="Terra" className="sb-logo-terra" />
              <a
                href="https://vca.euratechnologies.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="sb-logo-linea-link"
                title="Vibe Coding Arena II, EuraTechnologies Lille"
              >
                <img src={byLaLineaLogo} alt="by La Linea" className="sb-logo-linea" />
              </a>
            </div>
            <button
              type="button"
              className="sb-toggle"
              onClick={() => {
                setNavOpen((v) => !v);
                setNavPeek(false);
              }}
              title={libelleToggle}
              aria-label={libelleToggle}
              aria-expanded={navOpen}
            >
              {navOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
            </button>
          </div>
        </div>

        {montrerParcelle && <ParcelleBarre {...p} />}

        <NavBarre {...p} />

        <PiedBarre {...p} montrerPdf={!v1 || Boolean(activeParcel)} />
      </aside>
    </>
  );
}
