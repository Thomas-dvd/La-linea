/**
 * Suivi de saison d'un champ : étapes à cocher mois par mois, météo de la semaine et conseils, saisie
 * du rendement et historique des campagnes.
 */
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Cloud,
  CloudDrizzle,
  CloudRain,
  CloudSnow,
  CloudSun,
  Snowflake,
  Sun,
  Sunrise,
  type LucideIcon,
} from "lucide-react";
import { estimateAssociationEconomics, PLANTS, type AssociationRecommendation, type ParcelProfile } from "../../Recommendation";
import { economie } from "../lib/decision";
import { etapesSaison, etatsEtapes, moisLabel, type EtatEtape, type Suivi } from "../lib/suivi";
import "./SuiviSaison.css";
import { nombreFr } from "../lib/format";
import { seul } from "../lib/secheresse";

interface SuiviSaisonProps {
  suivi: Suivi;
  assoc: AssociationRecommendation;
  profile: ParcelProfile | null;
  parcelHa: number;
  lat: number;
  lon: number;
  onChange: (s: Suivi) => void;
  onStop: () => void;
}

interface Jour {
  date: string;
  code: number;
  tmin: number;
  tmax: number;
  pluie: number;
}

const ETAT_LABEL: Record<EtatEtape, string> = {
  faite: "Fait",
  maintenant: "C'est le moment",
  bientot: "Prochaine étape",
  "plus-tard": "Plus tard",
  "en-retard": "À rattraper",
};

const PLANT_BY_ID = new Map(PLANTS.map((p) => [p.id, p]));
const ORDRE_GEL = { sensible: 0, moderee: 1, resistante: 2 } as const;
const liste = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} et ${xs[xs.length - 1]}` : (xs[0] ?? ""));

/** Ce que le gel veut dire pour ce mélange : les espèces qui le craignent le plus (tolérance des fiches plantes). */
function messageGel(assoc: AssociationRecommendation): string {
  const esp = assoc.species
    .map((s) => ({ nom: s.common_name.toLowerCase(), tol: PLANT_BY_ID.get(s.id)?.frost_tolerance }))
    .filter((e): e is { nom: string; tol: keyof typeof ORDRE_GEL } => !!e.tol);
  if (!esp.length) return "Pas de semis ni de passage d'outil ce jour-là.";
  const min = Math.min(...esp.map((e) => ORDRE_GEL[e.tol]));
  const fragiles = esp.filter((e) => ORDRE_GEL[e.tol] === min).map((e) => e.nom);
  const autres = esp.filter((e) => ORDRE_GEL[e.tol] > min).map((e) => e.nom);
  if (!autres.length) {
    return min === 2
      ? "Les espèces du mélange résistent au gel ; évitez seulement de passer avec un outil ce jour-là."
      : `${liste(fragiles)} ${fragiles.length > 1 ? "craignent" : "craint"} le gel : surveillez la levée après ce gel.`;
  }
  return `${liste(fragiles)} ${fragiles.length > 1 ? "sont plus sensibles" : "est plus sensible"} au gel que ${liste(autres)} : surveillez la levée après ce gel.`;
}

const nf = (n: number, d = 0) => nombreFr(n, d, "0");
/** Classe d'un jour de prévision : gel marqué d'abord, puis forte pluie. */
function classeJour(tmin: number, pluie: number): string {
  if (tmin <= -2) return "is-gel";
  return pluie >= 15 ? "is-pluie" : "";
}

const jourCourt = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "");
const jourLong = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long" });

/** Codes météo WMO utilisés par Open-Meteo */
function icone(code: number): LucideIcon {
  if (code === 0) return Sun;
  if (code <= 2) return CloudSun;
  if (code <= 48) return Cloud;
  if (code <= 57) return CloudDrizzle;
  if (code <= 67 || (code >= 80 && code <= 82)) return CloudRain;
  if (code <= 77 || code === 85 || code === 86) return CloudSnow;
  return CloudRain;
}

/**
 * Ce que la météo de la semaine change pour le travail au champ.
 * La prévision se trompe parfois ; un tracteur dans la boue, jamais : d'où la marge sur les jours secs.
 */
function conseilsMeteo(jours: Jour[], assoc: AssociationRecommendation): { ton: "alerte" | "ok"; texte: string }[] {
  const out: { ton: "alerte" | "ok"; texte: string }[] = [];
  const gel = jours.find((j) => j.tmin <= -2);
  if (gel) out.push({ ton: "alerte", texte: `Gel ${jourLong(gel.date)} (${nf(gel.tmin)} °C). ${((m) => m.charAt(0).toUpperCase() + m.slice(1))(messageGel(assoc))}` });
  const forte = jours.find((j) => j.pluie >= 15);
  if (forte)
    out.push({
      ton: "alerte",
      texte: `Forte pluie ${jourLong(forte.date)} : ${nf(forte.pluie)} mm. Laissez ressuyer le sol avant de passer avec un outil.`,
    });
  // Trois jours de suite presque secs : fenêtre pour semer ou passer la herse étrille
  for (let i = 0; i + 2 < jours.length; i++) {
    if (jours.slice(i, i + 3).every((j) => j.pluie < 1 && j.tmin > -2)) {
      out.push({
        ton: "ok",
        texte: `Fenêtre sèche de ${jourLong(jours[i].date)} à ${jourLong(jours[i + 2].date)} : bon moment pour un passage d'outil.`,
      });
      break;
    }
  }
  return out;
}

/** Étiquette du bloc « maintenant » selon l'état de l'étape mise en avant. */
function libelleMaintenant(etat: string, mois: number[]): string {
  if (etat === "maintenant") return "À faire ce mois-ci";
  if (etat === "en-retard") return "À rattraper";
  return `Prochaine étape · ${moisLabel(mois)}`;
}

/** Vrai pour un nombre strictement positif ; faux pour 0, un négatif ou NaN. */
function estPositif(n: number): boolean {
  return n > 0;
}

export default function SuiviSaison({ suivi, assoc, profile, parcelHa, lat, lon, onChange, onStop }: Readonly<SuiviSaisonProps>) {
  const debutCampagne = suivi.campagne ?? suivi.depuis;
  const moisRef = new Date(debutCampagne).getMonth() + 1;
  const etapes = useMemo(() => etapesSaison(assoc, parcelHa, profile, moisRef), [assoc, parcelHa, profile, moisRef]);
  const moisCourant = new Date().getMonth() + 1;
  const etats = etatsEtapes(etapes, suivi.faites, moisCourant);
  const iFocus = Math.max(
    0,
    etats.findIndex((e) => e === "maintenant" || e === "en-retard" || e === "bientot"),
  );
  const focus = etapes[iFocus];
  const nbFaites = etats.filter((e) => e === "faite").length;
  const prevu = useMemo(() => economie(assoc, undefined, profile).rendementQha, [assoc, profile]);
  // Chaque espèce seule et dans le mélange, sur la même surface (module économie de TERRA)
  const especes = useMemo(
    () => (profile ? estimateAssociationEconomics(assoc, profile, 1).speciesBreakdown.filter((b) => b.harvested) : []),
    [assoc, profile],
  );
  const totalRelatif = especes.reduce((acc, b) => acc + (b.pureYieldQha > 0 ? b.mixYieldQha / b.pureYieldQha : 0), 0);
  const [saisie, setSaisie] = useState(suivi.rendementQha != null ? String(suivi.rendementQha) : "");
  useEffect(() => {
    if (suivi.rendementQha == null) setSaisie("");
  }, [suivi.rendementQha]);

  const [jours, setJours] = useState<Jour[] | null>(null);
  const [meteoErr, setMeteoErr] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
      "&daily=weather_code,temperature_2m_min,temperature_2m_max,precipitation_sum&timezone=Europe%2FParis&forecast_days=7";
    fetch(url, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        const t = d.daily;
        setJours(
          (t.time as string[]).map((date, i) => ({
            date,
            code: t.weather_code[i],
            tmin: t.temperature_2m_min[i] ?? Number.NaN,
            tmax: t.temperature_2m_max[i] ?? Number.NaN,
            pluie: t.precipitation_sum[i] ?? 0,
          })),
        );
      })
      .catch((e) => {
        if ((e as Error).name !== "AbortError") setMeteoErr(true);
      });
    return () => ctrl.abort();
  }, [lat, lon]);
  const conseils = jours ? conseilsMeteo(jours, assoc) : [];

  const cocher = (id: string) => {
    const faites = { ...suivi.faites };
    if (faites[id]) delete faites[id];
    else faites[id] = new Date().toISOString();
    onChange({ ...suivi, faites });
  };
  const valeur = Number(saisie.replace(",", "."));
  const ecart = prevu && suivi.rendementQha ? Math.round(((suivi.rendementQha - prevu) / prevu) * 100) : null;

  return (
    <section className="ss" aria-label="Suivi de saison">
      <header className="ss-head">
        <span className="ss-kicker">
          Suivi de saison · depuis le {new Date(suivi.depuis).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}
        </span>
        <h2>{suivi.assocName}</h2>
        <div className="ss-progress" aria-label={`${nbFaites} étapes sur ${etapes.length}`}>
          <div style={{ width: `${(nbFaites / etapes.length) * 100}%` }} />
        </div>
        <p className="ss-progress-text">
          {nbFaites} étape{nbFaites > 1 ? "s" : ""} sur {etapes.length}
        </p>
      </header>

      {/* Ce qu'il y a à faire maintenant */}
      {focus && etats[iFocus] !== "faite" && (
        <div className={`ss-now ss-now-${etats[iFocus]}`}>
          <span className="ss-now-tag">
            {libelleMaintenant(etats[iFocus], focus.mois)}
          </span>
          <h3>{focus.titre}</h3>
          <p>{focus.detail}</p>
          {!focus.saisie && (
            <button type="button" className="ss-done-btn" onClick={() => cocher(focus.id)}>
              <Check size={16} /> J'ai fait
            </button>
          )}
        </div>
      )}

      {/* Météo de la semaine sur le champ */}
      <div className="ss-block">
        <h3 className="ss-h">La météo sur votre champ</h3>
        {jours ? (
          <>
            <ol className="ss-days">
              {jours.map((j) => {
                const I = j.tmin <= -2 ? Snowflake : icone(j.code);
                return (
                  <li key={j.date} className={classeJour(j.tmin, j.pluie)}>
                    <span className="ss-day">{jourCourt(j.date)}</span>
                    <I size={20} />
                    <span className="ss-temp">
                      {Number.isFinite(j.tmax) ? `${nf(j.tmax)}°` : "n.d."}{" "}
                      <small>{Number.isFinite(j.tmin) ? `${nf(j.tmin)}°` : ""}</small>
                    </span>
                    <span className="ss-rain">{j.pluie >= 0.5 ? `${nf(j.pluie, 1)} mm` : "0 mm"}</span>
                  </li>
                );
              })}
            </ol>
            {conseils.length > 0 && (
              <ul className="ss-advice">
                {conseils.map((c) => (
                  <li key={c.texte} className={`is-${c.ton}`}>
                    {c.ton === "alerte" ? <AlertTriangle size={16} /> : <Sunrise size={16} />}
                    {c.texte}
                  </li>
                ))}
              </ul>
            )}
            <p className="ss-source">Prévisions Open-Meteo pour le centre du champ, mises à jour chaque heure.</p>
          </>
        ) : (
          <p className="ss-muted">{meteoErr ? "Météo indisponible pour le moment." : "Chargement de la météo…"}</p>
        )}
      </div>

      {/* Le calendrier de la saison */}
      <div className="ss-block">
        <h3 className="ss-h">Votre saison, étape par étape</h3>
        <ol className="ss-steps">
          {etapes.map((e, i) => (
            <li key={e.id} className={`ss-step is-${etats[i]}`}>
              <button
                type="button"
                className="ss-check"
                onClick={() => !e.saisie && cocher(e.id)}
                aria-pressed={etats[i] === "faite"}
                aria-label={etats[i] === "faite" ? `Annuler : ${e.titre}` : `Marquer comme fait : ${e.titre}`}
                disabled={e.saisie}
              >
                {etats[i] === "faite" ? <Check size={14} /> : i + 1}
              </button>
              <div className="ss-step-body">
                <div className="ss-step-top">
                  <strong>{e.titre}</strong>
                  <span className="ss-when">{moisLabel(e.mois)}</span>
                </div>
                <span className={`ss-state ss-state-${etats[i]}`}>{ETAT_LABEL[etats[i]]}</span>
                {e.saisie && (
                  <div className="ss-yield">
                    <label>
                      Mon rendement
                      <span className="ss-yield-input">
                        <input
                          inputMode="decimal"
                          aria-label="Mon rendement en quintaux par hectare"
                          value={saisie}
                          onChange={(ev) => setSaisie(ev.target.value)}
                          placeholder="0"
                        />
                        q/ha
                      </span>
                    </label>
                    <button
                      type="button"
                      className="ss-done-btn"
                      disabled={!estPositif(valeur)}
                      onClick={() =>
                        onChange({
                          ...suivi,
                          rendementQha: valeur,
                          faites: { ...suivi.faites, [e.id]: new Date().toISOString() },
                        })
                      }
                    >
                      Enregistrer
                    </button>
                    {especes.length > 1 && (
                      <div className="ss-compare">
                        <p className="ss-compare-title">Culture seule ou mélange, sur la même surface</p>
                        <ul>
                          {especes.map((b) => (
                            <li key={b.speciesId}>
                              <span>{b.commonName}</span>
                              <span>
                                {seul(b.commonName)} {nf(b.pureYieldQha, 1)} q/ha → dans le mélange <strong>{nf(b.mixYieldQha, 1)} q/ha</strong>{" "}
                                <small>({nf((b.mixYieldQha / b.pureYieldQha) * 100)} %)</small>
                              </span>
                            </li>
                          ))}
                        </ul>
                        <p className="ss-compare-total">
                          Ensemble : <strong>{nf(totalRelatif * 100)} %</strong> de ce que donneraient{" "}
                          {especes.length > 2 ? "ces cultures" : "les deux cultures"} seules sur la même surface
                          {totalRelatif > 1 ? `, soit ${nf((totalRelatif - 1) * 100)} % de production en plus (prévision).` : "."}
                        </p>
                      </div>
                    )}
                    <p className="ss-yield-cmp">
                      {prevu != null ? <>Prévision TERRA : {nf(prevu, 1)} q/ha.</> : "Pas de prévision pour ce champ."}
                      {ecart != null && (
                        <strong className={ecart >= 0 ? "is-pos" : "is-neg"}>
                          {" "}
                          Vous : {nf(suivi.rendementQha as number, 1)} q/ha ({ecart >= 0 ? "+" : "−"}
                          {Math.abs(ecart)} %).
                        </strong>
                      )}
                    </p>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>

      {nbFaites === etapes.length && (
        <div className="ss-block ss-end">
          <h3 className="ss-h">Saison terminée</h3>
          <p>
            Toutes les étapes sont faites. Commencez la saison suivante sur ce champ : les étapes repartent à zéro et votre
            rendement est gardé dans l'historique.
          </p>
          <button
            type="button"
            className="ss-done-btn"
            onClick={() =>
              onChange({
                ...suivi,
                historique: [
                  ...(suivi.historique ?? []),
                  { annee: new Date(debutCampagne).getFullYear(), rendementQha: suivi.rendementQha },
                ],
                faites: {},
                rendementQha: null,
                campagne: new Date().toISOString(),
              })
            }
          >
            Commencer une nouvelle saison
          </button>
        </div>
      )}

      {!!suivi.historique?.length && (
        <div className="ss-block">
          <h3 className="ss-h">Saisons précédentes</h3>
          <ul className="ss-history">
            {suivi.historique.map((h, i) => (
              <li key={`${h.annee}-${i}`}>
                <span>Campagne {h.annee}</span>
                <strong>{h.rendementQha != null ? `${nf(h.rendementQha, 1)} q/ha` : "rendement non saisi"}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      <button type="button" className="ss-stop" onClick={onStop}>
        Arrêter le suivi de ce champ
      </button>
    </section>
  );
}
