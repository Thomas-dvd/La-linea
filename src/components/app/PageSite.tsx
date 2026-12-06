/**
 * Page principale du second site (versions fiche, V4 et V5 à V10) : accueil sans champ, analyse en cours,
 * absence d'association, puis la fiche et son détail. Fonctions de rendu à conditions successives,
 * appelées par App à l'endroit exact où la page s'affiche.
 */
import type { ReactNode } from "react";
import { ArrowRight, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import FicheCard from "../FicheCard";
import type { AssociationRecommendation, RecommendationResult } from "../../../Recommendation";
import type { RpgFeature } from "../../lib/data/rpg";
import type { Suivi } from "../../lib/suivi";
import { rendreSuivi } from "./SuiviPanneau";
import type { ContexteApp, LeftPanel } from "./contexteApp";

/** Parcelle pour laquelle le moteur ne retient aucune association */
export function AucuneAssociation({ suite = "" }: { suite?: string }) {
  return (
    <div className="s2-loading">
      <h2>Aucune culture mixte adaptée à ce champ</h2>
      <p>
        Le sol ou le climat de cette parcelle ne convient à aucune des associations connues de TERRA.{suite}
      </p>
    </div>
  );
}

/** Analyse du champ en cours (profil puis associations) */
function Analyse({ texte }: { texte: string }) {
  return (
    <div className="s2-loading">
      <Loader2 size={22} className="spin" />
      <h2>Analyse de votre champ…</h2>
      <p>{texte}</p>
    </div>
  );
}

/** Trois étapes pour commencer, la dernière propre à chaque version */
function Etapes({ derniere }: { derniere: ReactNode }) {
  return (
    <ol className="s2-steps">
      <li>
        <span>
          <strong>Cherchez votre commune</strong> dans la barre du haut.
        </span>
      </li>
      <li>
        <span>
          <strong>Cliquez sur votre champ</strong> sur la carte, ou tracez-le avec le crayon.
        </span>
      </li>
      <li>
        <span>{derniere}</span>
      </li>
    </ol>
  );
}

/** Champs dont la saison est suivie, pour y revenir depuis l'accueil */
function ChampsSuivis({ champs, ouvrir }: { champs: Suivi[]; ouvrir: (sv: Suivi) => void }) {
  return (
    <div className="v4-followed">
      <h2>Vos champs suivis</h2>
      {champs.map((sv) => {
        const faites = Object.keys(sv.faites).length;
        return (
          <button key={sv.parcel.id} type="button" className="v4-followed-item" onClick={() => ouvrir(sv)}>
            <span>
              <strong>{sv.assocName}</strong>
              <small>
                {sv.parcel.surfaceHa.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} ha ·{" "}
                {faites} étape{faites > 1 ? "s" : ""} faite
                {faites > 1 ? "s" : ""}
              </small>
            </span>
            <ChevronRight size={18} />
          </button>
        );
      })}
    </div>
  );
}

export type OngletDetail = "sol" | "cultures" | "semis" | "argent" | "sources";
export type OngletV4 = "diagnostic" | "suivi";

export interface ProprietesPageV4 {
  ctx: ContexteApp;
  champsSuivis: Suivi[];
  ouvrirSuivi: (sv: Suivi) => void;
  v4Tab: OngletV4;
  setV4Tab: (t: OngletV4) => void;
  detailTab: OngletDetail | null;
  setDetailTab: (t: OngletDetail | null) => void;
  detailTabs: { id: OngletDetail; label: string; panels: LeftPanel[] }[];
  ouvrirDetail: (tab: OngletDetail) => void;
  pageToTab: (page: LeftPanel) => OngletDetail;
  detailContent: (id: LeftPanel) => ReactNode;
}

/** Bandeau sous la fiche : suivi en cours sur ce champ, ou invitation à se lancer */
function Lancement({ ctx, setV4Tab }: { ctx: ContexteApp; setV4Tab: (t: OngletV4) => void }) {
  return (
    <div className="v4-launch">
      {ctx.suiviCourant ? (
        <>
          <div>
            <strong>Suivi en cours sur ce champ</strong>
            <span>{ctx.suiviCourant.assocName}</span>
          </div>
          <button type="button" className="v4-cta" onClick={() => setV4Tab("suivi")}>
            Voir ma saison <ArrowRight size={18} />
          </button>
        </>
      ) : (
        <>
          <div>
            <strong>Prêt à essayer&nbsp;?</strong>
            <span>TERRA vous dit quoi faire et quand, toute la saison.</span>
          </div>
          <button type="button" className="v4-cta" onClick={ctx.seLancer}>
            Je me lance sur ce champ <ArrowRight size={18} />
          </button>
        </>
      )}
    </div>
  );
}

/** Onglet Diagnostic de la V4 : fiche, lancement du suivi et onglets de détail */
function diagnosticV4(
  p: ProprietesPageV4,
  parcel: RpgFeature,
  recommendation: RecommendationResult,
  assoc: AssociationRecommendation,
) {
  const { ctx, detailTab, setDetailTab, detailTabs } = p;
  return (
    <>
      <FicheCard
        key={`${parcel.properties.id_parcel}-${assoc.id}`}
        kicker="Votre culture mixte"
        assoc={assoc}
        alternatives={recommendation.top_associations.slice(0, 3)}
        profile={ctx.profile}
        parcelHa={ctx.parcelHa}
        terresArablesHa={Math.max(ctx.savedHa, ctx.parcelHa)}
        commune={ctx.commune}
        cultureActuelle={ctx.parcelTitle}
        onChoose={ctx.choisir}
        onOpen={(page) => p.ouvrirDetail(p.pageToTab(page))}
        onExport={ctx.exporter}
        exporting={ctx.exportingPdf}
        exportReady={ctx.dataReady}
        hideMore
      />

      {Lancement({ ctx, setV4Tab: p.setV4Tab })}

      <section className="v4-detail" id="v4-detail" aria-label="Détail">
        <h3>Pour aller plus loin</h3>
        <div className="v4-detail-tabs">
          {detailTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-expanded={detailTab === t.id}
              className={detailTab === t.id ? "is-on" : ""}
              onClick={() => setDetailTab(detailTab === t.id ? null : t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {detailTab && (
          <div className="v4-detail-body">
            {detailTabs.find((t) => t.id === detailTab)!.panels.map((pg) => (
              <div key={pg}>{p.detailContent(pg)}</div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

/** Page de la V4 (et repli des V5 à V10 tant que l'association n'est pas prête) */
export function rendrePageV4(p: ProprietesPageV4): ReactNode {
  const { ctx, v4Tab, setV4Tab } = p;
  const { activeParcel, recommendation, chosenAssoc, suiviCourant } = ctx;
  if (!activeParcel) {
    return (
      <div className="s2-empty v4-empty">
        <span className="s2-kicker">Diagnostic culture mixte</span>
        <h1>Quelle culture mixte pour votre champ&nbsp;?</h1>
        <p>
          Cliquez sur votre champ : TERRA lit le sol et le climat, vous dit quelles cultures associer, ce que vous pouvez
          y gagner (estimation), puis vous accompagne toute la saison.
        </p>
        {p.champsSuivis.length > 0 && <ChampsSuivis champs={p.champsSuivis} ouvrir={p.ouvrirSuivi} />}
        <Etapes
          derniere={
            <>
              <strong>Lisez votre diagnostic</strong>, puis lancez le suivi de la saison.
            </>
          }
        />
      </div>
    );
  }
  if (recommendation && !recommendation.top_associations.length) {
    return <AucuneAssociation suite=" Essayez un champ voisin." />;
  }
  if (!recommendation || !chosenAssoc) {
    return <Analyse texte="Sol, climat et relief de la parcelle, puis les cultures mixtes adaptées." />;
  }
  return (
    <>
      <div className="v4-tabs" role="tablist" aria-label="Vue">
        <button
          type="button"
          role="tab"
          id="v4-tab-diagnostic"
          aria-selected={v4Tab === "diagnostic"}
          aria-controls="v4-panel"
          className={v4Tab === "diagnostic" ? "is-on" : ""}
          onClick={() => setV4Tab("diagnostic")}
        >
          Diagnostic
        </button>
        <button
          type="button"
          role="tab"
          id="v4-tab-suivi"
          aria-selected={v4Tab === "suivi"}
          aria-controls="v4-panel"
          className={v4Tab === "suivi" ? "is-on" : ""}
          onClick={() => setV4Tab("suivi")}
        >
          Suivi de saison
          {suiviCourant && (
            <>
              <span className="v4-dot" aria-hidden="true" />
              <span className="sr-only"> (en cours)</span>
            </>
          )}
        </button>
      </div>

      <div role="tabpanel" id="v4-panel" aria-labelledby={`v4-tab-${v4Tab}`}>
      {v4Tab === "suivi" ? rendreSuivi(ctx) : diagnosticV4(p, activeParcel, recommendation, chosenAssoc)}
      </div>
    </>
  );
}

export interface ProprietesPageSite {
  ctx: ContexteApp;
  v4: boolean;
  v5: boolean;
  /** Page V4, rendue à la demande */
  pageV4: () => ReactNode;
  /** Parcours V5 à V10, une fois l'association prête */
  parcours: (parcel: RpgFeature, recommendation: RecommendationResult, assoc: AssociationRecommendation) => ReactNode;
  detailsSite: { id: LeftPanel; label: string; desc: string }[];
  activePanel: LeftPanel;
  setActivePanel: (p: LeftPanel) => void;
  openDetail: (id: LeftPanel) => void;
  detailContent: (id: LeftPanel) => ReactNode;
}

/** Fiche du second site suivie des volets « Pour aller plus loin » */
function ficheSite(
  p: ProprietesPageSite,
  parcel: RpgFeature,
  recommendation: RecommendationResult,
  assoc: AssociationRecommendation,
) {
  const { ctx } = p;
  return (
    <>
      <FicheCard
        key={`${parcel.properties.id_parcel}-${assoc.id}`}
        assoc={assoc}
        alternatives={recommendation.top_associations.slice(0, 3)}
        profile={ctx.profile}
        parcelHa={ctx.parcelHa}
        terresArablesHa={Math.max(ctx.savedHa, ctx.parcelHa)}
        commune={ctx.commune}
        cultureActuelle={ctx.parcelTitle}
        onChoose={ctx.choisir}
        onOpen={(page) => p.openDetail(page)}
        onExport={ctx.exporter}
        exporting={ctx.exportingPdf}
        exportReady={ctx.dataReady}
        hideMore
      />
      <section className="s2-details" aria-label="Détail">
        <h3>Pour aller plus loin</h3>
        {p.detailsSite.map((d) => {
          const open = p.activePanel === d.id;
          return (
            <div key={d.id} id={`s2-detail-${d.id}`} className={`s2-detail ${open ? "is-open" : ""}`}>
              <button
                type="button"
                className="s2-detail-head"
                onClick={() => (open ? p.setActivePanel("fiche") : p.openDetail(d.id))}
                aria-expanded={open}
              >
                <span>
                  <strong>{d.label}</strong>
                  <small>{d.desc}</small>
                </span>
                <ChevronDown size={18} />
              </button>
              {open && <div className="s2-detail-body">{p.detailContent(d.id)}</div>}
            </div>
          );
        })}
      </section>
    </>
  );
}

/** Contenu de la zone principale du second site, selon la version et l'état du champ */
export function rendrePageSite(p: ProprietesPageSite): ReactNode {
  const { activeParcel, recommendation, chosenAssoc } = p.ctx;
  if (p.v5) {
    if (!activeParcel || !recommendation || !chosenAssoc) return p.pageV4();
    return p.parcours(activeParcel, recommendation, chosenAssoc);
  }
  if (p.v4) return p.pageV4();
  if (!activeParcel) {
    return (
      <div className="s2-empty">
        <span className="s2-kicker">Culture mixte</span>
        <h1>Cliquez sur votre champ.</h1>
        <p>
          TERRA lit le sol et le climat de la parcelle, puis vous dit quelles cultures associer, ce que vous pouvez
          y gagner (estimation) et comment les semer.
        </p>
        <Etapes
          derniere={
            <>
              <strong>Lisez votre fiche</strong> : verdict, gain, aides, semis.
            </>
          }
        />
      </div>
    );
  }
  if (recommendation && !recommendation.top_associations.length) return <AucuneAssociation />;
  if (!recommendation || !chosenAssoc) {
    return <Analyse texte="Sol, climat et relief de la parcelle, puis les associations adaptées." />;
  }
  return ficheSite(p, activeParcel, recommendation, chosenAssoc);
}
