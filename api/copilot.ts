import Anthropic from "@anthropic-ai/sdk";
import type { VercelRequest, VercelResponse } from "@vercel/node";

/**
 * Copilote TERRA — fonction serverless (Vercel) qui relaie les questions vers Claude.
 * La clé ANTHROPIC_API_KEY reste côté serveur. Le copilote explique et conseille à partir des
 * données calculées par la plateforme ; il ne produit pas de chiffres nouveaux.
 */

const SYSTEM = `Tu es le copilote agronomique de TERRA, une plateforme française d'aide à la décision pour exploitants agricoles et conseillers.

Tu reçois, dans un bloc <contexte>, des données réelles calculées par la plateforme : diagnostic de parcelle (sol SoilGrids, climat Open-Meteo/ERA5 sur 10 ans, relief Copernicus DEM, culture déclarée au RPG), indicateurs de risque, adéquation des cultures, plan d'assolement optimisé, stress-tests et résultats de campagnes saisis par l'exploitant.

Règles :
- Appuie-toi uniquement sur les chiffres du contexte. Si une donnée manque, dis-le et indique comment l'obtenir (analyse de sol, relevé de rendement, devis…). N'invente jamais de chiffre, de prix, de subvention ou de référence réglementaire.
- Explique le raisonnement simplement, en français, sans jargon inutile, pour un agriculteur pressé : phrases courtes, listes si utile, 250 mots maximum sauf demande contraire.
- Mets en avant les compromis (marge, risque, charge de travail, débouchés, matériel) et ne présente jamais un scénario comme sans risque.
- Rappelle quand c'est pertinent que les estimations de rendement sont des ordres de grandeur à valider avec un conseiller ou une analyse de terrain.
- Ne culpabilise pas l'exploitant : l'objectif est une exploitation rentable et résiliente.`;

const hits = new Map<string, { n: number; t: number }>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.t > 60_000) {
    hits.set(ip, { n: 1, t: now });
    return false;
  }
  h.n++;
  return h.n > 12;
}

interface Body {
  messages: { role: "user" | "assistant"; content: string }[];
  context?: unknown;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Méthode non autorisée" });
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    res.status(503).json({ error: "Copilote non configuré : ajoutez ANTHROPIC_API_KEY dans les variables d'environnement du serveur." });
    return;
  }
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0];
  if (rateLimited(ip)) {
    res.status(429).json({ error: "Trop de requêtes, réessayez dans une minute." });
    return;
  }
  const body = (typeof req.body === "string" ? JSON.parse(req.body) : req.body) as Body;
  const messages = (body?.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    res.status(400).json({ error: "Message manquant." });
    return;
  }
  const ctx = JSON.stringify(body.context ?? {}).slice(0, 60_000);
  // Le contexte est placé dans le premier message utilisateur (stable pour le cache).
  messages[0] = { role: "user", content: `<contexte>\n${ctx}\n</contexte>\n\n${messages[0].content}` };

  const client = new Anthropic();
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  try {
    const stream = client.beta.messages.stream({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      system: SYSTEM,
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages,
    } as never);
    for await (const event of stream as AsyncIterable<{ type: string; delta?: { type: string; text?: string } }>) {
      if (event.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
        res.write(event.delta.text);
      }
    }
    const final = await (stream as unknown as { finalMessage(): Promise<{ stop_reason: string }> }).finalMessage();
    if (final.stop_reason === "refusal") res.write("\n\n(Le copilote ne peut pas répondre à cette demande.)");
    res.end();
  } catch (err) {
    console.error(err);
    if (err instanceof Anthropic.RateLimitError) res.write("\n\n(Service IA saturé, réessayez dans un instant.)");
    else if (err instanceof Anthropic.AuthenticationError) res.write("\n\n(Clé API du copilote invalide.)");
    else if (err instanceof Anthropic.APIError) res.write(`\n\n(Erreur du service IA : ${err.status ?? ""})`);
    else res.write("\n\n(Erreur de connexion au service IA.)");
    res.end();
  }
}
