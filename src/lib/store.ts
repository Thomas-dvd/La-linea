import { create } from "zustand";
import type { Session } from "@supabase/supabase-js";
import { isCompleteDiagnostic, type Parcel, type SiteDiagnostic } from "./types";
import { cloudRepo, localRepo, migrateLocalToCloud, type Repo } from "./repo";
import { supabase } from "./supabase";
import { defaultAssumptions, type Assumptions } from "./engine/economics";
import { DEFAULT_CONSTRAINTS, type Constraints, type Objective, type PlanSummary } from "./engine/optimizer";

export interface Farm { id: string; name: string; createdAt: string }

/** Résultat réel d'une campagne sur une parcelle (suivi « avant / après »). */
export interface Campaign {
  id: string;
  parcelId: string;
  year: number;
  cropId: string;
  irrigated: boolean;
  yieldTPerHa: number;
  pricePerT: number;
  seedCost: number;
  fertilizerCost: number;
  phytoCost: number;
  fuelCost: number;
  /** Électricité (irrigation, séchage, stockage) */
  electricityKWh: number;
  electricityCost: number;
  waterM3: number;
  otherCost: number;
  /** Aides couplées / éco-régime éventuelles, €/ha */
  subsidiesPerHa: number;
  notes?: string;
}

export interface SavedScenario {
  id: string;
  name: string;
  createdAt: string;
  objective: Objective;
  constraints: Constraints;
  parcelIds: string[];
  plan: PlanSummary;
  baseline: PlanSummary | null;
}

interface State {
  ready: boolean;
  session: Session | null;
  repo: Repo;
  syncError: string | null;
  farm: Farm | null;
  parcels: Parcel[];
  diagnostics: Record<string, SiteDiagnostic>;
  assumptions: Assumptions;
  constraints: Constraints;
  scenarios: SavedScenario[];
  campaigns: Campaign[];
  selectedParcelId: string | null;

  init(): Promise<void>;
  setSession(s: Session | null): Promise<void>;
  renameFarm(name: string): Promise<void>;
  addParcel(p: Parcel): Promise<void>;
  updateParcel(id: string, patch: Partial<Parcel>): Promise<void>;
  removeParcel(id: string): Promise<void>;
  setDiagnostic(parcelId: string, d: SiteDiagnostic): Promise<void>;
  setAssumptions(a: Assumptions): Promise<void>;
  setConstraints(c: Constraints): void;
  saveScenario(s: SavedScenario): Promise<void>;
  removeScenario(id: string): Promise<void>;
  saveCampaign(c: Campaign): Promise<void>;
  removeCampaign(id: string): Promise<void>;
  select(id: string | null): void;
}

const uid = () => crypto.randomUUID();

function mergeAssumptions(saved: Assumptions | undefined): Assumptions {
  const def = defaultAssumptions();
  if (!saved) return def;
  return { ...def, ...saved, crops: { ...def.crops, ...saved.crops }, energy: { ...def.energy, ...saved.energy } };
}

export const useStore = create<State>((set, get) => {
  const guard = async (fn: () => Promise<void>) => {
    try {
      await fn();
      if (get().syncError) set({ syncError: null });
    } catch (e) {
      console.error(e);
      set({ syncError: (e as Error).message });
    }
  };

  const loadAll = async (repo: Repo) => {
    const [farms, parcels, diags, assumptions, scenarios, campaigns] = await Promise.all([
      repo.list<Farm>("farms"),
      repo.list<Parcel>("parcels"),
      repo.list<SiteDiagnostic>("diagnostics"),
      repo.list<Assumptions & { farmId: string }>("assumptions"),
      repo.list<SavedScenario>("scenarios"),
      repo.list<Campaign>("campaigns"),
    ]);
    let farm = farms[0]?.data ?? null;
    if (!farm) {
      farm = { id: uid(), name: "Mon exploitation", createdAt: new Date().toISOString() };
      await repo.upsert("farms", farm.id, farm);
    }
    const a = assumptions.find((r) => r.data.farmId === farm!.id)?.data;
    set({
      repo,
      farm,
      parcels: parcels.map((r) => r.data),
      diagnostics: Object.fromEntries(diags.map((r) => [r.id, r.data])),
      assumptions: mergeAssumptions(a),
      scenarios: scenarios.map((r) => r.data).sort((x, y) => y.createdAt.localeCompare(x.createdAt)),
      campaigns: campaigns.map((r) => r.data),
      ready: true,
    });
  };

  return {
    ready: false,
    session: null,
    repo: localRepo,
    syncError: null,
    farm: null,
    parcels: [],
    diagnostics: {},
    assumptions: defaultAssumptions(),
    constraints: DEFAULT_CONSTRAINTS,
    scenarios: [],
    campaigns: [],
    selectedParcelId: null,

    async init() {
      let session: Session | null = null;
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        session = data.session;
        supabase.auth.onAuthStateChange((_e, s) => {
          if ((s?.user.id ?? null) !== (get().session?.user.id ?? null)) void get().setSession(s);
        });
      }
      set({ session });
      await guard(() => loadAll(session && cloudRepo ? cloudRepo : localRepo));
      if (!get().ready) set({ ready: true });
    },

    async setSession(s) {
      set({ session: s, ready: false });
      await guard(async () => {
        if (s && cloudRepo) {
          await migrateLocalToCloud();
          await loadAll(cloudRepo);
        } else {
          await loadAll(localRepo);
        }
      });
      set({ ready: true });
    },

    async renameFarm(name) {
      const farm = get().farm;
      if (!farm) return;
      const f = { ...farm, name };
      set({ farm: f });
      await guard(() => get().repo.upsert("farms", f.id, f));
    },

    async addParcel(p) {
      if (get().parcels.some((x) => x.id === p.id || (p.rpgId && x.rpgId === p.rpgId))) return;
      set({ parcels: [...get().parcels, p] });
      await guard(() => get().repo.upsert("parcels", p.id, p));
    },

    async updateParcel(id, patch) {
      const parcels = get().parcels.map((p) => (p.id === id ? { ...p, ...patch } : p));
      set({ parcels });
      const p = parcels.find((x) => x.id === id);
      if (p) await guard(() => get().repo.upsert("parcels", id, p));
    },

    async removeParcel(id) {
      const orphans = get().campaigns.filter((c) => c.parcelId === id);
      set({
        parcels: get().parcels.filter((p) => p.id !== id),
        campaigns: get().campaigns.filter((c) => c.parcelId !== id),
        selectedParcelId: get().selectedParcelId === id ? null : get().selectedParcelId,
      });
      await guard(async () => {
        await get().repo.remove("parcels", id);
        await get().repo.remove("diagnostics", id);
        for (const c of orphans) await get().repo.remove("campaigns", c.id);
      });
    },

    async setDiagnostic(parcelId, d) {
      set({ diagnostics: { ...get().diagnostics, [parcelId]: d } });
      // Un diagnostic incomplet (source en panne, quota) reste en mémoire mais n'est pas enregistré : il sera relancé
      if (isCompleteDiagnostic(d) && get().parcels.some((p) => p.id === parcelId)) await guard(() => get().repo.upsert("diagnostics", parcelId, d));
    },

    async setAssumptions(a) {
      set({ assumptions: a });
      const farm = get().farm;
      if (farm) await guard(() => get().repo.upsert("assumptions", farm.id, { ...a, farmId: farm.id }));
    },

    setConstraints(c) {
      set({ constraints: c });
    },

    async saveScenario(s) {
      set({ scenarios: [s, ...get().scenarios.filter((x) => x.id !== s.id)] });
      await guard(() => get().repo.upsert("scenarios", s.id, s));
    },

    async removeScenario(id) {
      set({ scenarios: get().scenarios.filter((x) => x.id !== id) });
      await guard(() => get().repo.remove("scenarios", id));
    },

    async saveCampaign(c) {
      set({ campaigns: [...get().campaigns.filter((x) => x.id !== c.id), c] });
      await guard(() => get().repo.upsert("campaigns", c.id, c));
    },

    async removeCampaign(id) {
      set({ campaigns: get().campaigns.filter((x) => x.id !== id) });
      await guard(() => get().repo.remove("campaigns", id));
    },

    select(id) {
      set({ selectedParcelId: id });
    },
  };
});

export const newId = uid;

/** Marge réelle d'une campagne, €/ha. */
export function campaignMarginPerHa(c: Campaign): number {
  const revenue = c.yieldTPerHa * c.pricePerT + c.subsidiesPerHa;
  const costs = c.seedCost + c.fertilizerCost + c.phytoCost + c.fuelCost + c.electricityCost + c.otherCost;
  return revenue - costs;
}
