"""Construit les tuiles vectorielles des parcelles hors PAC (RPG complété 2023, INRAE) pour la carte TERRA.

Étapes :
    1. télécharger les régions :  python3 scripts/download_rpg_complete.py --out data/rpg_complete_2023
    2. construire les tuiles :     python3 scripts/build_rpg_complement_tiles.py data/rpg_complete_2023/extracted out/
    3. publier :                   vercel blob put out/rpg_complement_2023.pmtiles --pathname tiles/rpg_complement_2023.pmtiles --access public --multipart --force

Dépendances : pyogrio (lecture des Shapefiles, reprojection) et tippecanoe (brew install tippecanoe).
Le fichier PMTiles produit est lu directement par la carte (requêtes HTTP par plage), sans serveur.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pyogrio

LAYER = "parcels"
# Attributs conservés (noms courts pour alléger les tuiles)
FIELDS = {
    "id_parc": "id",
    "surf_ha": "ha",
    "culture": "cult",
    "gc_rpg": "grp",
    "proba": "p",
    "rpg22_cult": "h22",
    "rpg21_cult": "h21",
    "rpg20_cult": "h20",
    "rpg19_cult": "h19",
    "rpg18_cult": "h18",
}


def clean(v):
    if v is None:
        return None
    if isinstance(v, float):
        if v != v:  # NaN
            return None
        return round(v, 2)
    s = str(v).strip()
    return s or None


def export_region(shp: Path, out: Path) -> int:
    """Écrit une région en GeoJSON ligne à ligne (WGS84), attributs réduits."""
    import geopandas as gpd  # import tardif : seulement pour la reprojection

    cols = [c for c in FIELDS if c in pyogrio.read_info(shp)["fields"]]
    gdf = pyogrio.read_dataframe(shp, columns=cols)
    if gdf.crs is None:
        gdf = gdf.set_crs("EPSG:2154")
    gdf = gpd.GeoDataFrame(gdf).to_crs("EPSG:4326")
    n = 0
    with out.open("w", encoding="utf-8") as f:
        for row, geom in zip(gdf[cols].itertuples(index=False), gdf.geometry):
            if geom is None or geom.is_empty:
                continue
            props = {FIELDS[c]: clean(v) for c, v in zip(cols, row)}
            props = {k: v for k, v in props.items() if v is not None}
            f.write(json.dumps({"type": "Feature", "geometry": geom.__geo_interface__, "properties": props}, separators=(",", ":")))
            f.write("\n")
            n += 1
    return n


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    src, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    if not shutil.which("tippecanoe"):
        sys.exit("tippecanoe introuvable : brew install tippecanoe")
    out_dir.mkdir(parents=True, exist_ok=True)
    work = out_dir / "geojsonseq"
    work.mkdir(exist_ok=True)

    inputs: list[Path] = []
    for shp in sorted(src.rglob("*.shp")):
        dest = work / f"{shp.stem}.geojsonl"
        if not dest.exists():
            n = export_region(shp, dest)
            print(f"[export] {shp.stem} : {n} parcelles")
        inputs.append(dest)
    if not inputs:
        sys.exit(f"Aucun Shapefile dans {src}")

    target = out_dir / "rpg_complement_2023.pmtiles"
    cmd = [
        "tippecanoe", "-o", str(target), "--force",
        "-l", LAYER, "-n", "RPG complété 2023 (hors PAC)",
        "-A", "RPG complété 2023, INRAE US ODR (Licence Ouverte)",
        "-Z12", "-z14",
        "--buffer=0",  # pas de recouvrement entre tuiles : surfaces exactes au clic
        "--no-feature-limit", "--no-tile-size-limit",
        "--read-parallel", "--hilbert",
        *map(str, inputs),
    ]
    print("[tippecanoe]", " ".join(cmd[:12]), "…")
    subprocess.run(cmd, check=True)
    print(f"[ok] {target} ({target.stat().st_size / 1e6:.1f} Mo)")


if __name__ == "__main__":
    main()
