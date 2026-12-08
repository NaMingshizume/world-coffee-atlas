import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const files = new URL("../dist/", import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, files), "utf8"));
const atlas = read("data/atlas.json");
const topology = read("data/world.json");
const worldIds = new Set(topology.objects.countries.geometries.map(shape => shape.id));
const expectedFields = ["altitude", "terrain", "climate", "soil", "shade", "plant", "process", "flavor"];
const registry = Object.fromEntries(["regions", "varieties", "methods", "cases"].map(key => {
  const ids = new Map(atlas[key].map(item => [item.id, item]));
  assert.equal(ids.size, atlas[key].length, `Duplicate ID in ${key}`);
  return [key, ids];
}));

function checkSources(ids) {
  for (const id of ids) assert.ok(Object.hasOwn(atlas.sources, id), `Unknown source ${id}`);
}

for (const region of atlas.regions) {
  assert.ok(worldIds.has(region.iso), `No Natural Earth shape for ${region.country}`);
  if (region.parent) {
    const parent = registry.regions.get(region.parent);
    assert.ok(parent && !parent.parent && parent.iso === region.iso && parent.span > region.span, `Invalid parent: ${region.id}`);
  }
  for (const field of expectedFields) {
    const [text, ids, corroboration] = region.facts[field];
    assert.ok(text.trim(), `Empty ${field} for ${region.id}`);
    assert.ok(ids.length || /待考证/.test(text), `Unsourced ${field} for ${region.id}`);
    assert.ok(!corroboration || ids.length > 1, `Corroboration requires multiple sources: ${region.id}/${field}`);
    checkSources(ids);
  }
  checkSources([...region.geoSources, ...region.introSources]);
  if (region.photo) {
    checkSources([region.photo.source]);
    assert.ok(readFileSync(new URL(`photos/${region.photo.file}`, files)).length > 1000);
  }
  for (const id of region.varieties) assert.ok(registry.varieties.has(id), id);
  for (const id of region.methods) assert.ok(registry.methods.has(id), id);
  const seasons = new Set();
  for (const entry of region.calendar) {
    assert.ok(!seasons.has(entry.stage) && entry.scope && entry.sources.length);
    assert.ok(entry.months.every(month => Number.isInteger(month) && month >= 1 && month <= 12));
    seasons.add(entry.stage);
    checkSources(entry.sources);
  }
  const terrain = read(`data/terrain-${region.id}.json`);
  const [west, south, east, north] = terrain.bounds;
  assert.equal(terrain.span, region.span);
  assert.ok(Math.abs((west + east) / 2 - region.lon) < 1e-8 && Math.abs((south + north) / 2 - region.lat) < 1e-8);
  assert.ok(south < north && west < east && terrain.size >= 40);
  assert.equal(terrain.meters.length, terrain.size ** 2);
  assert.ok(terrain.meters.every(value => Number.isInteger(value) && value > -1000 && value < 9000));
  assert.equal(terrain.min, Math.min(...terrain.meters));
  assert.equal(terrain.max, Math.max(...terrain.meters));
  assert.ok(terrain.max > terrain.min + 100, `Terrain may be flat: ${region.id}`);
}

for (const item of [...atlas.methods, ...atlas.varieties, ...atlas.cases]) checkSources(item.sources);
for (const item of atlas.varieties) {
  for (const parent of item.parents || []) assert.ok(parent !== item.id && registry.varieties.has(parent), parent);
}
for (const item of atlas.cases) {
  assert.ok(registry.regions.has(item.region));
  for (const sample of item.samples) assert.ok(registry.varieties.has(sample.variety) && registry.methods.has(sample.method));
}
for (const [, , , , , link] of Object.values(atlas.sources)) assert.equal(new URL(link).protocol, "https:");
for (const name of ["atlas.js", "geography.js", "terrain.js"]) {
  const check = spawnSync(process.execPath, ["--check", fileURLToPath(new URL(name, files))], { encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr);
}
console.log(`Validated ${atlas.regions.length} regions and terrain meshes, ${atlas.varieties.length} varieties, and ${Object.keys(atlas.sources).length} source records.`);
