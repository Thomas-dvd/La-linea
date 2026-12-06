// Tests unitaires de lib/profilStable.
import { beforeEach, describe, expect, it } from "vitest";
import type { ParcelProfile } from "../../Recommendation";
import { profilApproche, profilMemorise, qualiteProfil, stabiliserProfil } from "./profilStable";

class Stockage {
  m = new Map<string, string>();
  quota = Infinity;
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    let total = v.length;
    for (const [kk, vv] of this.m) if (kk !== k) total += vv.length;
    if (total > this.quota) throw new Error("QuotaExceededError");
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

let stockage: Stockage;
beforeEach(() => {
  stockage = new Stockage();
  // Object.keys(localStorage) doit lister les clés, comme dans un navigateur
  const proxy = new Proxy(stockage, {
    ownKeys: (t) => [...t.m.keys()],
    getOwnPropertyDescriptor: (t, k) =>
      typeof k === "string" && t.m.has(k) ? { enumerable: true, configurable: true, value: t.m.get(k) } : undefined,
  });
  (globalThis as unknown as { localStorage: unknown }).localStorage = proxy;
});

function profil(climat: string, erreurs: Record<string, string> = {}, marque = ""): ParcelProfile {
  return {
    metadata: { sources: { climate: climat }, ...(Object.keys(erreurs).length ? { errors: erreurs } : {}) },
    parcel: {},
    soil: {},
    climate: {},
    relief_and_environment: {},
    marque,
  } as unknown as ParcelProfile;
}

const OM = "Open-Meteo Historical API (ERA5)";
const NASA = "NASA POWER (MERRA-2)";

describe("profil stable par parcelle", () => {
  it("note la qualité selon les sources de repli", () => {
    expect(qualiteProfil(profil(OM))).toBe(3);
    expect(qualiteProfil(profil(NASA))).toBe(2.5);
    expect(qualiteProfil(profil("Fallback", { soil: "x", climate: "y" }))).toBe(1);
    expect(profilApproche(profil(OM))).toBe(false);
    expect(profilApproche(profil(NASA))).toBe(true);
  });

  it("un chargement dégradé ne remplace pas un chargement complet", () => {
    const complet = profil(OM, {}, "premier");
    expect(stabiliserProfil("A", complet)).toBe(complet);
    const degrade = profil(NASA, {}, "second");
    expect((stabiliserProfil("A", degrade) as unknown as { marque: string }).marque).toBe("premier");
  });

  it("un meilleur chargement remplace un chargement dégradé", () => {
    stabiliserProfil("B", profil("Fallback", { soil: "x" }, "secours"));
    const bon = profil(OM, {}, "bon");
    expect((stabiliserProfil("B", bon) as unknown as { marque: string }).marque).toBe("bon");
    expect((profilMemorise("B") as unknown as { marque: string }).marque).toBe("bon");
  });

  it("à qualité égale, garde le premier pour que le chiffre ne bouge pas", () => {
    stabiliserProfil("C", profil(OM, {}, "un"));
    expect((stabiliserProfil("C", profil(OM, {}, "deux")) as unknown as { marque: string }).marque).toBe("un");
  });

  it("libère le cache réseau le plus ancien quand le stockage est plein", () => {
    for (let i = 0; i < 10; i++) stockage.setItem(`terra:cache:url${i}`, JSON.stringify({ t: i, v: "x".repeat(100) }));
    stockage.quota = [...stockage.m.values()].reduce((n, v) => n + v.length, 0) + 20;
    stabiliserProfil("D", profil(OM, {}, "d"));
    expect(profilMemorise("D")).not.toBeNull();
    expect(stockage.getItem("terra:cache:url0")).toBeNull();
    expect(stockage.getItem("terra:cache:url9")).not.toBeNull();
  });

  it("résiste à un stockage corrompu", () => {
    stockage.setItem("terra:profil:v1", "{pas du json");
    expect(profilMemorise("E")).toBeNull();
    expect(stabiliserProfil("E", profil(OM))).toBeTruthy();
  });

  it("ignore une entrée mémorisée abîmée au lieu de la renvoyer comme profil", () => {
    stockage.setItem(
      "terra:profil:v1",
      JSON.stringify({ F: { t: 1, q: 3, p: { metadata: {} } }, G: { t: 1, q: 3, p: "texte" }, H: null }),
    );
    expect(profilMemorise("F")).toBeNull();
    expect(profilMemorise("G")).toBeNull();
    expect(profilMemorise("H")).toBeNull();
    // un nouveau chargement remplace l'entrée abîmée
    const frais = profil(OM, {}, "frais");
    expect(stabiliserProfil("F", frais)).toBe(frais);
    expect((profilMemorise("F") as unknown as { marque: string }).marque).toBe("frais");
  });
});
