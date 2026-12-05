import { useEffect } from "react";
import { useCopilot } from "./copilotStore";
import { profileFromDiagnostic } from "./engine/programme2";
import type { Parcel, SiteDiagnostic } from "./types";

/**
 * Publie auprès du copilote la parcelle ouverte sur la carte (parcelle RPG, hors PAC ou dessinée),
 * même si elle n'est pas dans l'exploitation : l'exploitant peut demander « que semer ici ? »
 * sans l'ajouter d'abord. Indépendant de l'interface : un simple appel depuis le panneau affiché.
 */
export function useMapParcelForCopilot(
  parcel: (Pick<Parcel, "id" | "name" | "areaHa" | "centroid"> & Partial<Pick<Parcel, "rpgId" | "rpgCropCode" | "rpgYear">>) | null,
  diag: SiteDiagnostic | null,
  history: { year: number; code: string }[] = [],
) {
  const setContext = useCopilot((s) => s.setContext);
  const key = parcel ? `${parcel.id}|${!!diag}|${history.map((h) => h.year + h.code).join(",")}` : "";
  useEffect(() => {
    if (!parcel || !diag) return;
    setContext("parcelleOuverte", {
      nom: parcel.name,
      ha: +parcel.areaHa.toFixed(2),
      culture_declaree: history[0]?.code ?? parcel.rpgCropCode ?? null,
      dans_exploitation: false,
      profilEntry: {
        id: `carte:${parcel.id}`,
        nom: parcel.name,
        irrigable: false,
        ouverte: true,
        horsExploitation: true,
        profil: profileFromDiagnostic(diag, parcel, history),
      },
    });
    return () => setContext("parcelleOuverte", undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setContext]);
}
