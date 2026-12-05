import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ClipboardList, Compass, Layers3, Package, Ruler } from "lucide-react";
import type { FeatureCollection } from "geojson";
import type { ParcelGeometry } from "../lib/types";
import { buildPlan, planSpec, type UnifiedRecommendation } from "../lib/plan3d";
import { stripAreas } from "../lib/strips";
import { fmt } from "../lib/geo";
import { implantation, monthsLabel } from "../lib/implantation";

interface Plan3DCardProps {
  geometry: ParcelGeometry;
  parcelHa: number;
  slopePct: number | null;
  aspectDeg: number | null;
  choice: UnifiedRecommendation;
  onStripsChange: (strips: FeatureCollection | null) => void;
}

export default function Plan3DCard({ geometry, parcelHa, slopePct, aspectDeg, choice, onStripsChange }: Plan3DCardProps) {
  const spec = useMemo(() => planSpec(choice), [choice]);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [bearing, setBearing] = useState<number | null>(null);

  // Bandes perpendiculaires à la pente (courbes de niveau) dès 2 % de pente
  const autoBearing = aspectDeg != null && (slopePct ?? 0) > 2 ? (aspectDeg + 90) % 180 : 0;
  const effBearing = bearing ?? autoBearing;

  const plan = useMemo(() => buildPlan(geometry, spec, widths, effBearing), [geometry, spec, widths, effBearing]);
  const widthOf = (id: string, def: number) => widths[id] ?? def;
  const mixed = spec.members.every((m) => widthOf(m.id, m.defaultWidthM) === 0);
  const areas = useMemo(() => (mixed ? {} : stripAreas(plan)), [plan, mixed]);
  const fiche = useMemo(() => implantation(choice, spec, mixed, areas, parcelHa), [choice, spec, mixed, areas, parcelHa]);

  useEffect(() => {
    onStripsChange(plan);
  }, [plan, onStripsChange]);
  useEffect(() => () => onStripsChange(null), [onStripsChange]);

  const single = choice.kind === "simple";
  const maxW = spec.maraichage ? 4 : 36;
  const step = spec.maraichage ? 0.2 : 1.5;

  return (
    <section className="block-card plan3d-card" aria-label="Plan 3D de la parcelle">
      <h3 className="reco-section-title">
        <Layers3 size={16} />
        <span>Plan 3D sur la parcelle · {spec.label}</span>
      </h3>
      <p className="plan3d-text">
        {single
          ? "Culture simple : tout le polygone de la parcelle est semé, à la hauteur de la plante."
          : mixed
            ? "Semis en mélange : toutes les espèces sont semées ensemble sur tout le polygone (rangs fins alternés sur la carte pour les distinguer). Vous pouvez aussi passer en bandes."
            : `Disposition « ${spec.layout} » : bandes découpées sur tout le contour de la parcelle, orientées perpendiculairement à la pente si elle dépasse 2 %.`}
      </p>

      <div className="plan3d-legend">
        {spec.members.map((m) => (
          <span key={m.id}>
            <i style={{ background: m.color }} />
            {m.name}
            {m.role ? ` (${m.role})` : ""} · {fmt(m.heightM, 1)} m
            {areas[m.name] ? ` · ${fmt(areas[m.name], 2)} ha` : ""}
          </span>
        ))}
        <small>Hauteurs ×4 sur la carte pour la lisibilité</small>
      </div>

      {!single && (
        <div className="plan3d-controls">
          {spec.members.map((m) => {
            const w = widthOf(m.id, m.defaultWidthM);
            return (
              <label className="plan3d-range" key={m.id}>
                <span>
                  Largeur de bande · {m.name} : {w ? `${fmt(w, 1)} m` : "mélange"}
                </span>
                <input
                  type="range"
                  min={0}
                  max={maxW}
                  step={step}
                  value={w}
                  onChange={(e) => setWidths({ ...widths, [m.id]: +e.target.value })}
                />
              </label>
            );
          })}
          {!mixed && (
            <label className="plan3d-range">
              <span>
                <Compass size={12} /> Orientation des bandes : {fmt(effBearing)}° {bearing == null ? "(auto)" : ""}
              </span>
              <input type="range" min={0} max={179} value={effBearing} onChange={(e) => setBearing(+e.target.value)} />
            </label>
          )}
        </div>
      )}

      <div className="impl-block">
        <h3 className="reco-section-title">
          <ClipboardList size={16} />
          <span>Fiche d'implantation pour cette parcelle</span>
        </h3>

        <div className="impl-kpis">
          <div>
            <Ruler size={15} />
            <small>Surface</small>
            <strong>{fmt(parcelHa, 2)} ha</strong>
          </div>
          <div>
            <CalendarDays size={15} />
            <small>{fiche.couvert ? "Semis" : "Semis · récolte"}</small>
            <strong>
              {monthsLabel(fiche.fenetreSemis)}
              {!fiche.couvert && fiche.fenetreRecolte.length ? ` · ${monthsLabel(fiche.fenetreRecolte)}` : ""}
            </strong>
          </div>
          <div>
            <Package size={15} />
            <small>Semences à commander</small>
            <strong>{fiche.totalKg > 0 ? `${fmt(fiche.totalKg, 0)} kg` : "Plants"}</strong>
          </div>
        </div>

        <table className="impl-table">
          <thead>
            <tr>
              <th>Espèce</th>
              <th>Surface</th>
              <th>Dose</th>
              <th>Quantité</th>
              <th>Profondeur</th>
              <th>Semis</th>
            </tr>
          </thead>
          <tbody>
            {fiche.rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <i style={{ background: r.color }} />
                  {r.name}
                </td>
                <td>
                  {fmt(r.surfaceHa, 2)} ha
                  {!mixed && parcelHa > 0 ? ` (${fmt((r.surfaceHa / parcelHa) * 100)} %)` : ""}
                </td>
                <td>{r.dose}</td>
                <td>
                  <b>{r.quantite}</b>
                </td>
                <td>{r.depthCm != null ? `${fmt(r.depthCm, 1)} cm` : "—"}</td>
                <td>{monthsLabel(r.semis)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <ol className="impl-steps">
          {fiche.etapes.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ol>
        <p className="impl-note">
          {mixed && spec.members.length > 1
            ? "Mélange en substitution : chaque espèce à sa dose pure divisée par le nombre d'espèces. "
            : ""}
          Doses repères des guides techniques (Arvalis, Terres Inovia, ITAB), à ajuster avec votre semencier selon le
          poids de mille grains et la date de semis.
        </p>
      </div>
    </section>
  );
}
