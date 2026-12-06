/**
 * Tests du découpage du dossier scientifique en sections.
 */
import { describe, expect, it } from "vitest";
import { DOC_SECTIONS } from "./docSections";

describe("DOC_SECTIONS", () => {
  it("découpe le dossier en sections identifiées de façon unique", () => {
    expect(DOC_SECTIONS.length).toBeGreaterThan(1);
    const ids = DOC_SECTIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("donne à chaque section un titre, un libellé court et un contenu", () => {
    for (const s of DOC_SECTIONS) {
      expect(s.title.length, s.id).toBeGreaterThan(0);
      expect(s.shortLabel.length, s.id).toBeGreaterThan(0);
      expect(s.markdown.length, s.id).toBeGreaterThan(0);
    }
  });
});
