/**
 * Étape « Fiche » du parcours : la fiche A4 du conseiller (semences, calendrier, questions
 * pour la coopérative, vigilance), imprimable telle quelle.
 */
import { useMemo } from "react";
import type { AssociationRecommendation, ParcelProfile } from "../../../Recommendation";
import type { ficheAssociation } from "../../lib/implantation";
import { etapesSaison, moisLabel } from "../../lib/suivi";
import { seul } from "../../lib/secheresse";
import { euros, nf } from "./outils";

/* ------------------------------------------------------------------ */
/* La fiche A4 du conseiller, imprimable telle quelle                  */
/* ------------------------------------------------------------------ */

export default function FicheA4({
  assoc,
  profile,
  parcelHa,
  commune,
  parcelleId,
  niveau,
  gainHa,
  reference,
  questions,
  vigilance,
  rows,
  totalKg,
}: Readonly<{
  assoc: AssociationRecommendation;
  profile: ParcelProfile | null;
  parcelHa: number;
  commune: string | null;
  parcelleId: string;
  niveau: string;
  gainHa: number | null;
  reference: string;
  questions: { question: string; aide: string }[];
  vigilance: string[];
  rows: ReturnType<typeof ficheAssociation>["rows"];
  totalKg: number;
}>) {
  const etapes = useMemo(
    () => etapesSaison(assoc, parcelHa, profile, new Date().getMonth() + 1).filter((e) => !e.saisie),
    [assoc, parcelHa, profile],
  );
  const date = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  return (
    <article className="pc-a4" aria-label="Fiche imprimable">
      <header className="pc-a4-head">
        <div>
          <span className="pc-a4-brand">TERRA</span>
          <span className="pc-a4-type">Fiche culture mixte</span>
        </div>
        <div className="pc-a4-meta">
          {commune ?? "Parcelle"} · {nf(parcelHa, 2)} ha
          <br />
          Parcelle {parcelleId} · {date}
        </div>
      </header>

      <section className="pc-a4-lead">
        <h2>{assoc.name}</h2>
        <p>
          <b>{niveau}</b>
          {gainHa != null && (
            <>
              {" "}
              · marge estimée {euros(gainHa)}/ha/an par rapport à {reference} {seul(reference)}, soit environ {euros(gainHa * parcelHa)}/an sur la parcelle (prix et année de référence)
            </>
          )}
        </p>
      </section>

      <section>
        <h3>Semences à commander</h3>
        <table className="pc-a4-table">
          <thead>
            <tr>
              <th scope="col">Espèce</th>
              <th scope="col">Semis</th>
              <th scope="col">Dose</th>
              <th scope="col">Pour la parcelle</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <span className="pc-a4-dot" style={{ background: r.color }} aria-hidden="true" />
                  {r.name}
                </td>
                <td>{moisLabel(r.semis)}</td>
                <td>{r.dose}</td>
                <td>{r.quantite}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {totalKg > 0 && <p className="pc-a4-note">Total : {nf(totalKg)} kg de semences.</p>}
      </section>

      <section>
        <h3>Le calendrier</h3>
        <ol className="pc-a4-steps">
          {etapes.map((e) => (
            <li key={e.id}>
              <b>{moisLabel(e.mois)}</b> {e.titre}
            </li>
          ))}
        </ol>
      </section>

      <div className="pc-a4-cols">
        <section>
          <h3>À vérifier avec la coopérative</h3>
          <ul className="pc-a4-checks">
            {questions.map((q) => (
              <li key={q.question}>
                <span aria-hidden="true" />
                {q.question}
              </li>
            ))}
          </ul>
        </section>
        {vigilance.length > 0 && (
          <section>
            <h3>Points de vigilance</h3>
            <ul className="pc-a4-list">
              {vigilance.slice(0, 3).map((v) => (
                <li key={v}>{v}</li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <footer className="pc-a4-foot">
        <div>
          Agriculteur
          <span />
        </div>
        <div>
          Conseiller
          <span />
        </div>
        <p>
          Estimations TERRA à partir des données publiques de la parcelle (sol, climat, rendements régionaux). À
          confirmer avec votre conseiller.
        </p>
      </footer>
    </article>
  );
}
