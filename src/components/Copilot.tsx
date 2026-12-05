import { useEffect, useRef, useState } from "react";
import { Bot, Send, Sparkles, X } from "lucide-react";
import { useCopilot } from "../lib/copilotStore";
import { useStore } from "../lib/store";
import { computeRisks } from "../lib/engine/risks";

interface Msg { role: "user" | "assistant"; content: string }

const SUGGESTIONS = [
  "Quels sont les principaux risques de ma parcelle sélectionnée ?",
  "Quelle association de cultures me conseilles-tu ici et pourquoi ?",
  "Comment réduire ma facture d'électricité d'irrigation ?",
];

export default function Copilot() {
  const { open, toggle, context, consume, pending } = useCopilot();
  const { parcels, diagnostics, selectedParcelId, farm } = useStore();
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
    return {
      exploitation: { nom: farm?.name, parcelles: parcels.map((p) => ({ nom: p.name, ha: +p.areaHa.toFixed(2), culture: p.currentCropId, precedent: p.previousCropId, irrigable: p.irrigable })) },
      parcelleSelectionnee: sel && { nom: sel.name, ha: sel.areaHa, gps: sel.centroid, sol: d?.soil, climat: d?.climate && { ...d.climate, monthly: undefined }, relief: d?.relief, risques: d ? computeRisks(d) : undefined },
      ...context,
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
        setMsgs([...next, { role: "assistant", content: `⚠ ${err.error ?? "Copilote indisponible."}` }]);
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
      setMsgs([...next, { role: "assistant", content: "⚠ Impossible de joindre le copilote (réseau)." }]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (open && pending) {
      const q = consume();
      if (q) void send(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pending]);

  if (!open) {
    return (
      <button className="btn dark copilot-fab" onClick={() => toggle(true)}><Sparkles size={16} /> Copilote IA</button>
    );
  }
  return (
    <div className="copilot">
      <header>
        <Bot size={18} /> <b>Copilote TERRA</b>
        <span className="spacer" />
        <button className="btn ghost sm" style={{ color: "var(--ivory)" }} onClick={() => toggle(false)}><X size={16} /></button>
      </header>
      <div className="msgs" ref={box}>
        {msgs.length === 0 && (
          <div className="stack">
            <p className="small muted" style={{ margin: 0 }}>Je lis les données de votre exploitation (diagnostics, plan, suivi) et je vous les explique. Les chiffres viennent du moteur de calcul, pas de moi.</p>
            {SUGGESTIONS.map((s) => <button key={s} className="btn sm" style={{ whiteSpace: "normal", textAlign: "left" }} onClick={() => send(s)}>{s}</button>)}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>{m.content || <span className="loader" />}</div>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send(input); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Posez votre question…" disabled={busy} />
        <button className="btn primary" disabled={busy || !input.trim()}><Send size={15} /></button>
      </form>
    </div>
  );
}
