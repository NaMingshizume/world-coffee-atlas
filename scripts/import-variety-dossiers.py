"""Extract named factual traits from the public World Coffee Research catalogue."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from lxml import html


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "dist" / "data"
HOST = "varieties.worldcoffeeresearch.org"
GROUPS = {
    "Bourbon-Typica group (Typica related)": "typica-group",
    "Bourbon-Typica group (Bourbon related)": "bourbon-group",
    "Bourbon-Typica group (Typica and Bourbon related)": "bourbon-typica",
    "Introgressed (Catimor related)": "catimor",
    "Introgressed (Sarchimor related)": "sarchimor",
    "Introgressed (Other)": "other-introgression",
    "F1 hybrid (introgressed)": "introgressed-f1",
    "F1 hybrid (not introgressed)": "non-introgressed-f1",
    "Ethiopian landrace": "ethiopian-landraces",
    "Congo group": "congo",
    "Guinea group": "guinea",
    "Uganda group": "uganda",
    "Guinea x Congo group": "guinea-congo",
    "Guinea x Coffea congensis group": "guinea-congensis",
    "Unknown": "unassigned",
}
FIELDS = {
    "stature": "Stature", "leaf": "Leaf tip color", "bean": "Bean Size",
    "yield": "Yield Potential", "rust": "Coffee leaf rust", "berry": "Coffee Berry Disease",
    "quality": "Quality potential at high altitude", "ripening": "Ripening of fruit",
    "release": "Country of release", "breeder": "Breeder",
}


def value(tree, label):
    match = tree.xpath("//*[normalize-space(text())=$label and (self::div or self::span)]", label=label)
    if not match:
        return None
    sibling = match[0].getparent().getnext()
    if sibling is None:
        return None
    raw = " ".join(sibling.text_content().replace("\xad", "").split())
    return raw or None


def download(record, directory):
    path = directory / f"{record['id']}.html"
    if path.exists():
        return
    url = record["url"]
    if urlparse(url).hostname != HOST:
        raise ValueError(f"Unexpected variety source: {url}")
    with urlopen(Request(url, headers={"User-Agent": "WorldCoffeeAtlas/1.0"}), timeout=20) as response:
        if urlparse(response.url).hostname != HOST:
            raise ValueError("Unexpected variety redirect")
        path.write_bytes(response.read(1_000_000))


def import_traits(records, directory):
    profiles = {}
    for record in records:
        key = record["id"]
        path = directory / f"{key}.html"
        tree = html.parse(str(path), parser=html.HTMLParser(encoding="utf-8"))
        raw_group = value(tree, "Genetic Description")
        if raw_group not in GROUPS:
            raise ValueError(f"Unmapped genetic description for {key}: {raw_group}")
        traits = {field: raw for field, label in FIELDS.items() if (raw := value(tree, label)) and
                  raw not in ("None", "—") and not raw.startswith(("Unknown", "Not applicable"))}
        robusta_type = value(tree, "Type")
        profile = {"group": GROUPS[raw_group], "traits": traits, "source": f"reference-{key}"}
        if robusta_type in {"Clone", "Polyclonal"}:
            profile["form"] = "clone" if robusta_type == "Clone" else "polyclonal"
        profiles[key] = profile
    return profiles


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("snapshot_directory", type=Path)
    cli.add_argument("--refresh", action="store_true")
    args = cli.parse_args()
    catalogue = json.loads((DATA / "variety-index.json").read_text(encoding="utf-8"))
    if args.refresh:
        args.snapshot_directory.mkdir(parents=True, exist_ok=True)
        with ThreadPoolExecutor(max_workers=5) as pool:
            list(pool.map(lambda item: download(item, args.snapshot_directory), catalogue))
    result = import_traits(catalogue, args.snapshot_directory)
    records = ",\n".join(f"  {json.dumps(key)}: {json.dumps(profile, ensure_ascii=False, separators=(',', ':'))}"
                          for key, profile in result.items())
    (DATA / "variety-dossiers.json").write_text(f"{{\n{records}\n}}\n", encoding="utf-8")
    print(f"Imported factual traits and group labels for {len(result)} catalogue entries.")
