"""Download (and optionally extract/merge) all regional files of RPG complété from Recherche Data Gouv.

Usage examples:
    python scripts/download_rpg_complete.py --list
    python scripts/download_rpg_complete.py --regions 94
    python scripts/download_rpg_complete.py
    python scripts/download_rpg_complete.py --merge --format parquet
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.parse
import urllib.request
import zipfile
from dataclasses import dataclass
from pathlib import Path

BASE_URL = "https://entrepot.recherche.data.gouv.fr"


# Seul hôte que ce script a le droit d'interroger
HOTES_AUTORISES = {"entrepot.recherche.data.gouv.fr"}


def _exiger_https(url: str) -> str:
    """N'ouvre que des adresses https vers un hôte connu : urllib accepte aussi file:// ou ftp://, qu'on refuse ici."""
    adresse = urllib.parse.urlparse(url)
    if adresse.scheme != "https" or adresse.hostname not in HOTES_AUTORISES:
        raise ValueError(f"Adresse refusée (https vers {', '.join(sorted(HOTES_AUTORISES))} attendu) : {url}")
    return url


def _ouvrir_https(req: urllib.request.Request, timeout: float, context=None):
    """Ouvre la requête avec un client limité à https : pas de file://, ftp:// ni http://, même après une redirection."""
    client = urllib.request.OpenerDirector()
    for gestionnaire in (
        urllib.request.HTTPSHandler(context=context),
        urllib.request.HTTPDefaultErrorHandler(),
        urllib.request.HTTPRedirectHandler(),
        urllib.request.HTTPErrorProcessor(),
        urllib.request.UnknownHandler(),
    ):
        client.add_handler(gestionnaire)
    return client.open(req, timeout=timeout)


DEFAULT_DATAVERSE = "rpg_complete_2023"
CHUNK_SIZE = 1024 * 1024  # 1 MiB


@dataclass
class DataFile:
    file_id: int
    filename: str
    filesize: int
    dataset_doi: str


def api_get_json(path: str) -> dict:
    url = f"{BASE_URL}{path}"
    req = urllib.request.Request(_exiger_https(url), headers={"User-Agent": "rpg-complete-downloader/1.0"})
    with _ouvrir_https(req, 60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def list_dataverse_files(dataverse: str, include_pdf: bool = False) -> list[DataFile]:
    contents = api_get_json(f"/api/dataverses/{urllib.parse.quote(dataverse)}/contents")
    datasets = [item for item in contents.get("data", []) if item.get("type") == "dataset"]

    files: list[DataFile] = []
    seen_pdf = False

    for ds in datasets:
        doi = f"{ds['protocol']}:{ds['authority']}/{ds['identifier']}"
        encoded_doi = urllib.parse.quote(doi, safe="")
        ds_info = api_get_json(f"/api/datasets/:persistentId/?persistentId={encoded_doi}")
        ds_files = ds_info.get("data", {}).get("latestVersion", {}).get("files", [])

        for entry in ds_files:
            df = entry.get("dataFile", {})
            filename = df.get("filename", "")
            # Archives ZIP, plus la première notice PDF si demandée
            is_pdf = include_pdf and not seen_pdf and filename.lower().endswith(".pdf")
            if filename.lower().endswith(".zip") or is_pdf:
                seen_pdf = seen_pdf or is_pdf
                files.append(
                    DataFile(
                        file_id=df["id"],
                        filename=filename,
                        filesize=df.get("filesize", 0),
                        dataset_doi=doi,
                    )
                )

    files.sort(key=lambda f: f.filename)
    return files


def format_size(num_bytes: int) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if num_bytes < 1024 or unit == "GB":
            return f"{num_bytes:.1f} {unit}"
        num_bytes /= 1024
    return f"{num_bytes:.1f} GB"


def download_file(df: DataFile, dest_dir: Path) -> Path:
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_path = dest_dir / df.filename

    if dest_path.exists() and (df.filesize == 0 or dest_path.stat().st_size == df.filesize):
        print(f"[skip] {df.filename} (déjà téléchargé, {format_size(dest_path.stat().st_size)})")
        return dest_path

    part_path = dest_path.with_suffix(dest_path.suffix + ".part")
    url = f"{BASE_URL}/api/access/datafile/{df.file_id}"
    req = urllib.request.Request(_exiger_https(url), headers={"User-Agent": "rpg-complete-downloader/1.0"})

    downloaded = 0
    with _ouvrir_https(req, 120) as resp, open(part_path, "wb") as out:
        total = int(resp.headers.get("Content-Length") or df.filesize or 0)
        while True:
            chunk = resp.read(CHUNK_SIZE)
            if not chunk:
                break
            out.write(chunk)
            downloaded += len(chunk)
            if total > 0:
                pct = downloaded * 100 / total
                print(
                    f"\r[dl]   {df.filename}: {format_size(downloaded)} / {format_size(total)} ({pct:5.1f}%)",
                    end="",
                    flush=True,
                )
            else:
                print(f"\r[dl]   {df.filename}: {format_size(downloaded)}", end="", flush=True)

    part_path.replace(dest_path)
    print()
    return dest_path


def extract_zip(zip_path: Path, extract_root: Path) -> Path:
    target_dir = extract_root / zip_path.stem
    marker = target_dir / ".extracted"
    if marker.exists():
        print(f"[skip] {zip_path.name} (déjà extrait)")
        return target_dir

    target_dir.mkdir(parents=True, exist_ok=True)
    print(f"[unzip] {zip_path.name} -> {target_dir}")
    with zipfile.ZipFile(zip_path, "r") as zf:
        zf.extractall(target_dir)
    marker.write_text("ok", encoding="utf-8")
    return target_dir


def merge_extracted(extract_root: Path, output_path: Path, fmt: str) -> None:
    try:
        import geopandas as gpd
        import pandas as pd
    except ImportError:
        print(
            "\n[erreur] La fusion nécessite 'geopandas' (et 'pyarrow' pour GeoParquet).\n"
            "Installez-les avec : pip install geopandas pyogrio pyarrow",
            file=sys.stderr,
        )
        sys.exit(1)

    vector_files = sorted(extract_root.rglob("*.gpkg")) + sorted(extract_root.rglob("*.shp"))
    if not vector_files:
        print(f"[erreur] Aucun fichier .gpkg ou .shp trouvé dans {extract_root}", file=sys.stderr)
        sys.exit(1)

    print(f"\n[merge] Fusion de {len(vector_files)} fichiers vers {output_path}...")
    frames = []
    for vf in vector_files:
        print(f"  - lecture de {vf.name}...")
        frames.append(gpd.read_file(vf))

    merged = gpd.GeoDataFrame(pd.concat(frames, ignore_index=True), crs=frames[0].crs)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    if fmt == "parquet":
        merged.to_parquet(output_path)
    else:
        merged.to_file(output_path, driver="GPKG")

    print(f"[ok] Fichier fusionné écrit : {output_path} ({len(merged):,} polygones)")


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Télécharge toutes les régions du RPG complété depuis Recherche Data Gouv."
    )
    parser.add_argument(
        "--dataverse",
        default=DEFAULT_DATAVERSE,
        help=f"Identifiant du dataverse (défaut: {DEFAULT_DATAVERSE})",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("data/rpg_complete_2023"),
        help="Dossier de destination (défaut: data/rpg_complete_2023)",
    )
    parser.add_argument(
        "--regions",
        nargs="+",
        help="Filtrer sur certains codes ou noms de région (ex: --regions 94 Corse 11)",
    )
    parser.add_argument(
        "--list",
        action="store_true",
        help="Lister les fichiers disponibles et leur taille sans télécharger",
    )
    parser.add_argument(
        "--no-extract",
        action="store_true",
        help="Ne pas décompresser les archives ZIP après téléchargement",
    )
    parser.add_argument(
        "--include-pdf",
        action="store_true",
        help="Télécharger aussi la notice PDF méthodologique",
    )
    parser.add_argument(
        "--merge",
        action="store_true",
        help="Fusionner toutes les régions extraites en un seul fichier (nécessite geopandas)",
    )
    parser.add_argument(
        "--format",
        choices=("parquet", "gpkg"),
        default="parquet",
        help="Format du fichier fusionné si --merge est activé (défaut: parquet)",
    )

    return parser.parse_args()


def _selectionner_fichiers(args: argparse.Namespace) -> list[DataFile]:
    """Fichiers du dataverse, filtrés sur les régions demandées ; quitte si aucun ne correspond."""
    print(f"Interrogation de l'API Recherche Data Gouv ({args.dataverse})...")
    files = list_dataverse_files(args.dataverse, include_pdf=args.include_pdf)

    if args.regions:
        tokens = [t.lower() for t in args.regions]
        files = [f for f in files if any(t in f.filename.lower() for t in tokens)]

    if not files:
        print("Aucun fichier trouvé correspondant aux critères.")
        sys.exit(1)
    return files


def _afficher_fichiers(files: list[DataFile]) -> None:
    total_size = sum(f.filesize for f in files)
    print(f"\n{len(files)} fichier(s) trouvé(s) : taille totale : {format_size(total_size)}\n")
    for f in files:
        print(f"  - {f.filename:<55} {format_size(f.filesize):>10}")


def _telecharger_fichiers(files: list[DataFile], out: Path) -> list[Path]:
    """Télécharge chaque fichier (archives ZIP dans zips/) et renvoie les archives obtenues."""
    zips_dir = out / "zips"
    downloaded_zips: list[Path] = []
    for f in files:
        dest = download_file(f, zips_dir if f.filename.lower().endswith(".zip") else out)
        if dest.suffix.lower() == ".zip":
            downloaded_zips.append(dest)
    return downloaded_zips


def _fusionner(args: argparse.Namespace, extracted_dir: Path) -> None:
    if args.no_extract:
        print("[erreur] --merge ne peut pas être utilisé avec --no-extract.", file=sys.stderr)
        sys.exit(1)
    ext = "parquet" if args.format == "parquet" else "gpkg"
    merge_output = args.out / f"{args.dataverse}_france.{ext}"
    merge_extracted(extracted_dir, merge_output, args.format)


def main() -> None:
    args = _parse_args()
    files = _selectionner_fichiers(args)
    _afficher_fichiers(files)

    if args.list:
        return

    print()
    extracted_dir = args.out / "extracted"
    downloaded_zips = _telecharger_fichiers(files, args.out)

    if not args.no_extract:
        for z in downloaded_zips:
            extract_zip(z, extracted_dir)

    if args.merge:
        _fusionner(args, extracted_dir)

    print("\nTerminé.")


if __name__ == "__main__":
    main()
