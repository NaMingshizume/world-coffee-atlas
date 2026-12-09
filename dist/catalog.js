const geos = {
  faostat: ["FAOSTAT · Crops and livestock products", "FAO", "官方产量统计", "2024 统计年", "Coffee, green · Production。按互不重复的统计地区列示。", "https://www.fao.org/faostat/en/#data/QCL"],
  spam: ["MapSPAM 2020 · v2.0 Release 2", "International Food Policy Research Institute", "空间分配模型 · CC BY-SA 4.0", "2026 数据发布", "2020 年阿拉比卡与罗布斯塔种植面积估计，5 角分网格。", "https://cgiar-climate-data-hub.github.io/catalog/spam2020/"],
  admin1: ["Natural Earth · Admin 1", "Natural Earth", "公共领域行政地理数据", "v5.1.1", "用于模型网格与行政区归属对照。", "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/"],
  wcr: ["Coffee Varieties Catalog", "World Coffee Research", "研究机构品种目录", null, "阿拉比卡与罗布斯塔栽培材料", "https://varieties.worldcoffeeresearch.org/"],
  "liberica-taxonomy": ["Genomic data define species delimitation in Liberica coffee", "Davis 等 · Nature Plants", "学术研究", "2025", "利比里卡相关物种", "https://doi.org/10.1038/s41477-025-02073-y"],
  "excelsa-kew": ["Coffea excelsa · Plants of the World Online", "Royal Botanic Gardens, Kew", "植物分类目录", null, "学名与同义名", "https://powo.science.kew.org/taxon/urn:lsid:ipni.org:names:747110-1"],
};

export const species = [
  { id:"arabica", name:"阿拉比卡", latin:"Coffea arabica", text:"Typica、Bourbon、Geisha 等是该物种里的栽培材料，品种名对应不同的选育与传播历史。", sources:["wcr"] },
  { id:"robusta", name:"罗布斯塔", latin:"Coffea canephora", text:"罗布斯塔是栽培和贸易常用名称。目录进一步区分各国选育的无性系和其他栽培材料。", sources:["wcr"] },
  { id:"liberica", name:"利比里卡", latin:"Coffea liberica", text:"2025 年基因组研究支持将传统狭义利比里卡、Excelsa 与其他近缘材料区分。旧文献的分类范围可能不同。", sources:["liberica-taxonomy"] },
  { id:"excelsa", name:"埃克塞尔萨", latin:"Coffea excelsa / C. dewevrei", text:"部分历史资料把 Excelsa 纳入利比里卡的变种。近期研究和植物目录更新了分类处理，引用时应保留原始学名。", sources:["liberica-taxonomy","excelsa-kew"] },
  { id:"eugenioides", name:"尤金尼奥伊德斯咖啡", latin:"Coffea eugenioides", text:"基因组研究支持这一野生种与 C. canephora 是阿拉比卡的祖先物种。", sources:["arabica-genome"] },
];

const unknown = ["待考证", []];
const noFacts = {
  altitude: unknown, terrain: unknown, climate: unknown, soil: unknown,
  shade: unknown, plant: unknown, process: unknown, flavor: unknown,
};
const hectares = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
export const landArea = value => value < 1 ? "不足 1 公顷" : `${hectares.format(value)} 公顷`;
export const produced = flag => ({ A: "官方值", E: "FAO 估计", I: "FAO 插补", X: "国际机构资料" })[flag] || "FAOSTAT 标记 " + flag;
export const matchesKind = (region, kind) => !kind || region.kind === kind ||
  (kind === "origin" && region.kind === "archive") || (kind === "primary" && Boolean(region.dossier));

const administrativeNames = {
  Province:"省", Division:"区", District:"区", Department:"省", State:"州", "Federal District":"联邦区",
  Municipality:"市镇", Prefecture:"地区", "Economic Prefecture":"经济区", Region:"大区", "Autonomous Region":"自治区",
  County:"县", "Special Municipality":"特别市", "Provincial City":"省辖市", Intendancy:"行政区",
  "Neutral City":"直属市", Parish:"行政区", "National District":"首都区", "Administrative State":"行政州",
  "Union Territory":"中央直辖区", "Autonomous Province":"自治省", "Special region":"特别区",
  "National Capital Area":"首都区", "Municipality|Prefecture":"市镇／地区", "Administrative Zone":"行政区",
  "Captial District":"首都区", "Highly Urbanized City":"高度城市化市", "Independent Component City":"独立组成市",
  "District|Regencies":"县区", "City|Municipality|Thanh Pho":"市", City:"市", Governorate:"省",
};

export async function readCatalog(load) {
  const [detail, coverage, imports, editorial, primary, coe, processing, varietyIndex, names, topology] = await Promise.all([
    load("./data/atlas.json"), load("./data/coverage.json"), load("./data/open-origins.json"), load("./data/editorial-origins.json"),
    load("./data/primary-dossiers.json"), load("./data/coe-editions.json"), load("./data/processes.json"),
    load("./data/variety-index.json"), load("./data/names-zh.json"), load("./data/world.json"),
  ]);
  const curatedVarieties = new Map(detail.varieties.map(item => [item.id, { ...item, species:"arabica" }]));
  const varietySources = {};
  const varietyAliases = new Map();
  const fold = value => value.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[-\s]+/g, "").toLowerCase();
  for (const item of varietyIndex) {
    const key = fold(item.name);
    if (varietyAliases.has(key)) varietyAliases.set(key, "");
    else varietyAliases.set(key, item.id);
    const address = `reference-${item.id}`;
    varietySources[address] = [item.name, "World Coffee Research", "研究机构品种索引", null, item.name, item.url];
    if (curatedVarieties.has(item.id)) continue;
    curatedVarieties.set(item.id, { id:item.id, name:item.name, species:item.species, type:"品种索引", sources:[address] });
  }
  const statisticalNames = {
    "156": ["中国大陆", "China, mainland"],
    "158": ["台湾", "Taiwan"],
  };
  const allCountries = new Map(coverage.countries.map(country => {
    const [name, en] = statisticalNames[country.iso] || [country.name, country.en];
    return [country.iso, { ...country, name, en }];
  }));
  const localize = region => {
    const translation = names.places[region.id];
    if (!translation) return region;
    return { ...region, name:translation.name || region.name, en:translation.en || region.en,
      aliases:[...new Set([region.name, region.en, ...(translation.aliases || [])])],
      nameNote:translation.note, nameSources:translation.sources };
  };
  const deep = detail.regions.map(region => localize({ ...region, kind: "archive" }));
  const named = [...primary.regions, ...editorial.regions, ...imports.regions].map(region => {
    const country = allCountries.get(region.iso);
    const dossier = primary.profiles[region.id];
    const sourceStages = new Set(dossier?.calendar?.map(entry => entry.stage));
    return localize({
      ...region, kind: "origin", country: country.name, continent: country.continent,
      admin: region.admin || country.name, point: region.point || "产区目录参考点",
      intro: dossier?.intro || region.intro,
      introSources: dossier?.sources || region.introSources,
      tag: region.category || "具名产区", geoSources: region.geoSources || region.introSources,
      facts: { ...noFacts, ...region.facts, ...dossier?.facts },
      varieties: [...new Set([...(region.varieties || []), ...(region.varietyLabels || []).map(label => varietyAliases.get(fold(label))).filter(Boolean)])],
      methods: region.methods || [],
      calendar: [...(dossier?.calendar || []), ...(region.calendar || []).filter(entry => !sourceStages.has(entry.stage))],
      dossier: dossier?.label, designations: dossier?.designations || [], lotSource: dossier?.lotSource,
    });
  });
  const model = coverage.regions.map(region => {
    const country = allCountries.get(region.iso);
    const [arabica, robusta] = ["arabica", "robusta"].map(key => region[key] > 0);
    const species = [arabica ? "阿拉比卡" : "", robusta ? "罗布斯塔" : ""].filter(Boolean).join("、");
    const scope = `MapSPAM 的 2020 年模型估计在此分配了 ${hectares.format(region.cells)} 个咖啡种植网格。三维视窗以面积估计最大的网格为中心。`;
    return {
      ...region, kind: "model", country: country.name, continent: country.continent,
      admin: administrativeNames[region.admin] || region.admin, adminOriginal:region.admin,
      point: "2020 年模型中种植面积最大的网格中心", tag: "种植分布估计",
      intro: scope, introSources: ["spam", "admin1"], geoSources: ["spam", "admin1"],
      facts: { ...noFacts,
        terrain: ["可通过数字高程模型阅读附近地形。", ["dem"]],
        plant: [`本行政区分配到的模型作物类型为${species}，栽培品种待考证。`, ["spam"]],
      },
      varieties: [], methods: [], calendar: [],
    };
  });
  const regions = [...deep, ...named, ...model];
  for (const region of [...deep, ...named, ...model]) {
    const country = allCountries.get(region.iso);
    country.regions = (country.regions || []).concat(region);
  }
  for (const country of allCountries.values()) {
    if (country.cells || !country.regions?.length) continue;
    const region = country.regions[0];
    country.position = [region.lon, region.lat];
  }
  const countries = new Map([...allCountries].filter(([, country]) => country.regions || country.production));
  const competitionSources = Object.fromEntries(Object.entries(coe.editions).map(([id, edition]) => [id, [
    `${edition.title} · Cup of Excellence`, "Alliance for Coffee Excellence", "公开竞赛或拍卖记录",
    edition.year, "主办方分组结果。字段以该届公开表为准。", edition.url,
  ]]));
  const lotCountries = new Set(Object.values(coe.editions).map(edition => edition.iso));
  const termMethods = new Set(["honey-colors", "triple-washed"]);
  const methods = processing.methods.map(method => {
    const group = termMethods.has(method.id) ? "labels" : method.id === "animal-mediated" ? "prep" : method.group;
    return { ...method, group, kind:method.kind || (group === "labels" ? "term" : group === "routes" ? "route" : "layer") };
  });
  const sources = { ...detail.sources, ...geos, ...imports.sources, ...editorial.sources, ...primary.sources,
    ...names.sources, ...processing.sources, ...varietySources, ...competitionSources };
  const localizedVarieties = [...curatedVarieties.values()].map(item => {
    const localized = names.varieties[item.id];
    const reference = varietyIndex.find(variety => variety.id === item.id);
    return { ...item, en:reference?.name || item.name, display:localized?.[0] || item.name, aliases:localized || [] };
  });
  return {
    atlas: { ...detail, regions, sources, methods, processGroups: processing.groups,
      varieties: localizedVarieties, shapeCountries: new Set(imports.shapeCountries), coverage,
      lotEditions: coe.editions, lotOrigins: coe.originCounts, lotProcesses: coe.processCounts, lotCountries },
    countries,
    topology,
  };
}

export async function readLotRegister(load, editions) {
  const [regional, coe] = await Promise.all([load("./data/lot-register.json"), load("./data/coe-lots.json")]);
  const national = Object.entries(coe.editions).flatMap(([source, rows]) => {
    const { iso, year } = editions[source];
    return rows.map(row => {
      const lot = Object.fromEntries(row.map((value, i) => [coe.fields[i], value]));
      return { ...lot, id:`${source}-${lot.id}`, iso, year, source };
    });
  });
  return national.concat(regional.map(lot => ({
    ...lot, rankLabel: String(lot.rank), processes: lot.process ? [lot.process] : [],
  })));
}
