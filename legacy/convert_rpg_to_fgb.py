"""Convertit les 22 Shapefiles RPG complété 2023 en FlatGeobuf (.fgb) avec index spatial R-tree.

Avantages :
- 1 seul fichier par région (au lieu de 7 fichiers .shp/.dbf/.shx/...)
- Uniquement les 4 colonnes utiles (id_parc, surf_ha, culture, gc_rpg)
- Index spatial intégré -> requêtes bbox en ~10-30 ms

Usage :
    .venv\\Scripts\\python.exe scripts\\convert_rpg_to_fgb.py
"""

from __future__ import annotations

import os
import time
from pathlib import Path

import pyogrio

DEFAULT_SRC = Path(__file__).resolve().parents[2] / "DATA" / "rpg_complete_2023" / "extracted"
DEFAULT_DST = Path(__file__).resolve().parents[2] / "DATA" / "rpg_complete_2023" / "fgb"
KEEP_COLUMNS = ["id_parc", "surf_ha", "culture", "gc_rpg"]


def main() -> None:
    src_dir = Path(os.environ.get("RPG_SRC_DIR", str(DEFAULT_SRC)))
    dst_dir = Path(os.environ.get("RPG_FGB_DIR", str(DEFAULT_DST)))
    dst_dir.mkdir(parents=True, exist_ok=True)

    shp_files = sorted(src_dir.rglob("*.shp"))
    if not shp_files:
        print(f"[erreur] Aucun .shp trouvé dans {src_dir}")
        return

    print(f"Conversion de {len(shp_files)} Shapefiles vers {dst_dir}...\n")
    t_total = time.time()
    total_bytes = 0

    for i, shp in enumerate(shp_files, 1):
        out_path = dst_dir / f"{shp.stem}.fgb"
        if out_path.exists() and out_path.stat().st_size > 0:
            total_bytes += out_path.stat().st_size
            print(f"[{i:02d}/{len(shp_files)}] [skip] {out_path.name}")
            continue

        t0 = time.time()
        try:
            gdf = pyogrio.read_dataframe(shp, columns=KEEP_COLUMNS)
        except Exception:
            gdf = pyogrio.read_dataframe(shp)
        pyogrio.write_dataframe(gdf, out_path, driver="FlatGeobuf")
        size_mb = out_path.stat().st_size / (1024 * 1024)
        total_bytes += out_path.stat().st_size
        print(f"[{i:02d}/{len(shp_files)}] {out_path.name} ({len(gdf):,} parcelles, {size_mb:.1f} Mo) en {time.time() - t0:.1f}s")

    print(f"\nTerminé en {time.time() - t_total:.1f}s — taille totale FGB : {total_bytes / (1024**3):.2f} Go")


if __name__ == "__main__":
    main()
