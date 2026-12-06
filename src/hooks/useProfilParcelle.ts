/**
 * Profil de la parcelle affichée (sol, climat, relief, historique) : chargement progressif par
 * Soildata, profil de départ gardé pour la réinitialisation, et état de chargement par source.
 * Une seule demande à la fois par parcelle ; une réponse arrivée pour une autre parcelle est ignorée.
 */
import { useRef, useState } from "react";
import { buildParcelProfile } from "../../Soildata";
import type { ParcelProfile } from "../../Recommendation";
import { profilMemorise, qualiteProfil, QUALITE_MAX, stabiliserProfil } from "../lib/profilStable";
import { centroidOf, surfaceParcelleHa } from "../lib/geo";
import type { RpgFeature } from "../lib/data/rpg";

export function useProfilParcelle() {
  const [profile, setProfile] = useState<ParcelProfile | null>(null);
  const [baseProfile, setBaseProfile] = useState<ParcelProfile | null>(null);
  const [isProfileEdited, setIsProfileEdited] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [pendingSources, setPendingSources] = useState<string[]>([]);
  const profilePromiseRef = useRef<{ id: string; promise: Promise<ParcelProfile> } | null>(null);

  /** Pose un profil complet comme profil de départ, sans source en attente. */
  function poserProfilComplet(full: ParcelProfile) {
    setBaseProfile(full);
    setProfile(full);
    setIsProfileEdited(false);
    setPendingSources([]);
    setProfileLoading(false);
  }

  /** Oublie le profil courant : plus rien à charger, l'indicateur de l'ancienne parcelle s'arrête. */
  function oublierProfil() {
    setProfile(null);
    setBaseProfile(null);
    setIsProfileEdited(false);
    setProfileLoading(false);
    setPendingSources([]);
    profilePromiseRef.current = null;
  }

  function ensureProfile(parcel: RpgFeature): Promise<ParcelProfile> {
    const id = String(parcel.properties.id_parcel);
    if (profilePromiseRef.current && profilePromiseRef.current.id === id) {
      return profilePromiseRef.current.promise;
    }

    const [lon, lat] = centroidOf(parcel.geometry);
    const ha = surfaceParcelleHa(parcel);

    // Même champ, même réponse : un profil complet déjà obtenu est réutilisé tel quel
    const memorise = profilMemorise(id);
    if (memorise && qualiteProfil(memorise) >= QUALITE_MAX) {
      const promise = Promise.resolve(memorise);
      profilePromiseRef.current = { id, promise };
      poserProfilComplet(memorise);
      return promise;
    }

    setProfileLoading(true);
    setPendingSources(["soil", "climate", "relief", "history"]);

    const promise = buildParcelProfile(
      {
        id_parc: id,
        lat,
        lon,
        geometry: parcel.geometry,
        surface_ha: ha,
        culture: parcel.properties.code_cultu,
        gc_rpg: parcel.properties.code_group,
        source: parcel.properties.source ?? null,
      },
      (partial, pending) => {
        if (profilePromiseRef.current?.id !== id) return;
        setProfile(partial);
        setPendingSources(pending);
      },
    ).then((frais) => {
      const full = stabiliserProfil(id, frais);
      if (profilePromiseRef.current?.id === id) poserProfilComplet(full);
      return full;
    });
    // Échec imprévu du calcul du profil : on arrête l'attente (sinon « Calcul en cours » sans fin)
    // et on laisse l'erreur remonter à l'appelant ; un nouveau clic relance le calcul
    promise.catch(() => {
      if (profilePromiseRef.current?.id === id) {
        profilePromiseRef.current = null;
        setPendingSources([]);
        setProfileLoading(false);
      }
    });

    profilePromiseRef.current = { id, promise };
    return promise;
  }

  /** Remplace le profil par une saisie de l'utilisateur. */
  function modifierProfil(updated: ParcelProfile) {
    setProfile(updated);
    setIsProfileEdited(true);
  }

  /** Revient au profil de départ ; renvoie ce profil, ou `null` s'il n'y en a pas. */
  function reinitialiserProfil(): ParcelProfile | null {
    if (!baseProfile) return null;
    setProfile(baseProfile);
    setIsProfileEdited(false);
    return baseProfile;
  }

  /** Identifiant de la parcelle dont le profil est attendu ou chargé. */
  const idProfilCourant = () => profilePromiseRef.current?.id;

  return {
    profile,
    isProfileEdited,
    profileLoading,
    pendingSources,
    ensureProfile,
    oublierProfil,
    modifierProfil,
    reinitialiserProfil,
    idProfilCourant,
  };
}
