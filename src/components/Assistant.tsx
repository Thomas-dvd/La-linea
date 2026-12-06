/**
 * Assistant de questions-réponses sur la parcelle : panneau latéral qui envoie la question et le dossier
 * de calculs TERRA au service /api/copilot et affiche la réponse au fil de l'eau.
 */
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, MessageSquareText, RotateCcw, X } from "lucide-react";
import "./Assistant.css";
import { decoderSortie } from "../lib/sortieAssistant";

interface Msg {
  role: "user" | "assistant";
  content: string;
}

const EVENT = "terra:assistant";

/** Ouvre l'assistant et lui pose une question (depuis n'importe quel écran). */
export function askAssistant(question: string) {
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: question }));
}

const SUGGESTIONS = [
  "Pourquoi cette association sur mon champ ?",
  "Par quoi je commence cette année, concrètement ?",
  "Que se passe-t-il si l'année est très sèche ?",
  "Et si je n'ai pas de trieur pour séparer la récolte ?",
  "Quelles aides PAC je peux toucher, et comment les demander ?",
  "Et si le prix de vente baisse de 20 % ?",
];

/** Gras **texte** et listes « - » ou « 1. », sans HTML injecté. */
function renderText(text: string): ReactNode {
  const lines = text.split("\n");
  return lines.map((raw, i) => {
    // Espaces de tête retirés avant les motifs : pas de quantificateurs successifs sur les blancs
    const debut = raw.trimStart();
    const list = /^(?:[-•*]|\d+\.)\s/.test(debut);
    const line = list ? debut.replace(/^[-•*]\s+/, "• ") : raw;
    const parts = line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
      part.startsWith("**") && part.endsWith("**") ? <strong key={j}>{part.slice(2, -2)}</strong> : <Fragment key={j}>{part}</Fragment>,
    );
    return (
      <span key={i} className={list ? "asst-li" : undefined}>
        {parts}
        {i < lines.length - 1 && <br />}
      </span>
    );
  });
}

interface AssistantProps {
  /** Dossier de la parcelle affichée, calculé au moment de l'envoi */
  getDossier: () => unknown;
  /** Nom court de ce qui est affiché (« Maïs · 10,69 ha ») */
  sujet: string | null;
}

export default function Assistant({ getDossier, sujet }: Readonly<AssistantProps>) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    box.current?.scrollTo(0, box.current.scrollHeight);
  }, [msgs]);

  const send = useCallback(
    async (text: string, history: Msg[]) => {
      if (!text.trim() || busyRef.current) return;
      const next: Msg[] = [...history, { role: "user", content: text.trim() }];
      setMsgs([...next, { role: "assistant", content: "" }]);
      setInput("");
      setBusy(true);
      busyRef.current = true;
      // Le dossier est calculé à part : une erreur de calcul ne doit pas passer pour une coupure réseau
      let dossier: unknown = null;
      try {
        dossier = getDossier();
      } catch {
        dossier = null;
      }
      // Pas d'attente infinie : 90 s au plus pour toute la réponse, 25 s au plus sans rien recevoir
      const ctrl = new AbortController();
      const delaiTotal = setTimeout(() => ctrl.abort(), 90_000);
      let delaiSilence = setTimeout(() => ctrl.abort(), 25_000);
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}api/copilot`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // Le serveur ne lit que les 12 derniers messages : inutile d'envoyer tout l'historique
          body: JSON.stringify({ messages: next.slice(-12), dossier }),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          const err = await res.json().catch(() => null);
          setMsgs([
            ...next,
            {
              role: "assistant",
              content:
                (err && typeof err.error === "string" && err.error) ||
                "L'assistant n'est pas disponible ici : il répond sur le site en ligne.",
            },
          ]);
          return;
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let acc = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          clearTimeout(delaiSilence);
          delaiSilence = setTimeout(() => ctrl.abort(), 25_000);
          acc += dec.decode(value, { stream: true });
          setMsgs([...next, { role: "assistant", content: decoderSortie(acc) }]);
        }
      } catch {
        setMsgs([
          ...next,
          {
            role: "assistant",
            content: ctrl.signal.aborted
              ? "L'assistant met trop de temps à répondre. Reposez votre question dans un instant."
              : "Impossible de joindre l'assistant. Vérifiez votre connexion.",
          },
        ]);
      } finally {
        clearTimeout(delaiTotal);
        clearTimeout(delaiSilence);
        setBusy(false);
        busyRef.current = false;
      }
    },
    [getDossier],
  );

  // Questions posées depuis les autres écrans (Synthèse…)
  const msgsRef = useRef(msgs);
  msgsRef.current = msgs;
  useEffect(() => {
    const onAsk = (e: Event) => {
      const q = (e as CustomEvent<string>).detail;
      setOpen((v) => (q ? true : !v));
      if (q) void send(q, msgsRef.current);
    };
    window.addEventListener(EVENT, onAsk);
    return () => window.removeEventListener(EVENT, onAsk);
  }, [send]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) {
    return (
      <button type="button" className="asst-fab" onClick={() => setOpen(true)} aria-label="Ouvrir l'assistant">
        <MessageSquareText size={18} />
        <span>Assistant</span>
      </button>
    );
  }

  return (
    <aside className="asst-sheet" aria-label="Assistant">
      <header className="asst-head">
        <MessageSquareText size={17} />
        <div className="asst-head-txt">
          <b>Assistant TERRA</b>
          <span>{sujet ? `Répond à partir des calculs sur ${sujet}` : "Sélectionnez une parcelle pour des réponses chiffrées"}</span>
        </div>
        {msgs.length > 0 && (
          <button type="button" className="asst-icon" onClick={() => setMsgs([])} disabled={busy} title="Nouvelle conversation">
            <RotateCcw size={15} />
          </button>
        )}
        <button type="button" className="asst-icon" onClick={() => setOpen(false)} aria-label="Fermer l'assistant">
          <X size={16} />
        </button>
      </header>

      <div className="asst-msgs" ref={box}>
        {msgs.length === 0 && (
          <>
            <p className="asst-intro">
              Posez vos questions sur la culture mixte pour ce champ. Chaque chiffre vient d'un calcul TERRA : sol, climat,
              rendements Agreste, aides PAC et bilan hydrique.
            </p>
            <div className="asst-suggest">
              {SUGGESTIONS.map((q) => (
                <button key={q} type="button" onClick={() => void send(q, msgs)} disabled={busy}>
                  {q}
                </button>
              ))}
            </div>
          </>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`asst-msg is-${m.role}`}>
            {m.content ? renderText(m.content) : <span className="asst-dots" aria-label="Réponse en cours" />}
          </div>
        ))}
      </div>

      <form
        className="asst-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input, msgs);
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Votre question…" disabled={busy} aria-label="Votre question" />
        <button type="submit" disabled={busy || !input.trim()} aria-label="Envoyer">
          <ArrowUp size={16} />
        </button>
      </form>
    </aside>
  );
}
