import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { matchesKind, readCatalog, readLotRegister } from "../dist/catalog.js";

const dist = new URL("../dist/", import.meta.url);
const read = p => JSON.parse(readFileSync(new URL(p, dist), "utf8"));
const { atlas, countries } = await readCatalog(async p => read(p));
const records = new Map(atlas.regions.map(region => [region.id, region]));
const varieties = new Map(atlas.varieties.map(item => [item.id, item]));
const methods = new Map(atlas.methods.map(item => [item.id, item]));
const sources = new Set(Object.keys(atlas.sources));
const sourceIndex = new URL("data/grids/", dist);
const expectedFacts = ["altitude","terrain","climate","soil","shade","plant","process","flavor"];

function checkSources(ids) {
  for (const id of ids) assert.ok(sources.has(id), `Missing source reference: ${id}`);
}

assert.equal(records.size, atlas.regions.length, "Duplicate place identifiers");
assert.equal(varieties.size, atlas.varieties.length, "Duplicate varieties");
assert.equal(methods.size, atlas.methods.length, "Duplicate processing entries");
const producing = [...countries.values()].filter(country => country.production > 0);
assert.equal(producing.length, atlas.coverage.positiveCountries);
assert.ok(producing.length >= 78 && countries.size >= 85);
assert.ok(countries.has("184"), "Cook Islands must remain in the index without an administrative polygon");
assert.ok(!countries.has("159"), "Exclude overlapping FAOSTAT roll-up");
assert.equal(countries.get("156").name, "中国大陆");
assert.equal(countries.get("158").name, "台湾");

let modelCells = 0;
const modelRegionCounts = new Map();
for (const item of atlas.coverage.regions) {
  modelRegionCounts.set(item.iso, (modelRegionCounts.get(item.iso) || 0) + item.cells);
}
for (const file of readdirSync(sourceIndex)) {
  const iso = file.slice(0, -5);
  const cells = read(`data/grids/${file}`);
  assert.equal(cells.length, countries.get(iso).cells, iso);
  assert.equal(cells.length, modelRegionCounts.get(iso), iso);
  assert.ok(cells.every(([row, col, a, r]) => Number.isInteger(row) && row >= 0 && row < 2160 &&
    Number.isInteger(col) && col >= 0 && col < 4320 && Number.isFinite(a) && Number.isFinite(r) && a + r > 0));
  modelCells += cells.length;
}
assert.equal(modelCells + atlas.coverage.unassignedCells, atlas.coverage.totalCells);

for (const place of records.values()) {
  assert.ok(countries.has(place.iso));
  if (place.parent) assert.ok(records.has(place.parent));
  for (const key of expectedFacts) {
    const [value, ids] = place.facts[key];
    assert.ok(value.trim() && (ids.length > 0 || /待考证/.test(value)), `${place.id} ${key}`);
    checkSources(ids);
  }
  checkSources([...place.introSources, ...place.geoSources, ...place.calendar.flatMap(item => item.sources)]);
  for (const entry of place.calendar) {
    assert.ok(entry.scope && entry.sources.length > 0 && entry.months.length > 0, place.id);
    assert.ok(entry.months.every(month => Number.isInteger(month) && month >= 1 && month <= 12), place.id);
    assert.equal(new Set(entry.months).size, entry.months.length, place.id);
  }
  for (const designation of place.designations || []) {
    assert.ok(place.dossier && designation.name && designation.scope && designation.sources.length > 0, place.id);
    checkSources(designation.sources);
  }
  assert.ok(place.varieties.every(id => varieties.has(id)) && place.methods.every(id => methods.has(id)), place.id);
  if (place.kind === "model") {
    assert.ok(place.cells > 0 && place.arabica >= 0 && place.robusta >= 0);
    assert.equal(place.facts.flavor[0], "待考证");
    assert.equal(place.facts.altitude[0], "待考证");
  }
  const mesh = read(`data/${place.kind === "archive" ? "" : "meshes/"}terrain-${place.id}.json`);
  const [west, south, east, north] = mesh.bounds;
  assert.ok(south < north && west < east && mesh.span === place.span, place.id);
  assert.ok(Math.abs((west + east) / 2 - place.lon) < 1e-8 && Math.abs((south + north) / 2 - place.lat) < 1e-8, place.id);
  assert.equal(mesh.meters.length, mesh.size ** 2, place.id);
  assert.ok(mesh.meters.every(value => Number.isInteger(value) && value > -12000 && value < 9000), place.id);
  assert.equal(mesh.min, Math.min(...mesh.meters), place.id);
  assert.equal(mesh.max, Math.max(...mesh.meters), place.id);
}

for (const iso of atlas.shapeCountries) {
  for (const shape of read(`data/origin-shapes/${iso}.json`)) {
    assert.equal(records.get(shape.id).iso, iso);
    assert.ok(["official", "administrative"].includes(shape.precision));
    checkSources([shape.source]);
    assert.ok(shape.polygons.flat().every(ring => ring.length >= 4 &&
      ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]), shape.id);
  }
}
const groups = new Set(atlas.processGroups.map(group => group.id));
assert.ok(methods.size >= 30 && groups.size === 5 && varieties.size >= 100);
for (const method of methods.values()) {
  assert.ok(groups.has(method.group) && method.steps.includes(" → ") && method.record);
  assert.ok((method.base || []).every(id => id !== method.id && methods.has(id)));
  assert.ok(method.sources.length);
  checkSources(method.sources);
}
for (const variety of varieties.values()) checkSources(variety.sources);
assert.equal(methods.get("wet-hulled").aliases.includes("印尼湿刨"), true);
assert.equal(varieties.get("wcr-bp-534").species, "robusta");
assert.ok(records.has("puer") && records.has("alishan") && records.has("origin-cerrado-mineiro"));
const dossiers = read("data/primary-dossiers.json");
for (const [id, dossier] of Object.entries(dossiers.profiles)) {
  const place = records.get(id);
  assert.ok(place?.dossier === dossier.label && matchesKind(place, "primary"), id);
  if (dossier.lotSource) checkSources([dossier.lotSource]);
}
assert.equal(countries.get("356").regions.filter(place => matchesKind(place, "primary")).length, 13);
assert.equal(countries.get("340").regions.filter(place => matchesKind(place, "primary")).length, 6);
assert.equal(countries.get("320").regions.filter(place => matchesKind(place, "primary")).length, 8);
assert.equal(countries.get("188").regions.filter(place => matchesKind(place, "primary")).length, 8);
assert.deepEqual(records.get("origin-turrialba").calendar.filter(item => item.stage === "harvest").map(item => item.months),
  [[7,8,9,10,11,12,1], [6,7,8,9,10,11,12,1,2]]);
assert.deepEqual(records.get("origin-cerrado-mineiro").designations.map(item => item.name.split(" · ").at(-1)), ["IP", "DO"]);

const lots = await readLotRegister(async p => read(p), atlas.lotEditions);
assert.equal(new Set(lots.map(lot => lot.id)).size, lots.length, "Duplicate lot identifiers");
const anacafe = lots.filter(lot => lot.source === "anacafe-regional-lots");
const coe = lots.filter(lot => lot.source.startsWith("coe-"));
assert.equal(anacafe.length, 161);
assert.equal(anacafe.filter(lot => lot.process).length, 86);
for (const lot of lots) {
  assert.ok(countries.has(lot.iso) && (lot.farm || lot.producer) && lot.group && lot.year, lot.id);
  checkSources([lot.source]);
  if (lot.processes?.length) assert.ok(lot.processes.every(id => methods.has(id)) && lot.processLabel, lot.id);
  if (lot.origin) assert.equal(records.get(lot.origin)?.iso, lot.iso, lot.id);
  if (lot.score != null) assert.ok(lot.score > 0 && lot.score <= 100, lot.id);
  if (lot.rankLabel) assert.match(lot.rankLabel, /^\d+[A-C]?$/, lot.id);
  if (lot.source === "anacafe-regional-lots") {
    assert.ok(lot.farm && lot.locality && lot.variety && lot.category && lot.rankLabel, lot.id);
    if (lot.group.startsWith("Anacafé 行政赛区")) assert.equal(lot.origin, undefined, lot.id);
  }
}
const aurora = anacafe.filter(lot => lot.farm === "Aurora" && lot.variety === "Geisha");
assert.deepEqual([...new Set(aurora.map(lot => lot.process))].sort(), ["honey", "natural", "washed"]);
const editionCounts = new Map();
const originLotCounts = new Map();
const processLotCounts = new Map();
for (const lot of coe) {
  editionCounts.set(lot.source, (editionCounts.get(lot.source) || 0) + 1);
  if (lot.origin) originLotCounts.set(lot.origin, (originLotCounts.get(lot.origin) || 0) + 1);
  for (const method of lot.processes || []) processLotCounts.set(method, (processLotCounts.get(method) || 0) + 1);
}
assert.ok(coe.length >= 6700 && editionCounts.size >= 223 && atlas.lotCountries.size >= 17);
assert.equal(editionCounts.size, Object.keys(atlas.lotEditions).length);
assert.deepEqual(Object.fromEntries(originLotCounts), atlas.lotOrigins);
assert.deepEqual(Object.fromEntries(processLotCounts), atlas.lotProcesses);
for (const [source, edition] of Object.entries(atlas.lotEditions)) {
  assert.equal(edition.count, editionCounts.get(source));
  assert.ok(countries.has(edition.iso));
  assert.match(edition.url, /^https:\/\/(?:allianceforcoffeeexcellence|cupofexcellence)\.org\//);
  assert.equal(atlas.sources[source].at(-1), edition.url);
}
const thaiSplit = coe.filter(lot => lot.source === "coe-thailand-2026" && lot.farm === "Coffee De Hmong Bio Farm");
assert.deepEqual(thaiSplit.map(lot => lot.rankLabel).slice(0, 2), ["1A", "1B"]);
assert.ok(thaiSplit.slice(0, 2).every(lot => lot.score === 90.5 && lot.processes[0] === "honey"));
const aguaLimpa = coe.find(lot => lot.source === "coe-brazil-2025" && lot.farm === "Fazenda Agua Limpa");
assert.ok(aguaLimpa?.score === 91.37 && aguaLimpa.origin === "origin-cerrado-mineiro");
assert.ok(coe.some(lot => lot.source === "coe-brazil-2024" && lot.processes?.includes("anaerobic")));
assert.ok(coe.some(lot => lot.source === "coe-brazil-2020" && lot.auctionOnly && !lot.processLabel));
const alterosa = coe.find(lot => lot.source === "coe-brazil-1999-pulped-naturals" && lot.farm === "Alterosa");
assert.ok(alterosa?.rankLabel === "1" && alterosa.score == null && !alterosa.locality);
assert.ok(coe.some(lot => lot.iso === "646" && lot.year === "2008"));
assert.ok(coe.some(lot => lot.iso === "108" && lot.year === "2019" && lot.farm === "GATUKUZA"));
const initialAssets = ["atlas", "coverage", "editorial-origins", "open-origins", "primary-dossiers", "coe-editions", "processes", "variety-index", "world"];
const initialSize = initialAssets.reduce((bytes, name) => bytes + readFileSync(new URL(`data/${name}.json`, dist)).length, 0);
assert.ok(initialSize < 740_000, `Initial JSON payload exceeded 740 kB: ${initialSize}`);
const lotCompressed = ["lot-register", "coe-lots"].reduce((bytes, name) =>
  bytes + gzipSync(readFileSync(new URL(`data/${name}.json`, dist))).length, 0);
assert.ok(lotCompressed < 260_000, `On-demand competition data exceeded 260 kB gzip: ${lotCompressed}`);
console.log(`${producing.length} FAOSTAT entries, ${countries.size} country/area entries, ${records.size} terrain views, ${modelCells} grid cells, ${methods.size} processes, ${varieties.size} varieties, ${Object.keys(dossiers.profiles).length} primary dossiers, ${lots.length} competition records across ${editionCounts.size + 1} editions; initial JSON ${initialSize} bytes, optional lot data ${lotCompressed} gzip bytes.`);
