/**
 * Page « Suivi de saison » : le calendrier du champ suivi, ou l'invitation à lancer le suivi
 * avec l'association retenue. Fonction de rendu appelée par App et par les volets de détail.
 */
import { ArrowRight } from "lucide-react";
import SuiviSaison from "../SuiviSaison";
import type { ContexteApp } from "./contexteApp";

export function rendreSuivi(ctx: ContexteApp) {
  const { activeParcel, recommendation, chosenAssoc, suiviCourant, suiviAssoc, parcelCoords } = ctx;
  if (!activeParcel || !recommendation || !chosenAssoc) return null;
  if (suiviCourant && parcelCoords) {
    return (
      <>
      {!suiviAssoc && (
        <p className="ss-warning" role="status">
          L'association suivie ({suiviCourant.assocName}) n'est plus proposée avec les données actuelles du champ : le
          calendrier ci-dessous suit {chosenAssoc.name}.
        </p>
      )}
      <SuiviSaison
        key={ctx.parcelId}
        suivi={suiviCourant}
        assoc={suiviAssoc ?? chosenAssoc}
        profile={ctx.profile}
        parcelHa={ctx.parcelHa}
        lat={parcelCoords[1]}
        lon={parcelCoords[0]}
        onChange={ctx.changerSuivi}
        onStop={ctx.arreterSuivi}
      />
      </>
    );
  }
  return (
    <div className="v4-start">
      <h2>Suivez votre culture mixte toute la saison</h2>
      <p>
        TERRA vous dit quoi faire et quand sur ce champ : commande des semences, semis, désherbage, récolte et tri,
        avec la météo de la semaine. Vous cochez ce qui est fait, et à la récolte vous comparez votre rendement à la
        prévision.
      </p>
      <button type="button" className="v4-cta" onClick={ctx.seLancer}>
        Je me lance avec {chosenAssoc.name}
        <ArrowRight size={18} />
      </button>
      <small>Sans compte : le suivi reste enregistré dans ce navigateur.</small>
    </div>
  );
}
