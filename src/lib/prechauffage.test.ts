/**
 * Tests du préchauffage des connexions : sans document (rendu serveur, tests), la fonction ne fait rien.
 */
import { describe, expect, it } from "vitest";
import { prechaufferConnexions } from "./prechauffage";

describe("prechaufferConnexions", () => {
  it("ne lève pas d'erreur hors navigateur", () => {
    expect(() => prechaufferConnexions()).not.toThrow();
  });
});
