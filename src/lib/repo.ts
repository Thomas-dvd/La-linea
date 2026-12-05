import { supabase } from "./supabase";

export type Table = "farms" | "parcels" | "diagnostics" | "assumptions" | "scenarios" | "campaigns";
export interface Row<T> { id: string; data: T }

/** Accès aux données : Supabase (compte connecté) ou stockage local du navigateur. */
export interface Repo {
  kind: "cloud" | "local";
  list<T>(table: Table): Promise<Row<T>[]>;
  upsert<T>(table: Table, id: string, data: T): Promise<void>;
  remove(table: Table, id: string): Promise<void>;
}

const LS = (t: Table) => `terra:data:${t}`;

/** Écrit dans localStorage ; si le quota est plein, vide d'abord le cache HTTP (terra:cache:*) puis réessaie. */
function saveLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith("terra:cache:")) localStorage.removeItem(k);
    }
    try {
      localStorage.setItem(key, value);
    } catch {
      throw e;
    }
  }
}

export const localRepo: Repo = {
  kind: "local",
  async list<T>(table: Table) {
    try {
      return JSON.parse(localStorage.getItem(LS(table)) ?? "[]") as Row<T>[];
    } catch {
      return [];
    }
  },
  async upsert<T>(table: Table, id: string, data: T) {
    const rows = await localRepo.list<T>(table);
    const i = rows.findIndex((r) => r.id === id);
    if (i >= 0) rows[i] = { id, data };
    else rows.push({ id, data });
    saveLocal(LS(table), JSON.stringify(rows));
  },
  async remove(table: Table, id: string) {
    const rows = await localRepo.list(table);
    saveLocal(LS(table), JSON.stringify(rows.filter((r) => r.id !== id)));
  },
};

export const cloudRepo: Repo | null = supabase
  ? {
      kind: "cloud",
      async list<T>(table: Table) {
        const { data, error } = await supabase!.from(table).select("id,data").order("created_at");
        if (error) throw new Error(`Supabase (${table}) : ${error.message}`);
        return (data ?? []) as Row<T>[];
      },
      async upsert<T>(table: Table, id: string, data: T) {
        const { error } = await supabase!.from(table).upsert({ id, data }, { onConflict: "owner,id" });
        if (error) throw new Error(`Supabase (${table}) : ${error.message}`);
      },
      async remove(table: Table, id: string) {
        const { error } = await supabase!.from(table).delete().eq("id", id);
        if (error) throw new Error(`Supabase (${table}) : ${error.message}`);
      },
    }
  : null;

/** Copie les données locales vers le compte cloud (à la première connexion). */
export async function migrateLocalToCloud(): Promise<number> {
  if (!cloudRepo) return 0;
  let n = 0;
  for (const t of ["farms", "parcels", "diagnostics", "assumptions", "scenarios", "campaigns"] as Table[]) {
    const rows = await localRepo.list(t);
    for (const r of rows) {
      await cloudRepo.upsert(t, r.id, r.data);
      n++;
    }
    if (rows.length) localStorage.removeItem(LS(t));
  }
  return n;
}
