// Tests du retour en haut à chaque changement d'écran.
import { describe, expect, it, vi } from "vitest";
import { remonterEnHaut } from "./useRetourEnHaut";

function fenetre(scrollY: number, calme: boolean, conteneurs: { scrollTop: number; scrollTo: ReturnType<typeof vi.fn> }[]) {
  return {
    scrollY,
    scrollTo: vi.fn(),
    matchMedia: () => ({ matches: calme }),
    document: { querySelectorAll: () => conteneurs },
  } as unknown as Window & { scrollTo: ReturnType<typeof vi.fn> };
}

describe("remonterEnHaut", () => {
  it("remonte la fenêtre et les conteneurs défilés, en douceur par défaut", () => {
    const zone = { scrollTop: 300, scrollTo: vi.fn() };
    const win = fenetre(800, false, [zone]);
    remonterEnHaut(win);
    expect(win.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    expect(zone.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  });

  it("saute sans animation si moins de mouvement est demandé", () => {
    const win = fenetre(500, true, []);
    remonterEnHaut(win);
    expect(win.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
  });

  it("ne touche à rien quand tout est déjà en haut", () => {
    const zone = { scrollTop: 0, scrollTo: vi.fn() };
    const win = fenetre(0, false, [zone]);
    remonterEnHaut(win);
    expect(win.scrollTo).not.toHaveBeenCalled();
    expect(zone.scrollTo).not.toHaveBeenCalled();
  });
});
