"""Microservice local servant les parcelles hors PAC (RPG complété 2023) au format TERRA.

Lancement :
    .venv\\Scripts\\python.exe scripts\\rpg_complement_server.py
"""

from __future__ import annotations

import json
import math
import os
import re
import struct
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
import pyogrio
import uvicorn
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pyproj import Transformer

DEFAULT_FGB_DIR = Path(__file__).resolve().parents[2] / "DATA" / "rpg_complete_2023" / "fgb"
DEFAULT_SHP_DIR = Path(__file__).resolve().parents[2] / "DATA" / "rpg_complete_2023" / "extracted"
DATA_DIR = Path(
    os.environ.get(
        "RPG_DATA_DIR",
        str(DEFAULT_FGB_DIR if DEFAULT_FGB_DIR.exists() else DEFAULT_SHP_DIR),
    )
)
KEEP_COLUMNS = ["id_parc", "surf_ha", "culture", "gc_rpg"]
MAX_FEATURES = 2000
MAX_BBOX_DEG = 0.25  # côté maximal d'une emprise demandée, en degrés


@dataclass
class ShapefileEntry:
    path: Path
    name: str
    bounds: tuple[float, float, float, float]


_INDEX: list[ShapefileEntry] = []
_TO_2154 = Transformer.from_crs("EPSG:4326", "EPSG:2154", always_xy=True)


def _read_shp_bounds(shp_path: Path) -> tuple[float, float, float, float]:
    with open(shp_path, "rb") as f:
        header = f.read(68)
    if len(header) < 68:
        raise ValueError("En-tête Shapefile trop court")
    xmin, ymin, xmax, ymax = struct.unpack("<4d", header[36:68])
    return (float(xmin), float(ymin), float(xmax), float(ymax))


def _bounds_intersect(
    a: tuple[float, float, float, float],
    b: tuple[float, float, float, float],
) -> bool:
    return not (a[2] < b[0] or a[0] > b[2] or a[3] < b[1] or a[1] > b[3])


def _load_index() -> list[ShapefileEntry]:
    entries: list[ShapefileEntry] = []
    if not DATA_DIR.exists():
        print(f"[warn] DATA_DIR introuvable : {DATA_DIR}")
        return entries

    fgb_files = sorted(DATA_DIR.rglob("*.fgb"))
    if fgb_files:
        for fgb in fgb_files:
            try:
                info = pyogrio.read_info(fgb)
                b = info.get("total_bounds")
                if b and len(b) == 4:
                    entries.append(
                        ShapefileEntry(
                            path=fgb,
                            name=fgb.stem,
                            bounds=(float(b[0]), float(b[1]), float(b[2]), float(b[3])),
                        )
                    )
            except Exception as exc:
                print(f"[warn] Erreur lecture en-tête {fgb.name}: {exc}")
        print(f"[ok] {len(entries)} fichiers FlatGeobuf (.fgb) indexés depuis {DATA_DIR}")
        return entries

    for shp in sorted(DATA_DIR.rglob("*.shp")):
        try:
            entries.append(ShapefileEntry(path=shp, name=shp.stem, bounds=_read_shp_bounds(shp)))
        except Exception as exc:
            print(f"[warn] Erreur lecture en-tête {shp.name}: {exc}")

    print(f"[ok] {len(entries)} Shapefiles RPG complété indexés depuis {DATA_DIR}")
    return entries


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _INDEX
    _INDEX = _load_index()
    yield


app = FastAPI(title="TERRA : RPG Complété 2023 (hors PAC)", lifespan=lifespan)

# Origines autorisées : le serveur de développement Vite de TERRA par défaut, d'autres ports via
# RPG_ALLOWED_ORIGINS (liste séparée par des virgules). Seules des origines locales (localhost, 127.0.0.1)
# en http sont retenues : pas de « * », un site tiers ne doit pas pouvoir interroger ce service.
_LOCAL_ORIGIN = re.compile(r"http://(?:localhost|127\.0\.0\.1):\d{1,5}")


def _allowed_origins() -> list[str]:
    brut = os.environ.get(
        "RPG_ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5181,http://127.0.0.1:5181",
    )
    return [o.strip() for o in brut.split(",") if _LOCAL_ORIGIN.fullmatch(o.strip())]


ALLOWED_ORIGINS = _allowed_origins()

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET"],
    allow_headers=["Accept", "Content-Type"],
)


def _to_terra_features(gdf: gpd.GeoDataFrame) -> list[dict[str, Any]]:
    if gdf.empty:
        return []
    if gdf.crs is None:
        gdf = gdf.set_crs("EPSG:2154")
    gdf = gdf.to_crs("EPSG:4326")

    raw = json.loads(gdf.to_json(drop_id=True))
    out: list[dict[str, Any]] = []
    for idx, feat in enumerate(raw.get("features", [])):
        props = feat.get("properties") or {}
        id_parc = str(props.get("id_parc") or f"COMP_{idx}")
        surf_ha = float(props.get("surf_ha") or 0.0)
        culture = str(props.get("culture") or "Parcelle hors PAC").strip()
        gc_rpg = str(props.get("gc_rpg") or "28").strip()
        out.append(
            {
                "type": "Feature",
                "geometry": feat.get("geometry"),
                "properties": {
                    "id_parcel": f"COMP_{id_parc}",
                    "surf_parc": round(surf_ha, 2),
                    "code_cultu": culture,
                    "code_group": gc_rpg,
                    "culture_d1": None,
                    "culture_d2": None,
                    "source": "RPG Complété 2023 (hors PAC)",
                },
            }
        )
    return out


def _emprise_bbox(bbox: str) -> tuple[float, float, float, float] | str:
    """Emprise Lambert 93 d'une bbox « w,s,e,n » en WGS84, ou message d'erreur si elle est invalide ou trop grande."""
    try:
        w, s, e, n = (float(v) for v in bbox.split(","))
    except ValueError:
        return "bbox invalide"
    # Valeurs finies et emprise bornée : une emprise géante ferait lire tous les fichiers
    finies = all(math.isfinite(v) for v in (w, s, e, n))
    if not finies or not (0 < e - w <= MAX_BBOX_DEG and 0 < n - s <= MAX_BBOX_DEG):
        return "bbox invalide ou trop grande"
    coins = [_TO_2154.transform(x, y) for x, y in ((w, s), (e, n), (w, n), (e, s))]
    xs = [c[0] for c in coins]
    ys = [c[1] for c in coins]
    return (min(xs), min(ys), max(xs), max(ys))


def _emprise_point(lon: float, lat: float) -> tuple[float, float, float, float] | str:
    """Petit carré de 20 m autour d'un point WGS84, en Lambert 93, ou message d'erreur."""
    if not (math.isfinite(lon) and math.isfinite(lat)):
        return "lon/lat invalides"
    cx, cy = _TO_2154.transform(lon, lat)
    return (cx - 10.0, cy - 10.0, cx + 10.0, cy + 10.0)


def _lire_parcelles(query_bbox: tuple[float, float, float, float], limit: int) -> list[gpd.GeoDataFrame]:
    """Lit les fichiers régionaux qui recoupent l'emprise, sans dépasser `limit` parcelles au total."""
    candidates = [entry for entry in _INDEX if _bounds_intersect(entry.bounds, query_bbox)]
    frames: list[gpd.GeoDataFrame] = []
    remaining = limit
    for entry in candidates:
        if remaining <= 0:
            break
        try:
            gdf = pyogrio.read_dataframe(entry.path, bbox=query_bbox, columns=KEEP_COLUMNS, max_features=remaining)
        except Exception:
            # Fichier sans toutes les colonnes attendues : lecture complète
            gdf = pyogrio.read_dataframe(entry.path, bbox=query_bbox, max_features=remaining)
        if not gdf.empty:
            frames.append(gdf)
            remaining -= len(gdf)
    return frames


@app.get("/api/rpg-complement")
def get_complement(
    bbox: str | None = Query(default=None, description="w,s,e,n en EPSG:4326"),
    lon: float | None = Query(default=None),
    lat: float | None = Query(default=None),
    limit: int = Query(default=MAX_FEATURES, ge=1, le=5000),
) -> JSONResponse:
    if bbox:
        emprise = _emprise_bbox(bbox)
    elif lon is not None and lat is not None:
        emprise = _emprise_point(lon, lat)
    else:
        emprise = "Fournissez bbox ou lon/lat."
    if isinstance(emprise, str):
        return JSONResponse(status_code=400, content={"error": emprise})

    frames = _lire_parcelles(emprise, limit)
    if not frames:
        return JSONResponse(content={"type": "FeatureCollection", "features": []})

    merged = gpd.GeoDataFrame(pd.concat(frames, ignore_index=True), crs=frames[0].crs)
    return JSONResponse(content={"type": "FeatureCollection", "features": _to_terra_features(merged)})


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8001)
