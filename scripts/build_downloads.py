"""Package the shared workshop reader, local search data and full manual scans."""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
WEBSITE_DIR = ROOT_DIR / "website"
CONTENT_DIR = WEBSITE_DIR / "src" / "content"
PUBLIC_DIR = WEBSITE_DIR / "public"
OUTPUT_DIR = PUBLIC_DIR / "downloads"
MODELS = ("mk2", "mk3", "mk4")
LICENSES = (
    "react", "react-dom", "scheduler", "lucide-react", "tailwindcss",
    "@fontsource-variable/inter", "@fontsource/barlow-condensed", "@fontsource/racing-sans-one",
)
PNG_HEADER = b"\x89PNG\r\n\x1a\n"


def bundle_template() -> str:
    """Build the JS and CSS once per run, including the reader's fonts."""
    return subprocess.run(
        ["node", "offline/build.mjs"], cwd=WEBSITE_DIR, check=True,
        stdout=subprocess.PIPE, encoding="utf-8",
    ).stdout


def load_library(model: str) -> dict:
    library = {"model": model}
    for doc, directory in (("tsrm", model), ("ewd", f"{model}-ewd")):
        root = CONTENT_DIR / directory
        sections = json.loads((root / "sections.json").read_text(encoding="utf-8"))
        if not sections:
            raise ValueError(f"No sections in {root}")
        for section in sections:
            # Printed numbering can skip pages. Keep the same order and counts as the site.
            section["pages"] = len(section["page_index"])
            for page in section["page_index"]:
                path = root / section["code"] / f"{page['page']}.json"
                page["text"] = json.loads(path.read_text(encoding="utf-8")).get("ocr_text") or ""
        library[doc] = sections
    return library


def build_viewer_html(template: str, library: dict) -> str:
    data = json.dumps(library, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    return template.replace("{{MODEL_NAME}}", f"{library['model'].upper()} Supra").replace("{{LIBRARY}}", data)


def write_assets(zf: zipfile.ZipFile, folder: str, model: str) -> None:
    for kind in ("hero", "profile"):
        filename = f"workshop/{model}-{kind}.webp"
        zf.write(PUBLIC_DIR / filename, f"{folder}/{filename}")
    zf.write(WEBSITE_DIR / "src/app/icon.svg", f"{folder}/workshop/icon.svg")
    for package in LICENSES:
        license_path = WEBSITE_DIR / "node_modules" / package / "LICENSE"
        zf.write(license_path, f"{folder}/licenses/{package.split('/')[-1]}.txt", zipfile.ZIP_DEFLATED)


def copy_scan(zf: zipfile.ZipFile, name: str, source) -> None:
    # Fail the build if an image is missing or still a Git LFS pointer.
    header = source.read(len(PNG_HEADER))
    if header != PNG_HEADER:
        raise ValueError(f"Not a PNG scan: {name}")
    with zf.open(name, "w") as target:
        target.write(header)
        shutil.copyfileobj(source, target, length=1024 * 1024)


def write_scans(zf: zipfile.ZipFile, folder: str, model: str, previous: Path | None) -> None:
    if previous is not None:
        # A viewer-only update retains the archived resolution, including older high-res scans.
        with zipfile.ZipFile(previous) as old:
            for info in old.infolist():
                name = info.filename
                if name.startswith((f"{folder}/tsrm/", f"{folder}/ewd/")) and name.endswith(".png"):
                    with old.open(info) as scan:
                        copy_scan(zf, name, scan)
        return

    for doc, directory in (("tsrm", model), ("ewd", f"{model}-ewd")):
        root = PUBLIC_DIR / "images" / directory
        for png in sorted(root.glob("*/*.png")):
            name = f"{folder}/{doc}/{png.relative_to(root).as_posix()}"
            with png.open("rb") as scan:
                copy_scan(zf, name, scan)


def build_zip(model: str, template: str, staging: Path, reuse_scans: bool) -> dict:
    folder = f"{model.upper()}-Supra-Manual"
    filename = f"{folder}.zip"
    path = staging / filename
    print(f"Building {filename}...", flush=True)
    library = load_library(model)
    expected = {
        f"{folder}/{doc}/{s['code']}/{s['code']}_{p['page']:03d}.png"
        for doc in ("tsrm", "ewd") for s in library[doc] for p in s["page_index"]
    }
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr(f"{folder}/viewer.html", build_viewer_html(template, library), zipfile.ZIP_DEFLATED)
        write_assets(zf, folder, model)
        write_scans(zf, folder, model, OUTPUT_DIR / filename if reuse_scans else None)
        missing = expected.difference(zf.namelist())
        if missing:
            raise ValueError(f"{len(missing)} missing scans, including {min(missing)}")
        count = sum(name.endswith(".png") for name in zf.namelist())

    size = path.stat().st_size
    print(f"  {len(expected)} indexed pages, {count} images, {size:,} bytes", flush=True)
    return {
        "filename": filename,
        "size": size,
        "images": count,
        "built": datetime.now(timezone.utc).isoformat(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    models = parser.add_mutually_exclusive_group(required=True)
    models.add_argument("--model", choices=MODELS, help="Build one model")
    models.add_argument("--all", action="store_true", help="Build all three models")
    parser.add_argument("--reuse-scans", action="store_true",
                        help="Refresh the viewer and OCR while keeping scans from the existing ZIPs")
    args = parser.parse_args()

    template = bundle_template()
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = OUTPUT_DIR / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    selected = MODELS if args.all else (args.model,)

    # Build and validate every selected archive before replacing any available download.
    with tempfile.TemporaryDirectory(dir=OUTPUT_DIR) as temp:
        staging = Path(temp)
        for model in selected:
            manifest[model] = build_zip(model, template, staging, args.reuse_scans)
        staged_manifest = staging / "manifest.json"
        staged_manifest.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        for model in selected:
            filename = manifest[model]["filename"]
            (staging / filename).replace(OUTPUT_DIR / filename)
        staged_manifest.replace(manifest_path)
    print(f"Updated {manifest_path}")


if __name__ == "__main__":
    main()
