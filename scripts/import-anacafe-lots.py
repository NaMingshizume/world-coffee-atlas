"""Import the published Anacafé 2020–2021 competition tables from a saved HTML page."""

import argparse
import html
import json
import re
from pathlib import Path


ORIGIN_GROUPS = [
    ("acatenango", "Acatenango Valley"), ("fraijanes", "Fraijanes Plateau"),
    ("antigua", "Antigua Coffee"), ("atitlan", "Traditional Atitlán"),
    ("san-marcos", "Volcanic San Marcos"), ("huehuetenango", "Highland Huehue"),
    ("coban", "Rainforest Cobán"), ("nuevo-oriente", "New Oriente"),
]
ADMIN_GROUPS = ["I", "II", "III", "V", "VI", "VII", "IV"]
METHODS = {"honey": "honey", "natural": "natural", "lavado": "washed"}
CATEGORY_METHODS = {
    "Categoría de Lavados": "Lavado", "Categoría Honeys": "Honey",
    "Categoría Naturales": "Natural",
}


def flatten(markup):
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", markup)).split())


def import_tables(markup):
    tables = re.findall(r"<table\b[^>]*>(.*?)</table>", markup, re.S | re.I)
    if len(tables) != len(ORIGIN_GROUPS) + len(ADMIN_GROUPS):
        raise ValueError(f"Unexpected competition table count: {len(tables)}")
    lots = []
    for table_number, table in enumerate(tables):
        origin = table_number < len(ORIGIN_GROUPS)
        if origin:
            slug, group = ORIGIN_GROUPS[table_number]
        else:
            roman = ADMIN_GROUPS[table_number - len(ORIGIN_GROUPS)]
            slug, group = f"admin-{roman.lower()}", f"Anacafé 行政赛区 {roman}"
        category = ""
        for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", table, re.S | re.I):
            farm, locality, material = map(flatten, re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, re.S | re.I))
            if not farm:
                continue
            match = re.fullmatch(r"(\d+)\. (.+)", farm)
            if not match:
                category = farm
                continue
            rank, farm = match.groups()
            parts = re.split(r",\s*proceso\s+", material, maxsplit=1, flags=re.I)
            method_label = parts[1] if len(parts) == 2 else CATEGORY_METHODS.get(category)
            entry = {
                "id": f"anacafe-2021-{slug}-{len(lots) + 1:03}",
                "iso": "320", "year": "2020–2021", "group": group,
                "category": category or group, "rank": int(rank),
                "farm": farm, "locality": locality, "variety": parts[0],
                "source": "anacafe-regional-lots",
            }
            if origin:
                entry["origin"] = f"origin-{slug}"
            if method_label:
                entry["process"] = METHODS[method_label.casefold()]
                entry["processLabel"] = method_label
            lots.append(entry)
    return lots


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path)
    args = parser.parse_args()
    lots = import_tables(args.html.read_text(encoding="utf-8-sig"))
    output = Path(__file__).resolve().parents[1] / "archive/competition/lot-register.json"
    records = ",\n".join(f"  {json.dumps(record, ensure_ascii=False)}" for record in lots)
    output.write_text(f"[\n{records}\n]\n", encoding="utf-8")
    print(f"Imported {len(lots)} published competition records")
