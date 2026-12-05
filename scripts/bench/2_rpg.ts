import { fetchRpgInBbox, fetchRpgHistory } from "../../src/lib/data/rpg";
import centroid from "@turf/centroid";

const coords: Record<string, [number, number]> = { beauce:[48.2566,1.6125], champagne:[48.93,4.25], picardie:[49.85,2.75], bretagne:[48.52,-4.05], gers:[43.72,0.55], landes:[44.05,-0.85], lorraine:[48.95,6.55], cantal:[45.15,2.75], crau:[43.65,4.95], alsace:[48.2,7.5], vendee:[46.45,-1.0], limagne:[45.9,3.2] };
const out: Record<string, unknown> = {};
for (const [id, [lat, lon]] of Object.entries(coords)) {
  const d = 0.025;
  try {
    const fs = await fetchRpgInBbox([lon - d, lat - d, lon + d, lat + d], 2024, 3000);
    const area: Record<string, number> = {};
    for (const f of fs) area[f.properties.code_cultu] = (area[f.properties.code_cultu] ?? 0) + Number(f.properties.surf_parc ?? 0);
    // 8 plus grandes parcelles de grandes cultures : historique
    const big = [...fs].sort((a, b) => Number(b.properties.surf_parc) - Number(a.properties.surf_parc)).slice(0, 8);
    const hist = [];
    for (const f of big) {
      const [x, y] = centroid(f as never).geometry.coordinates;
      hist.push(await fetchRpgHistory(x, y));
    }
    out[id] = { n: fs.length, area, hist };
    const tot = Object.values(area).reduce((a, b) => a + b, 0);
    console.log(id, fs.length, "parcelles", Object.entries(area).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${Math.round((v / tot) * 100)}%`).join(" "));
  } catch (e) { console.log(id, "ERR", String(e).slice(0, 150)); }
}
await Bun.write(import.meta.dir + "/data/rpg.json", JSON.stringify(out));
