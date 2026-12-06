// Tests de la navigation au clavier des menus déroulants.
import { describe, expect, it } from "vitest";
import { indexClavier } from "./menuDeroulant";

describe("indexClavier", () => {
  it("descend et remonte en boucle, depuis le bouton (-1) comme depuis une entrée", () => {
    expect(indexClavier("ArrowDown", -1, 3)).toBe(0);
    expect(indexClavier("ArrowDown", 2, 3)).toBe(0);
    expect(indexClavier("ArrowUp", -1, 3)).toBe(2);
    expect(indexClavier("ArrowUp", 0, 3)).toBe(2);
    expect(indexClavier("ArrowUp", 2, 3)).toBe(1);
  });

  it("va au début et à la fin", () => {
    expect(indexClavier("Home", 1, 4)).toBe(0);
    expect(indexClavier("End", 1, 4)).toBe(3);
  });

  it("ignore les autres touches et un menu vide", () => {
    expect(indexClavier("Enter", 0, 3)).toBeNull();
    expect(indexClavier("ArrowDown", -1, 0)).toBeNull();
  });
});
