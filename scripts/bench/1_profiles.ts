const THOMAS = process.env.THOMAS_DIR ?? "../thomas"; const { buildParcelProfile } = await import(THOMAS + "/Soildata/profile.ts");
const SITES: { id: string; region: string; lat: number; lon: number }[] = [
  { id: "beauce", region: "Beauce (Eure-et-Loir)", lat: 48.2566, lon: 1.6125 },
  { id: "champagne", region: "Champagne crayeuse (Marne)", lat: 48.93, lon: 4.25 },
  { id: "picardie", region: "Santerre (Somme)", lat: 49.85, lon: 2.75 },
  { id: "bretagne", region: "Léon (Finistère)", lat: 48.52, lon: -4.05 },
  { id: "gers", region: "Coteaux du Gers", lat: 43.72, lon: 0.55 },
  { id: "landes", region: "Landes de Gascogne", lat: 44.05, lon: -0.85 },
  { id: "lorraine", region: "Plateau lorrain (Moselle)", lat: 48.95, lon: 6.55 },
  { id: "cantal", region: "Cantal (moyenne montagne)", lat: 45.15, lon: 2.75 },
  { id: "crau", region: "Provence (Bouches-du-Rhône)", lat: 43.65, lon: 4.95 },
  { id: "alsace", region: "Plaine d'Alsace", lat: 48.2, lon: 7.5 },
  { id: "vendee", region: "Plaine de Vendée", lat: 46.45, lon: -1.0 },
  { id: "limagne", region: "Limagne (Puy-de-Dôme)", lat: 45.9, lon: 3.2 },
];
const out: Record<string, unknown> = {};
for (const s of SITES) {
  try {
    const p = await buildParcelProfile({ lat: s.lat, lon: s.lon, id_parc: s.id } as never);
    out[s.id] = { region: s.region, profile: p };
    const h = (p as any).history?.rotation_history ?? [];
    console.log(s.id, "ph", (p as any).soil?.ph, "rain", (p as any).climate?.precipitation?.annual_mm, "hist", h.map((x: any) => x.year + ":" + x.code_cultu).join(","));
  } catch (e) { console.log(s.id, "ERR", String(e).slice(0, 200)); }
  await Bun.sleep(1500);
}
await Bun.write(import.meta.dir + "/data/profiles.json", JSON.stringify(out, null, 1));
