/**
 * Catalogue des aides européennes, nationales et régionales, filtré sur la région de la parcelle.
 */
import { useEffect, useState } from "react";
import { ExternalLink, Landmark, Loader2, MapPin, X } from "lucide-react";
import {
  detectParcelRegion,
  EUROPEAN_SUBSIDIES,
  FRENCH_REGIONS,
  NATIONAL_SUBSIDIES,
  REGIONAL_SUBSIDIES,
  type DetectedRegion,
  type SubsidyItem,
  type SubsidyScope,
} from "../lib/data/subsidies";
import { fmt } from "../lib/geo";

interface SubsidiesCardProps {
  lat: number;
  lon: number;
  surfaceHa: number;
  onClose?: () => void;
}

type FilterTab = "all" | SubsidyScope;

const SCOPE_LABELS: Record<SubsidyScope, string> = {
  europe: "Europe · PAC",
  france: "France",
  region: "Région",
};

export default function SubsidiesCard({
  lat,
  lon,
  surfaceHa,
  onClose,
}: Readonly<SubsidiesCardProps>) {
  const [tab, setTab] = useState<FilterTab>("all");
  const [detected, setDetected] = useState<DetectedRegion | null>(null);
  const [detecting, setDetecting] = useState(true);
  const [selectedRegionCode, setSelectedRegionCode] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    setDetecting(true);
    detectParcelRegion(lat, lon)
      .then((res) => {
        if (cancelled) return;
        setDetected(res);
        // Sans région (parcelle hors France), ne pas garder le filtre de la parcelle précédente
        setSelectedRegionCode(res?.regionCode ?? "");
      })
      // Région introuvable : la liste nationale reste affichée, sans plantage
      .catch(() => {
        if (!cancelled) setDetected(null);
      })
      .finally(() => {
        if (!cancelled) setDetecting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lat, lon]);

  const regionalItems = selectedRegionCode
    ? REGIONAL_SUBSIDIES.filter((item) => item.regionCode === selectedRegionCode)
    : REGIONAL_SUBSIDIES;

  const visibleItems: SubsidyItem[] = [
    ...(tab === "all" || tab === "europe" ? EUROPEAN_SUBSIDIES : []),
    ...(tab === "all" || tab === "france" ? NATIONAL_SUBSIDIES : []),
    ...(tab === "all" || tab === "region" ? regionalItems : []),
  ];

  const hasValidSurface = Number.isFinite(surfaceHa) && surfaceHa > 0;

  return (
    <section
      className="block-card subsidies-card"
      aria-label="Aides à la culture mixte"
    >
      <div className="subsidies-head">
        <div>
          <span className="subsidies-eyebrow">
            <Landmark size={13} aria-hidden="true" />
            Soutiens publics · Culture mixte & diversification
          </span>
          <h2 className="subsidies-title">
            Aides européennes, françaises et régionales
          </h2>
        </div>

        {onClose && (
          <button
            type="button"
            className="subsidies-close"
            onClick={onClose}
            aria-label="Fermer le panneau des aides"
            title="Fermer"
          >
            <X size={16} />
          </button>
        )}
      </div>

      <div className="subsidies-toolbar">
        <div className="subsidies-tabs" role="tablist" aria-label="Filtrer par échelle">
          {(
            [
              ["all", "Toutes"],
              ["europe", "Europe (PAC)"],
              ["france", "France"],
              ["region", "Région"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`subsidies-tab${tab === id ? " is-active" : ""}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="subsidies-region-bar">
          {detecting && (
            <span className="subsidies-loc-chip">
              <Loader2 size={13} className="spin" />
              Localisation de la région…
            </span>
          )}
          {!detecting && detected && (
            <span className="subsidies-loc-chip">
              <MapPin size={13} />
              {detected.commune
                ? `${detected.commune} (${detected.departmentCode}) · `
                : ""}
              {detected.regionName}
            </span>
          )}

          <select
            className="subsidies-region-select"
            aria-label="Choisir une région"
            value={selectedRegionCode}
            onChange={(e) => setSelectedRegionCode(e.target.value)}
          >
            <option value="">Toutes les régions (13)</option>
            {FRENCH_REGIONS.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="subsidies-list">
        {visibleItems.map((item) => {
          const estMin =
            hasValidSurface && item.perHaEur
              ? Math.round(item.perHaEur[0] * surfaceHa)
              : null;
          const estMax =
            hasValidSurface && item.perHaEur
              ? Math.round(item.perHaEur[1] * surfaceHa)
              : null;

          return (
            <article key={item.id} className="subsidy-item">
              <div className="subsidy-top">
                <span className={`subsidy-badge scope-${item.scope}`}>
                  {item.scope === "region" && item.regionName
                    ? item.regionName
                    : SCOPE_LABELS[item.scope]}
                </span>
                <span className="subsidy-operator">{item.operator}</span>
              </div>

              <h3 className="subsidy-title">{item.title}</h3>

              <div className="subsidy-amount-row">
                <strong className="subsidy-amount">{item.amountLabel}</strong>
                {estMin !== null && estMax !== null && (
                  <span className="subsidy-estimate">
                    ≈ {estMin.toLocaleString("fr-FR")} à{" "}
                    {estMax.toLocaleString("fr-FR")} €/an pour{" "}
                    {fmt(surfaceHa, 2)} ha
                  </span>
                )}
              </div>

              <p className="subsidy-desc">{item.mixedCropLink}</p>
              <p className="subsidy-cond">
                <strong>Conditions :</strong> {item.conditions}
              </p>

              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="subsidy-link"
              >
                <span>{item.urlLabel}</span>
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            </article>
          );
        })}
      </div>

      <p className="subsidies-footnote">
        Montants indicatifs basés sur la programmation PAC 2023–2027 et les guichets
        nationaux/régionaux en vigueur. Les barèmes définitifs et calendriers de dépôt
        sont publiés chaque campagne sur Telepac, FranceAgriMer et votre Conseil régional.
      </p>
    </section>
  );
}
