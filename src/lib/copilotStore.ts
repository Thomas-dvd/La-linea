import { create } from "zustand";

/** Contexte partagé avec le copilote IA par la page affichée. */
interface CopilotState {
  open: boolean;
  context: Record<string, unknown>;
  pending: string | null;
  setContext(key: string, value: unknown): void;
  ask(question: string): void;
  toggle(v?: boolean): void;
  consume(): string | null;
}

export const useCopilot = create<CopilotState>((set, get) => ({
  open: false,
  context: {},
  pending: null,
  setContext: (key, value) => set({ context: { ...get().context, [key]: value } }),
  ask: (q) => set({ open: true, pending: q }),
  toggle: (v) => set({ open: v ?? !get().open }),
  consume: () => {
    const p = get().pending;
    if (p) set({ pending: null });
    return p;
  },
}));
