"""Extract factual batch fields from saved official Cup of Excellence results pages."""

import argparse
from base64 import urlsafe_b64encode
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from hashlib import blake2s
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import urldefrag, urlparse
from urllib.request import Request, urlopen

from lxml import html


ROOT = Path(__file__).resolve().parents[1]
ISO = {
    "bolivia": "068", "brazil": "076", "burundi": "108", "colombia": "170", "costa rica": "188", "ecuador": "218",
    "el salvador": "222", "ethiopia": "231", "guatemala": "320", "honduras": "340",
    "indonesia": "360", "mexico": "484", "nicaragua": "558", "peru": "604",
    "rwanda": "646", "taiwan": "158", "thailand": "764",
}
ORIGIN_LABELS = {
    "076": {"cerrado mineiro": "origin-cerrado-mineiro", "sul de minas": "origin-sul-de-minas",
            "matas de minas": "origin-matas-de-minas", "alta mogiana": "origin-alta-mogiana",
            "mantiqueira de minas": "origin-mantiqueira-de-minas", "caparao": "origin-caparao",
            "canastra": "origin-canastra", "cafe da canastra": "origin-canastra"},
    "170": {"narino": "origin-narino", "cauca": "origin-cauca", "tolima": "origin-tolima",
            "antioquia": "origin-antioquia", "santander": "origin-santander",
            "quindio": "origin-quindio", "caldas": "origin-caldas", "risaralda": "origin-risaralda"},
    "188": {"tarrazu": "origin-tarrazu", "los santos": "origin-tarrazu", "tres rios": "origin-tres-rios",
            "brunca": "origin-brunca", "turrialba": "origin-turrialba", "orosi": "origin-orosi",
            "valle occidental": "origin-west-valley", "west valley": "origin-west-valley",
            "valle central": "origin-central-valley-cr", "central valley": "origin-central-valley-cr"},
    "222": {"chalatenango": "origin-chalatenango"},
    "231": {"sidama": "origin-sidama", "guji": "origin-guji"},
    "320": {"acatenango": "origin-acatenango", "atitlan": "origin-atitlan", "fraijanes": "origin-fraijanes",
            "huehuetenango": "origin-huehuetenango"},
    "484": {"chiapas": "origin-chiapas", "veracruz": "origin-veracruz"},
    "604": {"cajamarca": "origin-cajamarca", "chanchamayo": "origin-chanchamayo"},
}
FIELDS = [
    "id", "farm", "producer", "locality", "variety", "rankLabel", "score", "group",
    "category", "processLabel", "processes", "origin", "altitudeM", "auctionOnly",
]
FARM = ("farm", "farm / cws", "farm/cws", "farm name", "farm (en)", "coffee washing station name",
        "winning farm / cws")
PRODUCER = ("farmer", "farmer name", "farmer (en)", "farmer / representative",
            "farmer / representetive", "farmer / organization", "producer", "coffee washing station owner")
VARIETY = ("variety", "varietal", "variedad", "varieties")
PROCESS = ("process", "proceso", "processing", "natural")
ALTITUDE = ("altitude (m)", "altitude (masl)")
RANK = ("rank", "lot #", "lot number")
HOSTS = {"allianceforcoffeeexcellence.org", "cupofexcellence.org"}
ARCHIVE = "https://allianceforcoffeeexcellence.org/competition-auction-results/"


def fold(value):
    letters = (char for char in unicodedata.normalize("NFKD", value.casefold())
               if not unicodedata.combining(char))
    return re.sub(r"[^a-z0-9]+", " ", "".join(letters)).strip()


def slug(value):
    return fold(value).replace(" ", "-")


def cell_text(element):
    return " ".join(element.text_content().split())


def field(row, *names):
    return next((row[name] for name in names if row.get(name)), None)


def known_text(value):
    if not value or fold(value) in {"", "pending", "n a", "na", "tbc", "tbd", "unknown",
                                   "not known", "not known not known", "not available for auction",
                                   "not avaiable for auction"}:
        return None
    return value


def number(text, minimum, maximum):
    clean = re.sub(r"\s*(masl|m)$", "", text or "", flags=re.I)
    if not re.fullmatch(r"\d+(?:[.,]\d+)?", clean):
        return None
    result = float(clean.replace(",", "."))
    return result if minimum <= result <= maximum else None


def process_tags(label):
    tested = fold(label)
    if tested == "pulped natural":
        return ["honey"]
    if tested in {"washed honey", "experimental washed honey", "natural honey"}:
        return []
    tags = []
    if re.search(r"\b(honey)\b", tested):
        tags.append("honey")
    elif re.search(r"\bnatural\b", tested):
        tags.append("natural")
    elif re.search(r"\b(washed|wash|lavado)\b", tested) and not re.search(r"\b(semi|semil)\b", tested):
        tags.append("washed")
    elif tested in {"wet hull", "wet hulled"}:
        tags.append("wet-hulled")
    elif tested == "demucilaged":
        tags.append("mechanical")
    if "anaerob" in tested:
        tags.append("anaerobic")
    if "carbonic" in tested:
        tags.append("carbonic")
    if re.search(r"\b(lactic|lactico)\b", tested):
        tags.append("lactic")
    if "double fermentation" in tested:
        tags.append("multi-ferment")
    if tested in {"black honey", "red honey", "yellow honey", "white honey"}:
        tags.append("honey-colors")
    return tags


def table_rows(snapshot):
    heading = ""
    for element in snapshot.iter("h2", "h3", "h4", "h5", "table"):
        if element.tag != "table":
            heading = cell_text(element)
            continue
        rows = element.xpath("./tr|./thead/tr|./tbody/tr")
        if len(rows) < 2:
            continue
        headers = [cell_text(cell).casefold() for cell in rows[0].xpath("./th|./td")]
        has_place = bool(set(headers).intersection((*FARM, *PRODUCER)))
        has_score = "score" in headers or bool(set(headers).intersection(RANK))
        results = has_place and has_score and "region" in headers
        auction = has_place and has_score and heading in {"COE Auction Results", "NW Auction Results"}
        if not (results or auction):
            continue
        data = []
        for row in rows[1:]:
            cells = [cell_text(cell) for cell in row.xpath("./th|./td")]
            if len(cells) == len(headers) and any(cells):
                data.append(dict(zip(headers, cells)))
        yield heading, results, data


def import_edition(path, key, meta):
    snapshot = html.parse(str(path), parser=html.HTMLParser(encoding="utf-8")).getroot()
    tables = list(table_rows(snapshot))
    has_results = any(results for _, results, _ in tables)
    iso = ISO[fold(meta["country"])]
    lots = {}
    for heading, results, rows in tables:
        if has_results and not results:
            continue
        for row in rows:
            farm = known_text(field(row, *FARM))
            producer = known_text(field(row, *PRODUCER))
            rank_raw = field(row, *RANK) or ""
            rank = re.match(r"^(\d+)(?:\s*([A-Ca-c])\b)?", rank_raw)
            rank_label = "".join(part.upper() for part in rank.groups() if part) if rank else None
            score = number(field(row, "score"), 0.01, 100)
            if not (farm or producer) or not (rank or score):
                continue
            national = bool(re.match(r"^(NW|National Winners)\b", heading, re.I) or rank_raw.startswith("NW"))
            group = "National Winners" if national else "Cup of Excellence"
            category = heading if fold(heading) not in {"winning farms", "national winners"} and "results" not in heading.casefold() else None
            process = field(row, *PROCESS)
            variety = field(row, *VARIETY)
            if not (variety or process):
                if row.get("process, variety") and "," in row["process, variety"]:
                    process, variety = (piece.strip() for piece in row["process, variety"].split(",", 1))
                elif row.get("variety/processing") and row["variety/processing"].count("/") == 1:
                    variety, process = (piece.strip() for piece in row["variety/processing"].split("/", 1))
            process = known_text(process)
            parts = dict.fromkeys(filter(None, (known_text(field(row, name)) for name in ("woreda", "zone", "region"))))
            origin = ORIGIN_LABELS.get(iso, {}).get(fold(field(row, "region") or ""))
            lot = {
                "farm": farm, "producer": producer, "locality": " · ".join(parts) or None,
                "variety": known_text(variety), "rankLabel": rank_label,
                "score": score, "group": group, "category": category, "processLabel": process,
                "processes": process_tags(process) if process else None, "origin": origin,
                "altitudeM": number(field(row, *ALTITUDE), 100, 4000), "auctionOnly": not results or None,
            }
            identity = (group, category, lot["rankLabel"], farm, producer, lot["locality"], lot["variety"], process, score)
            digest = urlsafe_b64encode(blake2s(json.dumps(identity, ensure_ascii=False).encode(), digest_size=6).digest()).decode()
            lot["id"] = f"coe-{key}-{digest}"
            lots[lot["id"]] = lot
    return iso, list(lots.values())


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def fetch_page(url):
    with urlopen(Request(url, headers={"User-Agent": "WorldCoffeeAtlas/1.0 (public competition references)"}), timeout=20) as response:
        final = urlparse(response.url)
        if final.hostname not in HOSTS or not final.path.strip("/"):
            raise ValueError(f"Unexpected result URL: {response.url}")
        return response.read(3_000_000)


def fetch_archive(path, first_year):
    snapshots = path / "snapshots"
    snapshots.mkdir(parents=True, exist_ok=True)
    document = html.fromstring(fetch_page(ARCHIVE), parser=html.HTMLParser(encoding="utf-8"))
    manifest = {}
    seen_urls = set()
    for country_item in document.xpath('//*[@id="menu-coe-country-programs-menu"]/li'):
        country = cell_text(country_item.xpath("./a")[0])
        if fold(country) not in ISO:
            continue
        for link in country_item.xpath("./ul//li/a[@href]"):
            edition = cell_text(link)
            year = re.match(r"(1999|20\d\d)", edition)
            url = urldefrag(link.get("href"))[0]
            if not year or int(year[0]) < first_year or "pilot" in fold(edition):
                continue
            if urlparse(url).hostname not in HOSTS or url in seen_urls:
                continue
            section = cell_text(link.xpath("../../..")[0].xpath("./a")[0])
            if section.startswith("Brazil Pulped Naturals"):
                edition += " · Pulped Naturals"
            elif section.startswith("Brazil Naturals"):
                edition += " · Naturals"
            seen_urls.add(url)
            key = slug(f"{country} {edition}")
            manifest[key] = {"country": country, "label": edition, "year": year[0], "url": url}

    def download(item):
        key, meta = item
        output = snapshots / f"{key}.html"
        if output.is_file():
            return
        try:
            output.write_bytes(fetch_page(meta["url"]))
        except (OSError, ValueError) as error:
            print(f"{key}: {error}", flush=True)

    write_json(path / "snapshot-manifest.json", manifest)
    print(f"Found {len(manifest)} editions in the official index", flush=True)
    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(download, manifest.items()))


def main(path):
    manifest = json.loads((path / "snapshot-manifest.json").read_text(encoding="utf-8"))
    index = {"editions": {}, "originCounts": {}, "processCounts": {}}
    bundles = {}
    counts = Counter()
    origin_counts = Counter()
    process_counts = Counter()
    for key, meta in sorted(manifest.items(), key=lambda item: (-int(item[1]["year"]), item[0])):
        page = path / "snapshots" / f"{key}.html"
        host = urlparse(meta["url"]).hostname
        if not page.is_file() or host not in HOSTS:
            continue
        if slug(meta["country"] + " " + meta["label"]) != key:
            raise ValueError(f"Unexpected edition key: {key}")
        iso, lots = import_edition(page, key, meta)
        if not lots:
            print(f"No usable public rows: {key}")
            continue
        source = f"coe-{key}"
        index["editions"][source] = {
            "iso": iso, "year": meta["year"], "count": len(lots),
            "title": f"{meta['country']} {meta['label']}", "url": meta["url"],
        }
        counts[iso] += len(lots)
        origin_counts.update(lot["origin"] for lot in lots if lot["origin"])
        process_counts.update(method for lot in lots for method in lot["processes"] or [])
        encoded = []
        for lot in lots:
            row = [lot.get(field) for field in FIELDS]
            row[0] = lot["id"].removeprefix(source + "-")
            while row[-1] is None:
                row.pop()
            encoded.append(row)
        bundles[source] = encoded
    index["originCounts"] = dict(sorted(origin_counts.items()))
    index["processCounts"] = dict(sorted(process_counts.items()))
    data = ROOT / "archive" / "competition"
    write_json(data / "coe-editions.json", index)
    write_json(data / "coe-lots.json", {"fields": FIELDS, "editions": bundles})
    print(f"{sum(counts.values())} rows across {len(bundles)} editions and {len(counts)} origins by country/area")
    print(sorted(counts.items()))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("snapshot_directory", type=Path)
    cli.add_argument("--refresh", action="store_true", help="Download missing snapshots from the official edition index")
    cli.add_argument("--from-year", type=int, default=1999)
    args = cli.parse_args()
    if args.refresh:
        fetch_archive(args.snapshot_directory, args.from_year)
    main(args.snapshot_directory)
