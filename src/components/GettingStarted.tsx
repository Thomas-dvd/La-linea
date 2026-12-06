/**
 * Parcours de démarrage affiché tant qu'aucune parcelle n'est choisie.
 */
import { Check } from "lucide-react";
import "./GettingStarted.css";

export interface GettingStartedStep {
  id: string;
  title: string;
  desc: string;
  done: boolean;
  actionLabel?: string;
  onAction?: () => void;
}

interface Props {
  steps: GettingStartedStep[];
}

/** Liste de démarrage : progression du parcours et étape courante mise en avant. */
export default function GettingStarted({ steps }: Readonly<Props>) {
  const total = steps.length;
  const doneCount = steps.filter((s) => s.done).length;
  const current = steps.findIndex((s) => !s.done);
  const pct = total ? Math.round((doneCount / total) * 100) : 0;

  return (
    <section className="gs" aria-labelledby="gs-title">
      <header className="gs-head">
        <h2 id="gs-title" className="gs-title">Votre parcours en {total} étapes</h2>
        <span className="gs-count">{doneCount} sur {total} étapes faites</span>
      </header>
      <div
        className="gs-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={doneCount}
        aria-label="Progression du parcours"
      >
        <span style={{ width: `${pct}%` }} />
      </div>

      <ol className="gs-list">
        {steps.map((s, i) => {
          const isCurrent = i === current;
          const cls = ["gs-step", s.done && "is-done", isCurrent && "is-current"].filter(Boolean).join(" ");
          return (
            <li key={s.id} className={cls} aria-current={isCurrent ? "step" : undefined}>
              <span className="gs-dot" aria-hidden="true">
                {s.done ? <Check size={14} strokeWidth={3} /> : i + 1}
              </span>
              <div className="gs-body">
                <strong className="gs-step-title">
                  {s.title}
                  {s.done && <span className="gs-sr"> (faite)</span>}
                </strong>
                <span className="gs-desc">{s.desc}</span>
              </div>
              {s.onAction && !s.done && (
                <button type="button" className={isCurrent ? "gs-btn is-primary" : "gs-btn"} onClick={s.onAction}>
                  {s.actionLabel ?? "Commencer"}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
