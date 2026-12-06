/**
 * Partie centrale de la version complète et agriculteur : titre de la page, menu de l'association
 * retenue, puis la page active (ou les premiers pas tant qu'aucune parcelle n'est choisie).
 */
import type { ComponentProps, ReactNode } from "react";
import type { AssociationRecommendation, RecommendationResult } from "../../../Recommendation";
import type { RpgFeature } from "../../lib/data/rpg";
import GettingStarted from "../GettingStarted";
import MenuAssociation from "../MenuAssociation";
import type { LeftPanel } from "./contexteApp";

/** Pages où le menu de l'association n'apparaît pas dans l'en-tête */
const PAGES_SANS_MENU: LeftPanel[] = ["doc", "info", "reco"];

interface ProprietesContenuPrincipal {
  titre: string;
  activeParcel: RpgFeature | null;
  chosenAssoc: AssociationRecommendation | null;
  activePanel: LeftPanel;
  recommendation: RecommendationResult | null;
  choisir: (a: AssociationRecommendation) => void;
  gettingStartedSteps: ComponentProps<typeof GettingStarted>["steps"];
  /** Page active, rendue seulement quand elle est affichée */
  rendreContenu: () => ReactNode;
}

export default function ContenuPrincipal({
  titre,
  activeParcel,
  chosenAssoc,
  activePanel,
  recommendation,
  choisir,
  gettingStartedSteps,
  rendreContenu,
}: Readonly<ProprietesContenuPrincipal>) {
  return (
    <main className="app-main">
      <header className="main-head">
        <div className="main-head-text">
          <h1 className="main-title">{titre}</h1>
        </div>
        <div className="main-head-actions">
          {activeParcel && chosenAssoc && !PAGES_SANS_MENU.includes(activePanel) && (
            <MenuAssociation
              choisie={chosenAssoc}
              associations={recommendation?.top_associations ?? []}
              onChoisir={choisir}
            />
          )}
        </div>
      </header>

      <div className="left-content">
        {!activeParcel && activePanel !== "doc" ? (
          <GettingStarted steps={gettingStartedSteps} />
        ) : (
          <>
              {rendreContenu()}
          </>
        )}
      </div>
    </main>
  );
}
