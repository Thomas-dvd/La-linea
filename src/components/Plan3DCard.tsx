import { useEffect, useMemo, useState } from "react";
import { Compass, Layers3 } from "lucide-react";
import type { FeatureCollection } from "geojson";
import type { ParcelGeometry } from "../lib/types";
import { buildPlan, planSpec, type UnifiedRecommendation } from "../lib/plan3d";
import { stripAreas } from "../lib/strips";
import { fmt } from "../lib/geo";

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

      {!mixed && Object.keys(areas).length > 0 && (
        <table className="plan3d-table">
          <thead>
            <tr>
              <th>Espèce</th>
              <th>Surface</th>
              <th>Part</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(areas).map(([n, ha]) => (
              <tr key={n}>
                <td>{n}</td>
                <td>{fmt(ha, 2)} ha</td>
                <td>{fmt((ha / (parcelHa || 1)) * 100)} %</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
