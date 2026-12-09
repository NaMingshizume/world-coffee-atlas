"""Prepare the FAOSTAT country index and MapSPAM / Natural Earth regional layer."""

import argparse
import csv
import io
import json
import math
from pathlib import Path
import zipfile

import numpy as np
import pycountry
import rasterio
from rasterio.features import rasterize
import shapefile


ROOT = Path(__file__).resolve().parents[1] / "dist" / "data"
YEAR = 2024
CONTINENTS = {
    "Africa": "非洲", "Asia": "亚洲", "Europe": "欧洲", "Oceania": "大洋洲",
    "North America": "北美洲", "South America": "南美洲",
}


def save(file, records):
    file.write_text(json.dumps(records, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf-8")


def m49(*values):
    for value in values:
        code = str(value).strip()
        if code.isdecimal() and len(code) <= 3:
            return code.zfill(3)
        if len(code) == 3 and code.isalpha():
            match = pycountry.countries.get(alpha_3=code)
            if match:
                return match.numeric
        if len(code) == 2 and code.isalpha():
            match = pycountry.countries.get(alpha_2=code)
            if match:
                return match.numeric
    return None


def country_shapes(folder):
    countries, features, units = {}, [], {}
    with shapefile.Reader(str(folder / "admin0.zip")) as archive:
        for feature in archive.iterShapeRecords():
            p = feature.record.as_dict()
            continent = CONTINENTS.get(p["CONTINENT"])
            iso = m49(p["ISO_N3_EH"], p["ISO_N3"], p["GU_A3"], p["ADM0_A3"])
            if continent is None or iso is None:
                continue
            coordinates = (p["LABEL_X"], p["LABEL_Y"])
            bounds = list(feature.shape.bbox)
            if p["GU_A3"] == "RUS" or bounds[2] - bounds[0] > 180:
                bounds = None
            previous = countries.get(iso)
            record = {"iso": iso, "name": p["NAME_ZH"] or p["NAME"], "en": p["NAME_EN"] or p["NAME"],
                      "continent": continent, "position": coordinates, "bounds": bounds}
            if not previous or p["HOMEPART"] == 1:
                countries[iso] = record
            units[p["GU_A3"]] = iso
            features.append((feature.shape.__geo_interface__, {"iso": iso}))
    return countries, units, features


def admin_shapes(folder, country_units, countries):
    with shapefile.Reader(str(folder / "admin1.zip")) as archive:
        for feature in archive.iterShapeRecords():
            p = feature.record.as_dict()
            iso = country_units.get(p["gu_a3"]) or m49(p["iso_a2"], p["adm0_a3"])
            if iso not in countries or not p["name"] or not p["adm1_code"]:
                continue
            yield feature.shape.__geo_interface__, {
                "iso": iso, "id": "spam-" + p["adm1_code"].lower(),
                "name": p["name_zh"] or p["name"], "en": p["name_en"] or p["name"],
                "admin": p["type_en"] or "一级行政区",
            }


def production_rows(folder):
    with zipfile.ZipFile(folder / "faostat.zip") as archive:
        name = next(file for file in archive.namelist() if file.endswith("(Normalized).csv"))
        with archive.open(name) as file:
            reader = csv.DictReader(io.TextIOWrapper(file, encoding="utf-8-sig", errors="replace"))
            for row in reader:
                if (row["Item"] != "Coffee, green" or row["Element"] != "Production" or
                        row["Year"] != str(YEAR) or not row["Value"] or float(row["Value"]) <= 0 or
                        int(row["Area Code"]) >= 5000):
                    continue
                code = row["Area Code (M49)"].strip().lstrip("'")
                if code == "159":
                    continue  # FAOSTAT roll-up overlaps the separately reported 156 and 158.
                yield code, row["Area"], float(row["Value"]), row["Flag"]


def allocate_grid(folder, shapes):
    with rasterio.open(folder / "spam-area.tif") as raster:
        arabica_band = next(raster.descriptions.index(code) + 1 for code in ("acof", "coff") if code in raster.descriptions)
        robusta_band = raster.descriptions.index("rcof") + 1
        areas = raster.read([arabica_band, robusta_band], masked=True).filled(0)
        arabica, robusta = np.nan_to_num(areas, copy=False, nan=0.0)
        if min(float(arabica.min()), float(robusta.min())) < 0:
            raise ValueError("Unexpected negative area")
        allocation = rasterize(((geometry, index) for index, (geometry, _) in enumerate(shapes, start=1)),
                               out_shape=(raster.height, raster.width), transform=raster.transform,
                               dtype=np.int32)
        active = (arabica > 0) | (robusta > 0)
        rows, cols = np.where(active & (allocation > 0))
        groups = {}
        grid = {}
        for row, col in zip(rows.tolist(), cols.tolist()):
            index = int(allocation[row, col]) - 1
            place = shapes[index][1]
            a, r = float(arabica[row, col]), float(robusta[row, col])
            groups.setdefault(index, []).append((row, col, a, r))
            grid.setdefault(place["iso"], []).append([row, col, float(f"{a:.5g}"), float(f"{r:.5g}")])
        return groups, grid, raster.transform, int(active.sum()), int((active & (allocation == 0)).sum())


def geography(cells, transform):
    row, col, *_ = max(cells, key=lambda cell: cell[2] + cell[3])
    lon, lat = transform * (col + 0.5, row + 0.5)
    return round(lon, 5), round(lat, 5)


def bounds(cells, transform):
    west, east = min(cell[1] for cell in cells), max(cell[1] for cell in cells)
    north, south = min(cell[0] for cell in cells), max(cell[0] for cell in cells)
    left, top = transform * (west, north)
    right, bottom = transform * (east + 1, south + 1)
    if right - left > 180:
        return None
    return [round(value, 5) for value in (left, bottom, right, top)]


def make_index(folder):
    countries, units, shapes = country_shapes(folder)
    shapes.extend(admin_shapes(folder, units, countries))
    groups, grids, transform, total_cells, unassigned = allocate_grid(folder, shapes)
    regions = []
    all_cells = {}
    for index, cells in groups.items():
        origin = dict(shapes[index][1])
        iso = origin["iso"]
        all_cells.setdefault(iso, []).extend(cells)
        if "id" not in origin:
            origin.update(id=f"spam-country-{iso}", name="种植分布参考点", en="Modelled cultivation area", admin="国家级网格")
        lon, lat = geography(cells, transform)
        extent = bounds(cells, transform)
        span = 44
        if extent:
            span_deg = max(extent[3] - extent[1], (extent[2] - extent[0]) * math.cos(math.radians(lat)))
            span = max(18, min(70, round(span_deg * 58)))
        origin.update(lon=lon, lat=lat, span=span, extent=extent, cells=len(cells),
                      arabica=round(sum(cell[2] for cell in cells), 4),
                      robusta=round(sum(cell[3] for cell in cells), 4))
        regions.append(origin)
    for iso, cells in all_cells.items():
        entry = countries[iso]
        entry["position"] = geography(cells, transform)
        entry["cropBounds"] = bounds(cells, transform)
        entry["cells"] = len(cells)
    positive = 0
    for iso, name, value, flag in production_rows(folder):
        positive += 1
        if iso not in countries:
            raise ValueError(f"Missing geographic code for FAOSTAT area {iso} {name}")
        countries[iso].update(production=value, flag=flag)
    country_index = sorted(countries.values(), key=lambda row: (row["continent"], -(row.get("production") or 0), row["name"]))
    regions.sort(key=lambda row: (row["iso"], -(row["arabica"] + row["robusta"]), row["id"]))
    active_iso = {row["iso"] for row in country_index if row.get("production") or row.get("cells")}
    if len(active_iso) < 75 or len(regions) < 150:
        raise ValueError(f"Unexpected coverage {len(active_iso)} areas, {len(regions)} departments")
    save(ROOT / "coverage.json", {"year": YEAR, "modelYear": 2020, "positiveCountries": positive,
                                  "totalCells": total_cells, "unassignedCells": unassigned,
                                  "countries": country_index, "regions": regions})
    grid_folder = ROOT / "grids"
    grid_folder.mkdir(exist_ok=True)
    for iso, cells in grids.items():
        save(grid_folder / f"{iso}.json", cells)
    print(f"{positive} FAOSTAT areas; {len(active_iso)} active areas; {len(regions)} model regions; "
          f"{total_cells - unassigned} assigned grid cells; {unassigned} outside boundaries")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("input_folder", type=Path)
    make_index(cli.parse_args().input_folder)
