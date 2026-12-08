"""Sample Mapzen Terrarium DEM tiles into local terrain meshes."""

import io
import json
import math
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

from PIL import Image

DATA = Path(__file__).resolve().parents[1] / "dist" / "data"
ZOOM = 12
WORLD = 256 * (2**ZOOM)
SIZE = 71


def world_pixel(lat, lon):
    return (
        (lon + 180) / 360 * WORLD,
        (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * WORLD,
    )


def tile(key):
    x, y = key
    url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{x}/{y}.png"
    with urlopen(url, timeout=30) as response:
        return key, Image.open(io.BytesIO(response.read())).convert("RGB")


def sample(region, workers):
    lat, lon = region["lat"], region["lon"]
    span = region["span"]
    north_south = span / 111.195 / 2
    east_west = north_south / math.cos(math.radians(lat))
    west, east = lon - east_west, lon + east_west
    south, north = lat - north_south, lat + north_south
    pixels = [
        tuple(map(int, world_pixel(north - row * (north - south) / (SIZE - 1),
                                   west + col * (east - west) / (SIZE - 1))))
        for row in range(SIZE) for col in range(SIZE)
    ]
    keys = {(x // 256, y // 256) for x, y in pixels}
    tiles = dict(workers.map(tile, sorted(keys)))
    heights = []
    for x, y in pixels:
        red, green, blue = tiles[x // 256, y // 256].getpixel((x % 256, y % 256))
        heights.append(round(red * 256 + green + blue / 256 - 32768))
    out = {"size": SIZE, "span": span, "bounds": [west, south, east, north],
           "min": min(heights), "max": max(heights), "meters": heights}
    (DATA / f"terrain-{region['id']}.json").write_text(
        json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"{region['id']}: {len(keys)} tiles, {out['min']} to {out['max']} m")


if __name__ == "__main__":
    atlas = json.loads((DATA / "atlas.json").read_text(encoding="utf-8"))
    with ThreadPoolExecutor(max_workers=12) as pool:
        for record in atlas["regions"]:
            if not sys.argv[1:] or record["id"] in sys.argv[1:]:
                sample(record, pool)
