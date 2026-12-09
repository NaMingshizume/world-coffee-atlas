"""Sample Mapzen Terrarium DEM tiles into local terrain meshes."""

import argparse
import io
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

from PIL import Image

DATA = Path(__file__).resolve().parents[1] / "dist" / "data"
def world_pixel(lat, lon, zoom):
    world = 256 * (2**zoom)
    return (
        (lon + 180) / 360 * world,
        (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * world,
    )


@lru_cache(maxsize=192)
def tile(zoom, x, y):
    url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{x}/{y}.png"
    for attempt in range(3):
        try:
            with urlopen(url, timeout=15) as response:
                return Image.open(io.BytesIO(response.read())).convert("RGB")
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
            time.sleep(attempt + 0.3)


def sample(region, expanded=False):
    lat, lon = region["lat"], region["lon"]
    span = region["span"]
    zoom = (11 if span < 28 else 10) if expanded else 12
    size = 49 if expanded else 71
    tile_count = 2 ** zoom
    north_south = span / 111.195 / 2
    east_west = north_south / math.cos(math.radians(lat))
    west, east = lon - east_west, lon + east_west
    south, north = lat - north_south, lat + north_south
    pixels = [
        tuple(map(math.floor, world_pixel(north - row * (north - south) / (size - 1),
                                          west + col * (east - west) / (size - 1), zoom)))
        for row in range(size) for col in range(size)
    ]
    keys = {(x // 256, y // 256) for x, y in pixels}
    tiles = {(x, y): tile(zoom, x % tile_count, y) for x, y in sorted(keys)}
    heights = []
    for x, y in pixels:
        red, green, blue = tiles[x // 256, y // 256].getpixel((x % 256, y % 256))
        heights.append(round(red * 256 + green + blue / 256 - 32768))
    out = {"size": size, "zoom": zoom, "span": span, "bounds": [west, south, east, north],
           "min": min(heights), "max": max(heights), "meters": heights}
    destination = DATA / "meshes" if expanded else DATA
    (destination / f"terrain-{region['id']}.json").write_text(
        json.dumps(out, separators=(",", ":")), encoding="utf-8")
    return f"{region['id']}: {len(keys)} tiles, {out['min']} to {out['max']} m"

def current_mesh(destination, region):
    path = destination / f"terrain-{region['id']}.json"
    if not path.exists():
        return False
    data = json.loads(path.read_text(encoding="utf-8"))
    west, south, east, north = data["bounds"]
    return (data["span"] == region["span"] and abs((west + east) / 2 - region["lon"]) < 1e-8
            and abs((south + north) / 2 - region["lat"]) < 1e-8)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--index", choices=["atlas", "coverage", "open-origins", "editorial-origins", "primary-dossiers"], default="atlas")
    cli.add_argument("--missing", action="store_true")
    cli.add_argument("ids", nargs="*")
    args = cli.parse_args()
    atlas = json.loads((DATA / f"{args.index}.json").read_text(encoding="utf-8"))
    expanded = args.index != "atlas"
    destination = DATA / "meshes" if expanded else DATA
    destination.mkdir(exist_ok=True)
    regions = [record for record in atlas["regions"] if (not args.ids or record["id"] in args.ids) and
               (not args.missing or not current_mesh(destination, record))]
    with ThreadPoolExecutor(max_workers=24 if expanded else 4) as pool:
        jobs = [(record, pool.submit(sample, record, expanded)) for record in regions]
        failures = []
        for i, (record, job) in enumerate(jobs, 1):
            try:
                message = job.result()
                if len(jobs) < 20 or i % 25 == 0:
                    print(message, flush=True)
            except Exception as error:
                failures.append(record["id"])
                print(f"{record['id']}: {error}", flush=True)
    if failures:
        raise SystemExit(f"Terrain failed for {len(failures)} locations: {', '.join(failures)}")
    print(f"Generated {len(regions)} terrain files")
