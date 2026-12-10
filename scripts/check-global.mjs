import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { matchesKind, readCatalog, species } from "../dist/catalog.js";

import { matchArchiveSearch, searchRecords } from "../dist/global-search.js";
import { varietyGraphLayout } from "../dist/variety-graph.js";
import { buildVarietyOverview, varietyBranchId } from "../dist/variety-overview.js";
import { routeFamilyLinks, roundedFamilyPath } from "../dist/variety-routing.js";

const dist = new URL("../dist/", import.meta.url);
const read = p => JSON.parse(readFileSync(new URL(p, dist), "utf8"));
const { atlas, countries } = await readCatalog(async p => read(p));
const records = new Map(atlas.regions.map(region => [region.id, region]));
const varieties = new Map(atlas.varieties.map(item => [item.id, item]));
const methods = new Map(atlas.methods.map(item => [item.id, item]));
const tree = read("data/variety-tree.json");
const sources = new Set([...Object.keys(atlas.sources), ...Object.keys(tree.sources)]);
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
  for (const [key, fact] of Object.entries(place.facts)) {
    assert.ok([...expectedFacts, "cultivation", "sunshine", "harvest"].includes(key), `Unrendered fact: ${place.id} ${key}`);
    checkSources(fact[1]);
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
assert.ok(methods.size >= 76 && groups.size === 6 && varieties.size >= 100);
const processes = read("data/process-dossiers.json");
assert.equal(Object.keys(processes.profiles).length, methods.size);
for (const method of methods.values()) {
  assert.ok(groups.has(method.group) && method.steps.includes(" → ") && method.record);
  assert.ok((method.base || []).every(id => id !== method.id && methods.has(id)));
  assert.ok(method.sources.length);
  checkSources(method.sources);
  const profile = processes.profiles[method.id];
  assert.ok(profile?.phases.length >= 3 && profile.variants.length && profile.differences.length && profile.checks.length, method.id);
  assert.ok(profile.phases.every(phase => phase.length === 2 && phase.every(text => text.length > 0)), method.id);
  assert.ok(profile.sources.length, method.id);
  checkSources(profile.sources);
}
assert.ok(processes.cases.length >= 19);
assert.equal(new Set(processes.cases.map(item => item.id)).size, processes.cases.length);
for (const item of processes.cases) {
  assert.ok(item.name && item.en && item.scope && item.record && item.methods.length && item.sources.length, item.id);
  assert.ok(item.methods.every(id => methods.has(id)), item.id);
  if (item.region) assert.ok(records.has(item.region), item.id);
  checkSources(item.sources);
}
assert.equal(methods.get("semi-washed").kind, "term");
assert.equal(methods.get("honey-colors").kind, "term");
assert.equal(methods.get("pulped-natural").kind, "route");
assert.equal(methods.get("co-fermented").kind, "layer");
assert.ok(processes.cases.find(item => item.id === "paraiso-typica").methods.includes("thermal"));
assert.deepEqual(processes.cases.filter(item => /las-lajas-(yellow|red|black)/.test(item.id)).map(item => item.sources[0]),
  ["las-lajas-yellow", "las-lajas-red", "las-lajas-black"]);
for (const variety of varieties.values()) checkSources(variety.sources);
const cultivarProfiles = read("data/variety-dossiers.json");
assert.ok(Object.keys(cultivarProfiles).length >= 117);
const treeRecords = new Map([...varieties, ...tree.additions.map(entry => [entry.id, entry])]);
assert.equal(treeRecords.size, varieties.size + tree.additions.length);
for (const [id, record] of treeRecords) {
  const profile = cultivarProfiles[id];
  const edited = tree.profiles[id];
  const group = edited?.group || profile?.group || record.group || "unassigned";
  assert.ok(group === "unassigned" || tree.groups[group]?.species === record.species, id);
  checkSources([profile?.source, edited?.source, ...record.sources].filter(Boolean));
}
for (const [id] of Object.entries(cultivarProfiles)) assert.ok(treeRecords.has(id), id);
for (const [id] of Object.entries(tree.profiles)) assert.ok(treeRecords.has(id), id);
assert.ok(tree.links.length >= 40);
const graphRecords = [...treeRecords.values()].map(record => ({
  ...record, group:tree.profiles[record.id]?.group || cultivarProfiles[record.id]?.group || record.group || "unassigned",
}));
const graphTree = { ...tree, records:graphRecords, index:new Map(graphRecords.map(record => [record.id, record])) };
const search = searchRecords({ atlas, countries, species, tree:graphTree, cases:processes.cases });
const find = (query, type) => matchArchiveSearch(search, query, type);
assert.ok(find("Sidamo","place").slice(0, 3).some(record => record.title.includes("西达摩")));
assert.equal(find("Ｐａｃａｍａｒａ","variety")[0].href, "#varieties/wcr-pacamara");
assert.equal(find("MountainWater","process")[0].href, "#process/mountain-water");
assert.equal(find("Ｓａｎｔａ Élena","estate")[0].href, "#process/case/santa-elena-dry-mill");
assert.ok(find("Descamex", "source").some(record => record.href === "#sources/descamex-water"));
assert.deepEqual(find("   "), []);
assert.deepEqual(find("没有这个处理法12345"), []);
assert.deepEqual(find("MountainWater", "place"), []);
const familyOverview = buildVarietyOverview(graphTree, species);
assert.deepEqual(familyOverview.taxa.map(taxon => taxon.id), species.map(taxon => taxon.id));
assert.deepEqual([...familyOverview.branches.values()].flatMap(branch => branch.records.map(record => record.id)).sort(),
  [...treeRecords.keys()].sort(), "The overview places every record in exactly one branch");
for (const [id, branch] of familyOverview.branches) {
  const relevant = graphTree.links.filter(link =>
    [link.to, ...link.from].some(recordId => varietyBranchId(graphTree.index.get(recordId)) === id));
  assert.deepEqual([...branch.relations], relevant, "Branch displays every relevant documented relationship");
}
for (const link of graphTree.links) {
  const target = varietyBranchId(graphTree.index.get(link.to));
  const sources = [...new Set(link.from.map(id => varietyBranchId(graphTree.index.get(id))))].filter(id => id !== target);
  assert.deepEqual(familyOverview.crossings.filter(pair => pair.links.includes(link)).map(pair => [pair.from,pair.to]).sort(),
    sources.map(id => [id,target]).sort(), "Cross-branch paths match the source relationship");
}
// Check the full overview and the busiest branch at desktop and mobile spacing.
for (const columns of [2,1]) {
  const boxWidth = columns === 2 ? 214 : 101;
  const colGap = 34;
  const width = 2 * columns * (boxWidth + colGap);
  const boxes = new Map();
  let bottom = 0;
  familyOverview.taxa.filter(taxon => taxon.branches.length).forEach((taxon,speciesIndex) => {
    taxon.branches.forEach((branch,index) => {
      const col = speciesIndex * columns + index % columns;
      const left = col * (boxWidth + colGap) + colGap / 2;
      const top = 140 + Math.floor(index / columns) * 82;
      bottom = Math.max(bottom, top + 60);
      boxes.set(branch.id, { left, right:left+boxWidth, top, bottom:top+60, y:top+30 });
    });
  });
  const all = familyOverview.crossings;
  const busiest = [...boxes.keys()].sort((a,b) =>
    all.filter(edge => edge.from === b || edge.to === b).length - all.filter(edge => edge.from === a || edge.to === a).length)[0];
  for (const edges of [all, all.filter(edge => edge.from === busiest || edge.to === busiest)]) {
    const routes = routeFamilyLinks(boxes, edges, {width, height:bottom+20, top:125});
    assert.equal(routes.length, edges.length);
    routes.forEach((points,i) => {
      const [x,y] = points[0], [xx,yy] = points.at(-1);
      const source = boxes.get(edges[i].from), target = boxes.get(edges[i].to);
      assert.ok([source.left,source.right].includes(x) && y > source.top && y < source.bottom);
      assert.ok([target.left-2,target.right+2].includes(xx) && yy > target.top && yy < target.bottom);
      assert.match(roundedFamilyPath(points), /^M[\d.]+,[\d.]+ /);
      for (let j = 1; j < points.length; j++) {
        const [startX,startY] = points[j-1], [endX,endY] = points[j];
        const vertical = startX === endX;
        assert.ok(vertical || startY === endY, "Connectors follow rows and columns");
        for (const box of boxes.values()) {
          const hits = vertical
            ? startX > box.left && startX < box.right && Math.max(startY,endY) > box.top && Math.min(startY,endY) < box.bottom
            : startY > box.top && startY < box.bottom && Math.max(startX,endX) > box.left && Math.min(startX,endX) < box.right;
          assert.ok(!hits, "Cross-branch route avoids every card");
        }
      }
    });
  }
}
const overview = varietyGraphLayout(graphTree, species, "coffee", "taxonomy");
assert.equal(overview.links.length, species.length);
assert.ok(overview.links.every(link => link.type === "taxonomy" && link.from === "coffee" && !link.source));
const arabicaOverview = varietyGraphLayout(graphTree, species, "arabica", "taxonomy");
assert.ok(arabicaOverview.nodes.some(node => node.id === "typica-group"));
const typicaBranch = varietyGraphLayout(graphTree, species, "typica-group", "taxonomy");
assert.ok(typicaBranch.nodes.some(node => node.id === "typica"));
const pacamara = varietyGraphLayout(graphTree, species, "wcr-pacamara", "pedigree");
assert.deepEqual(pacamara.links.filter(link => link.to === "wcr-pacamara").map(link => link.from).sort(),
  ["wcr-maragogipe", "wcr-pacas"]);
const mobilePacamara = varietyGraphLayout(graphTree, species, "wcr-pacamara", "pedigree", true);
assert.ok(mobilePacamara.width <= 340 && mobilePacamara.height <= 340);
assert.deepEqual(mobilePacamara.links, pacamara.links);
assert.ok(mobilePacamara.nodes.find(node => node.id === "wcr-pacas").y <
  mobilePacamara.nodes.find(node => node.id === "wcr-pacamara").y);
const documentedEdges = new Set(tree.links.flatMap(link => link.from.map(from => [from,link.to,link.type,link.source].join("|"))));
for (const record of graphRecords) {
  const view = varietyGraphLayout(graphTree, species, record.id, "pedigree");
  const plotted = new Set(view.nodes.map(node => node.id));
  assert.ok(plotted.has(record.id), record.id);
  for (const link of view.links) {
    assert.ok(plotted.has(link.from) && plotted.has(link.to), record.id);
    assert.ok(documentedEdges.has([link.from,link.to,link.type,link.source].join("|")), record.id);
  }
  const classification = varietyGraphLayout(graphTree, species, record.id, "taxonomy");
  assert.ok(classification.nodes.some(node => node.id === record.id), record.id);
}
const parents = new Map();
for (const link of tree.links) {
  assert.ok(treeRecords.has(link.to) && link.from.length && link.from.every(id => id !== link.to && treeRecords.has(id)));
  assert.ok(["cross","mutation","selection","ancestor"].includes(link.type));
  checkSources([link.source]);
  parents.set(link.to, [...(parents.get(link.to) || []), ...link.from]);
}
function checkAncestry(id, previous = []) {
  assert.ok(!previous.includes(id), `Circular variety lineage: ${[...previous,id].join(" -> ")}`);
  for (const parent of parents.get(id) || []) checkAncestry(parent, [...previous,id]);
}
for (const id of parents.keys()) checkAncestry(id);
assert.deepEqual(parents.get("wcr-pacamara"), ["wcr-pacas","wcr-maragogipe"]);
assert.deepEqual(parents.get("sl28"), ["tanganika-drought"]);
assert.equal(parents.has("sl34"), false);
assert.equal(parents.has("pink-bourbon-name"), false);
for (const comparison of tree.compare) assert.ok(comparison.ids.length > 1 && comparison.ids.every(id => treeRecords.has(id)));
const named = read("data/names-zh.json");
assert.ok(atlas.regions.every(region => /\p{Script=Han}/u.test(region.name)), "Chinese place labels");
assert.ok([...countries.values()].every(country => /\p{Script=Han}/u.test(country.name)));
for (const id of Object.keys(named.places)) {
  assert.ok(records.has(id), id);
  if (records.get(id).nameSources) checkSources(records.get(id).nameSources);
}
for (const id of Object.keys(named.varieties)) assert.ok(varieties.has(id), id);
assert.equal(records.get("origin-sidama").name, "西达摩");
assert.ok(records.get("origin-sidama").aliases.includes("Sidamo") && records.get("origin-sidama").aliases.includes("Sidama"));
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

const archive = new URL("../archive/competition/", import.meta.url);
const archived = name => JSON.parse(readFileSync(new URL(name + ".json", archive), "utf8"));
const editionIndex = archived("coe-editions");
const compact = archived("coe-lots");
const lots = Object.entries(compact.editions).flatMap(([source, rows]) => {
  const { iso, year } = editionIndex.editions[source];
  return rows.map(row => {
    const lot = Object.fromEntries(row.map((value, i) => [compact.fields[i], value]));
    return { ...lot, id: `${source}-${lot.id}`, iso, year, source };
  });
}).concat(archived("lot-register").map(lot => ({
  ...lot, rankLabel: String(lot.rank), processes: lot.process ? [lot.process] : [],
})));
assert.equal(lots.length, 6904, "Historical records are preserved");
for (const file of ["index.html","atlas.js","catalog.js"]) {
  const content = readFileSync(new URL(file, dist), "utf8");
  assert.doesNotMatch(content, /#lots|coe-editions\.json|coe-lots\.json|lot-register\.json/, file);
}
for (const name of ["coe-editions","coe-lots","lot-register"]) {
  assert.ok(!existsSync(new URL(`data/${name}.json`, dist)), `Historical asset served: ${name}`);
}
assert.equal(new Set(lots.map(lot => lot.id)).size, lots.length, "Duplicate lot identifiers");
const anacafe = lots.filter(lot => lot.source === "anacafe-regional-lots");
const coe = lots.filter(lot => lot.source.startsWith("coe-"));
assert.equal(anacafe.length, 161);
assert.equal(anacafe.filter(lot => lot.process).length, 86);
for (const lot of lots) {
  assert.ok(countries.has(lot.iso) && (lot.farm || lot.producer) && lot.group && lot.year, lot.id);
  assert.ok(lot.source === "anacafe-regional-lots" || editionIndex.editions[lot.source], lot.id);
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
assert.ok(coe.length >= 6700 && editionCounts.size >= 223 && new Set(Object.values(editionIndex.editions).map(edition => edition.iso)).size >= 17);
assert.equal(editionCounts.size, Object.keys(editionIndex.editions).length);
assert.deepEqual(Object.fromEntries(originLotCounts), editionIndex.originCounts);
assert.deepEqual(Object.fromEntries(processLotCounts), editionIndex.processCounts);
for (const [source, edition] of Object.entries(editionIndex.editions)) {
  assert.equal(edition.count, editionCounts.get(source));
  assert.ok(countries.has(edition.iso));
  assert.match(edition.url, /^https:\/\/(?:allianceforcoffeeexcellence|cupofexcellence)\.org\//);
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
const initialAssets = ["atlas", "coverage", "editorial-origins", "open-origins", "primary-dossiers", "processes", "variety-index", "names-zh", "world"];
const initialSize = initialAssets.reduce((bytes, name) => bytes + readFileSync(new URL(`data/${name}.json`, dist)).length, 0);
assert.ok(initialSize < 740_000, `Initial JSON payload exceeded 740 kB: ${initialSize}`);
console.log(`${producing.length} FAOSTAT entries, ${countries.size} country/area entries, ${records.size} terrain views, ${modelCells} grid cells, ${methods.size} processes with ${processes.cases.length} estate cases, ${treeRecords.size} varieties and materials, ${tree.links.length} evidence-backed relationship groups, ${Object.keys(dossiers.profiles).length} primary dossiers, ${lots.length} competition records across ${editionCounts.size + 1} editions; initial JSON ${initialSize} bytes.`);
