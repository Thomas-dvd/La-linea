// Tests unitaires de lib/stockage.
import { beforeEach, describe, expect, it } from "vitest";
import { ecrireStockage, entretenirCache, oublierReponse } from "./stockage";

let m: Map<string, string>;
let quota = Infinity;
beforeEach(() => {
  m = new Map();
  quota = Infinity;
  const cible = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      let total = v.length;
      for (const [kk, vv] of m) if (kk !== k) total += vv.length;
      if (total > quota) throw new Error("QuotaExceededError");
      m.set(k, v);
    },
    removeItem: (k: string) => {
      m.delete(k);
    },
  };
  (globalThis as unknown as { localStorage: unknown }).localStorage = new Proxy(cible, {
    ownKeys: () => [...m.keys()],
    getOwnPropertyDescriptor: (_t, k) =>
      typeof k === "string" && m.has(k) ? { enumerable: true, configurable: true, value: m.get(k) } : undefined,
  });
});

const JOUR = 24 * 60 * 60 * 1000;

describe("entretien du stockage", () => {
  it("retire le cache réseau de plus de 30 jours et ne touche pas aux autres clés", () => {
    const now = 100 * JOUR;
    m.set("terra:cache:vieux", JSON.stringify({ t: now - 40 * JOUR, v: 1 }));
    m.set("terra:cache:recent", JSON.stringify({ t: now - JOUR, v: 1 }));
    m.set("terra:cache:illisible", "{");
    m.set("terra:suivis", "{}");
    entretenirCache(now);
    expect(m.has("terra:cache:vieux")).toBe(false);
    expect(m.has("terra:cache:illisible")).toBe(false);
    expect(m.has("terra:cache:recent")).toBe(true);
    expect(m.has("terra:suivis")).toBe(true);
  });

  it("une écriture qui dépasse le quota libère le cache réseau puis réussit", () => {
    for (let i = 0; i < 6; i++) m.set(`terra:cache:u${i}`, JSON.stringify({ t: i, v: "x".repeat(200) }));
    quota = [...m.values()].reduce((n, v) => n + v.length, 0) + 10;
    expect(ecrireStockage("terra:parcelles", "y".repeat(300))).toBe(true);
    expect(m.get("terra:parcelles")).toHaveLength(300);
    expect(m.has("terra:cache:u0")).toBe(false);
    expect(m.has("terra:cache:u5")).toBe(true);
  });

  it("oublie une réponse mise en cache", () => {
    m.set("terra:cache:https://x", "{}");
    oublierReponse("https://x");
    expect(m.has("terra:cache:https://x")).toBe(false);
  });
});
