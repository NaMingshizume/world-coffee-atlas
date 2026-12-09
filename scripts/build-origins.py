"""Import attributed geometry and factual fields from openly licensed origin indexes."""

import argparse
import json
import math
from pathlib import Path

import pycountry


ROOT = Path(__file__).resolve().parents[1] / "dist" / "data"
OVERLAP = {"yirgacheffe": "yirgacheffe", "kenya-nyeri": "nyeri", "yemen-haraz": "haraz",
           "boquete": "boquete", "huila": "huila"}
NAMES = {
    "cerrado-mineiro": "喜拉多米内罗", "sul-de-minas": "南米纳斯", "antigua": "安提瓜",
    "huehuetenango": "薇薇特南果", "tarrazu": "塔拉珠", "blue-mountain": "牙买加蓝山",
    "gayo": "盖奥高地", "toraja": "托拉贾", "kintamani": "金塔马尼", "kona": "科纳",
    "harrar": "哈拉尔", "limu": "利姆", "sidama": "西达马", "guji": "古吉",
    "jimma": "吉马", "kaffa": "卡法", "dak-lak": "得乐", "lam-dong": "林同",
    "bolaven": "波罗芬高原", "doi-chaang": "象山", "cajamarca": "卡哈马卡", "cauca": "考卡",
    "narino": "纳里尼奥", "antioquia": "安蒂奥基亚", "tolima": "托利马", "santander": "桑坦德",
    "manaus": "马瑙斯", "espirito-santo": "圣埃斯皮里图", "mogiana": "莫吉亚纳",
    "cafe-de-colombia": "哥伦比亚咖啡原产地", "coffee-cultural-landscape": "哥伦比亚咖啡文化景观",
    "java-preanger": "爪哇普里安格", "java-ijen": "爪哇伊真", "flores-bajawa": "弗洛勒斯巴贾瓦",
    "mandailing": "曼代林", "lampung": "楠榜", "wamena": "瓦梅纳", "kilimanjaro-tz": "乞力马扎罗",
    "chikmagalur": "奇克马加卢尔", "coorg": "库格", "chiapas": "恰帕斯", "veracruz": "韦拉克鲁斯",
}
OPEN_NAMES = {
    "coffee-cultural-landscape": "Colombian Coffee Cultural Landscape", "flores-bajawa": "Flores Bajawa",
    "java-ijen": "Java Ijen", "java-preanger": "Java Preanger", "lampung": "Lampung",
    "mandailing": "Mandailing", "wamena": "Wamena",
}
METHODS = {"washed": "washed", "natural": "natural", "honey": "honey",
           "wet-hulled": "wet-hulled", "wet hulled": "wet-hulled", "giling basah": "wet-hulled",
           "pulped natural": "honey", "anaerobic": "anaerobic"}
VARIETIES = {"typica": "typica", "bourbon": "bourbon", "caturra": "caturra", "sl28": "sl28",
             "sl34": "sl34", "ruiru 11": "ruiru11", "castillo": "castillo"}


def load(folder, file):
    return json.loads((folder / file).read_text(encoding="utf-8-sig"))


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def country_iso(code):
    return pycountry.countries.get(alpha_2=code).numeric


def point_span(properties):
    west, south, east, north = properties["bbox"]
    lon, lat = properties["centroid"]
    extent = max(north - south, (east - west) * math.cos(math.radians(lat)))
    return max(16, min(70, round(extent * 52)))


def simplify_geometry(geometry):
    # Keep every position, reducing only numerical precision in the browser copy.
    def rounded(ring):
        return [[round(lon, 4), round(lat, 4)] for lon, lat in ring]

    coordinates = geometry["coordinates"]
    if geometry["type"] == "Polygon":
        return [[rounded(ring) for ring in coordinates]]
    if geometry["type"] == "MultiPolygon":
        return [[rounded(ring) for ring in polygon] for polygon in coordinates]
    return []


def import_indexes(folder):
    regions, sources, shapes = [], {}, {}
    cwm = ("polygons.core.geojson", "polygons.rest.geojson")
    seen = set()
    for file in cwm:
        for feature in load(folder, file)["features"]:
            p = feature["properties"]
            slug = p["slug"]
            if slug in seen:
                raise ValueError(f"Duplicate origin: {slug}")
            seen.add(slug)
            source = f"cwm-{slug}"
            iso = country_iso(p["countryCode"])
            name, precision = p["name"], p["precision"]
            identity = OVERLAP.get(slug, f"origin-{slug}")
            sources[source] = [name, "Coffee World Map / Emil Björk", "具名产区索引 · ODbL 1.0", None,
                               name, f"https://coffeeworldmap.org/en/region/{slug}"]
            geometry = simplify_geometry(feature["geometry"])
            if geometry and precision in ("official", "administrative"):
                shapes.setdefault(iso, []).append({"id": identity, "precision": precision, "source": source, "polygons": geometry})
            if slug in OVERLAP:
                continue
            facts = {}
            altitude = p.get("elevationRange")
            if isinstance(altitude, list) and len(altitude) == 2 and all(isinstance(value, (int, float)) for value in altitude):
                facts["altitude"] = [f"{altitude[0]:,}–{altitude[1]:,} m，二级产区名录资料。", [source]]
            if p.get("varieties"):
                facts["plant"] = [f"产区名录列有 {p['varieties']}。同名品种的遗传身份和地块分布仍需原始记录。", [source]]
            if p.get("processes"):
                facts["process"] = [f"产区名录记录的处理标签为 {p['processes']}。各处理站的具体工序待考证。", [source]]
            months = p.get("harvestMonths") or []
            calendar = [{"stage": "harvest", "months": months, "scope": "二级产区名录的时段，地块与年度差异待核验。", "sources": [source]}] if months else []
            processes = [METHODS[name.strip().lower()] for name in (p.get("processes") or "").split(",")
                         if name.strip().lower() in METHODS]
            varieties = [VARIETIES[name.strip().lower()] for name in (p.get("varieties") or "").split(",")
                         if name.strip().lower() in VARIETIES]
            lon, lat = p["centroid"]
            intro = {
                "official": "平面图显示名录所载的产区轮廓。三维图从产区目录的参考点展开。",
                "administrative": "平面图用虚线显示产区名录采用的行政范围。三维视窗从参考点展开。",
                "approximate": "资料只支持近似位置。目录提供的参考点可用于查看周边地形。",
            }[precision]
            region = {"id": identity, "name": NAMES.get(slug, name), "en": name,
                      "iso": iso, "lat": lat, "lon": lon, "span": point_span(p), "category": "具名产区",
                      "intro": intro, "introSources": [source], "facts": facts, "calendar": calendar,
                      "methods": list(dict.fromkeys(processes)), "varieties": list(dict.fromkeys(varieties)),
                      "varietyLabels": (p.get("varieties") or "").split(",")}
            if precision == "official" and p.get("designation"):
                region["designation"] = p["designation"]
            regions.append(region)

    for p in load(folder, "openorigin.json")["data"]["origins"]:
        slug = p["url"].strip("/").split("/")[-1]
        if slug not in OPEN_NAMES:
            continue
        lat, lon = p["coords"]
        source = f"open-origin-{slug}"
        name = OPEN_NAMES[slug]
        sources[source] = [p["title"], "Open Origin", "地理档案 · CC BY 4.0", p["updated"][:10], name, p["url"]]
        regions.append({"id": f"origin-{slug}", "name": NAMES.get(slug, name), "en": name,
                        "iso": country_iso(p["country"]), "lat": lat, "lon": lon, "span": 36,
                        "category": "具名产区", "intro": "Open Origin 有该产区独立档案及参考点。可在三维地图查看周边地形。",
                        "introSources": [source], "facts": {}})
    if len(seen) != 91:
        raise ValueError(f"Review changed upstream catalog count before refreshing: {len(seen)}")
    save(ROOT / "open-origins.json", {"regions": regions, "sources": sources, "sourceCount": len(seen),
                                    "shapeCountries": sorted(shapes)})
    folder = ROOT / "origin-shapes"
    folder.mkdir(exist_ok=True)
    for iso, polygons in shapes.items():
        save(folder / f"{iso}.json", polygons)
    print(f"{len(regions)} main index origins; {sum(map(len, shapes.values()))} origin outlines")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("input_folder", type=Path)
    import_indexes(cli.parse_args().input_folder)
