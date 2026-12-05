import { useEffect, useRef, useState } from "react";
import { ArrowUp, MessageSquareText, X } from "lucide-react";
import { useCopilot } from "../lib/copilotStore";
import { useStore } from "../lib/store";
import { computeRisks } from "../lib/engine/risks";
import { profileForParcel } from "../lib/engine/programme2";
import { compactContext } from "../lib/engine/programme2/simulation";
import { buildContext as buildPlanContext } from "../lib/planning";

interface Msg { role: "user" | "assistant"; content: string }

const SUGGESTIONS = [
  "Fais le bilan de mon exploitation : par où commencer ?",
  "Que semer sur ce champ l'an prochain, et combien d'eau prévoir ?",
  "Et si le prix du blé baissait de 20 % ?",
  "Quels sont les principaux risques de ma parcelle ?",
  "Quelle association de cultures conviendrait ici ?",
  "Comment réduire ma facture d'électricité d'irrigation ?",
];

export default function Copilot() {
  const { open, toggle, context, consume, pending } = useCopilot();
  const { parcels, diagnostics, selectedParcelId, farm, campaigns, assumptions, constraints } = useStore();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.scrollTo(0, box.current.scrollHeight);
  }, [msgs]);

  const buildContext = () => {
    const sel = parcels.find((p) => p.id === selectedParcelId);
    const d = sel ? diagnostics[sel.id] : undefined;
    // Parcelle consultée sur la carte (publiée par la page Explorer) : son profil rejoint ceux de l'exploitation
    const { parcelleOuverte, ...pageContext } = context as { parcelleOuverte?: { profilEntry?: unknown } & Record<string, unknown> };
    const { profilEntry: openedProfile, ...opened } = parcelleOuverte ?? {};
    const ready = parcels.filter((p) => diagnostics[p.id]);
    return {
      exploitation: { nom: farm?.name, parcelles: parcels.map((p) => ({ nom: p.name, ha: +p.areaHa.toFixed(2), culture: p.currentCropId, precedent: p.previousCropId, irrigable: p.irrigable })) },
      parcelleSelectionnee: sel && { nom: sel.name, ha: sel.areaHa, gps: sel.centroid, sol: d?.soil, climat: d?.climate && { ...d.climate, monthly: undefined }, relief: d?.relief, risques: d ? computeRisks(d) : undefined },
      // Profils au format Programme 1 : l'assistant les exploite via les outils du Programme 2 (côté serveur)
      profils: [
        ...ready.map((p) => ({ id: p.id, nom: p.name, irrigable: p.irrigable, ouverte: !openedProfile && p.id === sel?.id, profil: profileForParcel(p, diagnostics[p.id]) })),
        ...(openedProfile ? [openedProfile] : []),
      ],
      // Contextes du moteur d'optimisation : l'outil « simuler_assolement » relance le calcul côté serveur
      moteur_simulation: ready.length
        ? {
            contextes: ready.map((p) => compactContext(buildPlanContext(p, diagnostics[p.id], campaigns), p.previousCropId)),
            hypotheses: assumptions,
            contraintes: constraints,
          }
        : undefined,
      ...pageContext,
      ...(parcelleOuverte && { parcelleOuverte: opened }),
    };
  };

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: text }];
    setMsgs([...next, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/copilot`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next, context: buildContext() }) });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({ error: `Erreur ${res.status}` }));
        setMsgs([...next, { role: "assistant", content: err.error ?? "L'assistant est indisponible." }]);
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let acc = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        setMsgs([...next, { role: "assistant", content: acc }]);
      }
    } catch {
      setMsgs([...next, { role: "assistant", content: "Impossible de joindre l'assistant. Vérifiez votre connexion." }]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (open && pending && !busy) {
      const q = consume();
      if (q) void send(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pending, busy]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && toggle(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, toggle]);

  if (!open) return null;
  return (
    <aside className="sheet" aria-label="Assistant">
      <header>
        <MessageSquareText size={17} strokeWidth={1.75} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>Assistant</b>
          <span className="sub">Répond à partir de vos parcelles et de vos calculs</span>
        </div>
        {msgs.length > 0 && <button className="btn ghost sm" onClick={() => setMsgs([])} disabled={busy}>Nouvelle conversation</button>}
        <button className="btn ghost icon sm" onClick={() => toggle(false)} aria-label="Fermer l'assistant"><X size={16} /></button>
      </header>
      <div className="msgs" ref={box}>
        {msgs.length === 0 && (
          <>
            <p className="muted small" style={{ margin: "0 0 4px" }}>L'assistant s'appuie sur vos diagnostics, votre plan d'assolement et vos résultats. Chaque chiffre vient d'un calcul TERRA.</p>
            <span className="eyebrow" style={{ marginTop: 8 }}>Questions fréquentes</span>
            <div className="suggest">
              {SUGGESTIONS.map((q) => <button key={q} onClick={() => send(q)}>{q}</button>)}
            </div>
          </>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>{m.content || <span className="loader" />}</div>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send(input); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Votre question…" disabled={busy} aria-label="Votre question" />
        <button className="btn primary icon" disabled={busy || !input.trim()} aria-label="Envoyer"><ArrowUp size={16} /></button>
      </form>
    </aside>
  );
}
