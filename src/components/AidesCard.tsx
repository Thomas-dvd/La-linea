/**
 * Aides publiques pour l'association retenue (écorégime, aides couplées, bio, montagne), estimées sur
 * la surface en terres arables saisie.
 */
import { useMemo, useState } from "react";
import { ExternalLink, Euro, Landmark, ListChecks } from "lucide-react";
import type { AssociationRecommendation } from "../../Recommendation";
import { AIDES_ANNEE_MONTANTS, AIDES_CAMPAGNE, computeAides, type Eligibilite } from "../lib/aides";
import { fmt } from "../lib/geo";

const ELIGIBILITE_LABEL: Record<Eligibilite, string> = {
  oui: "Éligible",
  possible: "Possible",
  non: "Non éligible",
};

interface AidesCardProps {
  assoc: AssociationRecommendation;
  parcelHa: number;
}

export default function AidesCard({ assoc, parcelHa }: Readonly<AidesCardProps>) {
  // Vide par défaut : sans la surface de l'exploitation, les points d'écorégime ne sont qu'une hypothèse
  const [terresArables, setTerresArables] = useState<string>("");
  const [bio, setBio] = useState(false);
  const [montagne, setMontagne] = useState(false);

  const ta = Number(terresArables.replace(",", "."));
  const saisie = terresArables.trim() !== "" && Number.isFinite(ta) && ta > 0;
  const res = useMemo(
    () =>
      computeAides(assoc, parcelHa, {
        terresArablesHa: saisie ? ta : parcelHa,
        surfaceExploitationConnue: saisie,
        bio,
        montagne,
      }),
    [assoc, parcelHa, ta, saisie, bio, montagne],
  );

  return (
    <section className="block-card aides-card" aria-label="Aides publiques pour la culture mixte">
      <div className="reco-head">
        <div>
          <h2 className="reco-title">
            <Landmark size={18} /> Vos aides pour cette culture mixte
          </h2>
          <p className="reco-sub">
            {assoc.name} · {res.typeMelange}. Aides de la PAC (Union européenne) et de l'État ou de la
            Région mobilisables pour cette culture mixte, campagne {AIDES_CAMPAGNE}.
          </p>
        </div>
      </div>

      <div className="aides-inputs">
        <label className="aides-field">
          <span>Terres arables de l'exploitation (ha)</span>
          <input
            type="text"
            inputMode="decimal"
            value={terresArables}
            placeholder="à saisir pour calculer les points"
            onChange={(e) => setTerresArables(e.target.value)}
          />
        </label>
        <label className="aides-check">
          <input type="checkbox" checked={bio} onChange={(e) => setBio(e.target.checked)} />
          <span>Agriculture biologique</span>
        </label>
        <label className="aides-check">
          <input type="checkbox" checked={montagne} onChange={(e) => setMontagne(e.target.checked)} />
          <span>Zone de montagne</span>
        </label>
      </div>

      <div className="aides-summary">
        <div>
          <small>Code de déclaration proposé</small>
          <strong>{res.codeTelepac ? res.codeTelepac.code : "Culture principale"}</strong>
          <span>{res.codeTelepac?.libelle ?? res.sansCode}</span>
        </div>
        <div>
          <small>Écorégime · {res.ecoRegime.categorie}</small>
          <strong>
            {res.ecoRegime.points} point{res.ecoRegime.points > 1 ? "s" : ""}
          </strong>
          <span>
            {res.ecoRegime.surfaceConnue
              ? `${fmt(res.ecoRegime.partTerresArables * 100, 1)} % des terres arables`
              : "Si cette parcelle était toute votre surface (saisissez les terres arables de l'exploitation)"}{" "}
            · {res.ecoRegime.bareme} · il faut 4 points pour le niveau de base, 5 pour le supérieur
          </span>
        </div>
      </div>

      <div className="aides-list">
        {res.aides.map((a) => (
          <article key={a.id} className="aide-item">
            <div className="aide-head">
              <div>
                <strong>{a.titre}</strong>
                <small>{a.financeur}</small>
              </div>
              <span className={`aide-pill aide-${a.eligibilite}`}>{ELIGIBILITE_LABEL[a.eligibilite]}</span>
            </div>
            <p className="aide-text">{a.pourquoi}</p>
            {a.montant && (
              <p className="aide-montant">
                <Euro size={13} /> {a.montant}
                {a.estimationEur != null && (
                  <>
                    {" "}
                    · <b>≈ {Math.round(a.estimationEur).toLocaleString("fr-FR")} €/an</b> {a.estimationLabel}
                  </>
                )}
              </p>
            )}
            <ul className="aide-conditions">
              {a.conditions.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <p className="aide-demarche">
              <b>Démarche :</b> {a.demarche}{" "}
              <a href={a.source.url} target="_blank" rel="noreferrer">
                {a.source.label} <ExternalLink size={11} />
              </a>
            </p>
          </article>
        ))}
      </div>

      <div className="aides-steps">
        <h3 className="reco-section-title">
          <ListChecks size={16} /> <span>Étapes pour en bénéficier</span>
        </h3>
        <ol>
          {res.demarches.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ol>
        <p className="aides-note">
          Montants indicatifs ({AIDES_ANNEE_MONTANTS}), fixés chaque année par arrêté : à confirmer sur{" "}
          <a href="https://telepac.agriculture.gouv.fr" target="_blank" rel="noreferrer">
            telepac
          </a>{" "}
          ou auprès de votre DDT(M) avant toute décision.
        </p>
      </div>
    </section>
  );
}
