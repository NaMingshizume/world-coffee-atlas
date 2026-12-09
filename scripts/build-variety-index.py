"""Extract factual variety names and their public World Coffee Research source links."""

import argparse
from html import unescape
import json
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[1] / "dist" / "data"
ENTRY = re.compile(
    r'<a href="(https://varieties\.worldcoffeeresearch\.org/varieties/([^"]+))"[^>]+>\s*'
    r'<h3[^>]*>\s*([^<]+)', re.IGNORECASE
)
LOCAL_IDS = {"typica": "typica", "bourbon": "bourbon", "caturra": "caturra",
             "sl28": "sl28", "sl34": "sl34", "ruiru-11": "ruiru11", "geisha-panama": "gesha"}


def build(folder):
    varieties = {}
    for species in ("arabica", "robusta"):
        page = (folder / f"wcr-{species}.html").read_text(encoding="utf-8")
        for match in ENTRY.finditer(page):
            link, slug, name = match.groups()
            normalized = slug.lower()
            if normalized in varieties:
                continue
            name = unescape(name).strip()
            true_species = "robusta" if "Coffea canephora" in name else species
            varieties[normalized] = {
                "id": LOCAL_IDS.get(normalized, f"wcr-{normalized}"),
                "name": name, "species": true_species, "url": link,
            }
    if len(varieties) < 100:
        raise ValueError(f"WCR listing returned {len(varieties)} entries")
    (ROOT / "variety-index.json").write_text(json.dumps(list(varieties.values()), ensure_ascii=False,
                                                        separators=(",", ":")), encoding="utf-8")
    print(f"{len(varieties)} WCR names and source links")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("input_folder", type=Path)
    build(cli.parse_args().input_folder)
