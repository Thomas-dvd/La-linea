// Aller-retour entre l'encodage du service et le décodage côté client
import { describe, expect, it } from "vitest";
import { encoderSortie } from "../../api/copilot";
import { decoderSortie } from "./sortieAssistant";

describe("sortie de l'assistant", () => {
  it("n'envoie aucun chevron brut", () => {
    expect(encoderSortie("pH < 6 & <b>")).toBe("pH &lt; 6 &amp; &lt;b&gt;");
  });
  it("retrouve le texte d'origine", () => {
    for (const t of ["pH < 6", "a & b", "&lt; littéral", "<script>x</script>", ""]) {
      expect(decoderSortie(encoderSortie(t))).toBe(t);
    }
  });
});
