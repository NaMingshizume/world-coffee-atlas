import { worldMap } from "./geography.js";
import { terrainView } from "./terrain.js";
import { landArea, matchesKind, produced, readCatalog, readLotRegister, species } from "./catalog.js";

const $ = selector => document.querySelector(selector);
const format = n => new Intl.NumberFormat("zh-CN").format(n);
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;",
})[char]);
const safePath = part => encodeURIComponent(part);
const facts = {
  altitude: "种植海拔", terrain: "地形", climate: "气候", soil: "土壤与地质",
  shade: "遮荫与栽培", plant: "物种与品种", process: "当地处理", flavor: "风味证据",
};
const groups = {
  land: ["土地", ["altitude", "terrain", "climate", "soil", "shade"]],
  plant: ["植物", ["plant"]],
  people: ["人和加工", ["process"]],
  cup: ["杯中表现", ["flavor"]],
};
const stages = { bloom:"开花", development:"果实发育", harvest:"采收", processing:"加工", export:"出口" };
const levelIndex = { "北美洲":"NA", "南美洲":"SA", "非洲":"AF", "亚洲":"AS", "大洋洲":"OC", "欧洲":"EU" };
const regionPath = id => `#map/region/${id}`;
const sourcePath = id => `#sources/${id}`;
const navigate = path => {
  if (location.hash === path) route();
  else location.hash = path;
};
const fetchJSON = async path => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
};
const catalog = await readCatalog(fetchJSON).catch(error => {
  $("main").innerHTML = '<p class="shell error-box" role="alert">档案载入失败。请刷新后重试。</p>';
  throw error;
});
const { atlas, countries, topology } = catalog;

const records = new Map(atlas.regions.map(record => [record.id, record]));
const primary = atlas.regions.filter(record => !record.parent);
const orderedCountries = [...countries.values()].sort((a, b) => (b.production || 0) - (a.production || 0) || a.name.localeCompare(b.name, "zh"));
const continents = Object.keys(levelIndex).filter(name => orderedCountries.some(country => country.continent === name));
const varieties = new Map(atlas.varieties.map(record => [record.id, record]));
const methods = new Map(atlas.methods.map(record => [record.id, record]));
const canvas = $("#terrain"), geography = $("#geography"), help = $("#terrain-help");
const terrain = terrainView(canvas, help);
const map = worldMap(geography, $("#map-tooltip"), topology, atlas.regions, countries, {
  region: id => navigate(regionPath(id)),
  country: iso => navigate(`#map/country/${iso}`),
});
const meshCache = new Map();
const grids = new Map();
const outlines = new Map();
let selection = {}, mode = "map", tab = "land", currentMesh, profileRow, terrainRequest = 0, oldPage;
let compareIds = ["yirgacheffe", "nyeri"];
let calendarStage = "harvest";
const indexSettings = { query:"", kind:"" };
let cropGrid = true;
const kindNames = { archive:"深度档案", origin:"具名产区", model:"种植分布估计" };
const countryPath = iso => `#map/country/${iso}`;
const isMatch = (text, query) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().includes(query.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase());
const placeNames = record => [record.name, record.en, record.country, record.admin, record.adminOriginal, ...(record.aliases || [])].filter(Boolean).join(" ");
const sourceNames = {
  "World Coffee Research":"世界咖啡研究组织（WCR）", "International Trade Centre":"国际贸易中心（ITC）",
  "International Coffee Organization":"国际咖啡组织（ICO）", "Alliance for Coffee Excellence":"卓越咖啡联盟（ACE）",
  Anacafé:"危地马拉全国咖啡协会（Anacafé）", ICAFE:"哥斯达黎加咖啡研究所（ICAFE）",
  "Consejo Nacional del Café de Honduras":"洪都拉斯国家咖啡委员会（CONACAFÉ）",
  "Coffee Board of India":"印度咖啡委员会", "Instituto Nacional da Propriedade Industrial":"巴西国家工业产权局（INPI）",
  "Specialty Coffee Association":"精品咖啡协会（SCA）", Cenicafé:"哥伦比亚国家咖啡研究中心（Cenicafé）",
  "International Food Policy Research Institute":"国际食物政策研究所（IFPRI）",
  "Natural Earth":"自然地球（Natural Earth）", FAO:"联合国粮农组织（FAO）",
};
const sourceName = original => sourceNames[original.split(" · ")[0].split(" / ")[0]] || original;

$("#coverage-summary").innerHTML = `<span><b>${format(countries.size)}</b> 个生产国和地区</span><span><b>${format(atlas.regions.length)}</b> 个产区与种植位置</span>`;

function coordinates(region) {
  return `${Math.abs(region.lat).toFixed(3)}°${region.lat < 0 ? "S" : "N"}  ·  ${Math.abs(region.lon).toFixed(3)}°${region.lon < 0 ? "W" : "E"}`;
}

function evidence(ids, context = "") {
  if (!ids?.length) return "";
  return `<div class="citations">${ids.map(id =>
    `<a class="cite" data-source="${id}" href="${sourcePath(id)}" aria-label="${escape(atlas.sources[id][0])}">${escape(sourceName(atlas.sources[id][1]))}</a>`
  ).join("")}${context ? `<span class="note">${escape(context)}</span>` : ""}</div>`;
}

function factLabel(ids, corroboration) {
  if (corroboration) return "已交叉验证";
  return ids?.length ? "有来源" : "待考证";
}

function detailFact(region, key) {
  const [description, ids, corroboration] = region.facts[key];
  return `<article class="fact"><div class="confidence${ids.length ? "" : " unknown"}" title="${escape(corroboration)}">${factLabel(ids, corroboration)}</div>
    <h3>${facts[key]}</h3><p>${escape(description)}</p>${evidence(ids, corroboration)}</article>`;
}

function renderRail() {
  const { region, continent, iso } = selection;
  const rail = $("#rail");
  if (!region) {
    const country = countries.get(iso);
    const countryRows = orderedCountries.filter(item => !continent || item.continent === continent);
    const placeRows = country?.regions || primary.filter(item => !continent || item.continent === continent);
    const title = country?.name || continent || "产区目录";
    rail.innerHTML = `<div class="rail-title"><h2>${escape(title)}</h2>${country ? `<span>${escape(country.en)}</span>` : ""}</div>
      ${country?.production ? `<p class="production"><strong>${format(country.production)}</strong> 吨生咖啡 · 2024 · ${produced(country.flag)} <a href="${sourcePath("faostat")}">FAOSTAT ↗</a></p>` : ""}
      ${country && atlas.lotCountries.has(country.iso) ? `<a class="country-lots" href="#lots/country/${country.iso}">查看此地批次 ↗</a>` : ""}
      ${!country ? `<div class="continent-filters" aria-label="按洲浏览">${continents.map(name =>
        `<a class="chip" ${name === continent ? 'aria-current="location"' : ""} href="#map/continent/${safePath(name)}">${name}</a>`).join("")}</div>` : ""}
      <label class="rail-search"><span aria-hidden="true">⌕</span><input id="index-query" type="search" aria-label="搜索国家或产区" placeholder="${country ? "搜索此地的产区" : "搜索国家、产区或英文名"}" autocomplete="off"></label>
      <div class="directory-tabs" aria-label="目录类型"></div>
      <p id="results-count" class="sub" aria-live="polite"></p>
      <div class="rail-list directory-list" id="directory-results"></div>
      ${country ? '<p class="note directory-foot">点产区看三维地形。种植分布估计来自 2020 年模型。</p>'
        : '<p class="note directory-foot">从国家和地区进入，或直接搜索产区。</p>'}`;
    const field = $("#index-query");
    field.value = indexSettings.query;
    const tabs = country ? [["","全部"],["origin","具名产区"],["model","模型分布"]]
      : [["","国家与地区"],["origin","具名产区"],["model","模型分布"]];
    if (placeRows.some(place => place.dossier)) tabs.splice(2, 0, ["primary","原始档案"]);
    function showResults() {
      const current = indexSettings.kind;
      const query = field.value.trim();
      const showCountries = !country && !current;
      const matchingCountries = showCountries ? countryRows.filter(item => isMatch(`${item.name} ${item.en}`, query)) : [];
      const matchingPlaces = ((!showCountries || query) ? placeRows : []).filter(item =>
        matchesKind(item, current) &&
        isMatch(placeNames(item), query));
      const output = $("#directory-results");
      output.innerHTML = (matchingCountries.map(item => `<a class="rail-row" href="${countryPath(item.iso)}"><span class="point-key country-key"></span>
        <span><strong>${escape(item.name)}</strong><small>${escape(item.en)}</small></span><span class="next">${item.regions?.filter(place => !place.parent).length || "·"}</span></a>`).join("") +
        matchingPlaces.map(item => `<a class="rail-row" href="${regionPath(item.id)}"><span class="point-key ${item.kind}-key"></span>
        <span><strong>${escape(item.name)}</strong><small>${escape(country ? item.en : item.country + " · " + item.en)}</small></span><span class="next" aria-hidden="true">↗</span></a>`).join(""))
        || `<p class="directory-empty">${country && !placeRows.length ? "此地的种植位置待考证。国家或地区产量见上方统计。" : "这个范围内暂无匹配位置。"}</p>`;
      const count = matchingCountries.length + matchingPlaces.length;
      $("#results-count").textContent = directoryCount(matchingCountries.length, matchingPlaces.length, count);
      output.scrollTop = 0;
      if (country) map.filter(current);
    }
    function drawTabs() {
      $(".directory-tabs").innerHTML = tabs.map(([value, name]) =>
        `<button class="tab" type="button" data-kind="${value}" aria-pressed="${indexSettings.kind === value}">${name}</button>`).join("");
      $(".directory-tabs").querySelectorAll("[data-kind]").forEach(button => button.onclick = () => {
        indexSettings.kind = button.dataset.kind;
        drawTabs();
        $(".directory-tabs").querySelector(`[data-kind="${indexSettings.kind}"]`).focus({preventScroll:true});
        showResults();
      });
    }
    field.oninput = () => { indexSettings.query = field.value; showResults(); };
    drawTabs();
    showResults();
    return;
  }
  const children = atlas.regions.filter(item => item.parent === region.id);
  rail.innerHTML = `<div class="rail-title"><span>${region.parent ? "微产区视窗" : region.dossier ? "原始资料档案" : kindNames[region.kind]}</span></div>
    <h2>${escape(region.name)}</h2><p class="sub">${escape(region.en)} · ${escape(region.country)}</p>
    <div class="coordinates">${coordinates(region)}<br><span class="coords-label">${escape(region.point)}</span></div>
    <p class="rail-copy">${escape(region.intro)}</p>${evidence(region.introSources)}
    ${region.kind === "model" ? `<dl class="model-areas">${[["arabica","阿拉比卡"],["robusta","罗布斯塔"]].filter(([key]) => region[key] > 0).map(([key,label]) =>
      `<div><dt>${label} · 模型面积</dt><dd>${landArea(region[key])}</dd></div>`).join("")}</dl>` : ""}
    <div class="rail-actions"><button class="button primary" type="button" id="read-profile">阅读风土档案 ↓</button>
    <button class="button" id="add-compare" type="button" aria-pressed="${compareIds.includes(region.id)}">${compareIds.includes(region.id) ? "已加入对比" : "＋ 加入对比"}</button></div>
    ${children.length ? `<div class="rail-context">深入查看<div class="rail-list">${children.map(child => `<a class="rail-row" href="${regionPath(child.id)}"><span class="index">↳</span><span><strong>${escape(child.name)}</strong><small>${escape(child.en)}</small></span><span class="next">↗</span></a>`).join("")}</div></div>` : ""}`;
  $("#read-profile").onclick = () => $("#dossier").scrollIntoView();
  $("#add-compare").onclick = e => {
    if (compareIds.includes(region.id)) {
      navigate("#compare");
      return;
    }
    if (compareIds.length < 4) compareIds.push(region.id);
    else compareIds[3] = region.id;
    e.currentTarget.textContent = "已加入对比";
    e.currentTarget.setAttribute("aria-pressed", "true");
  };
}

function directoryCount(countriesShown, placesShown, total) {
  if (!total) return "暂无结果";
  const counts = [];
  if (countriesShown) counts.push(`${format(countriesShown)} 个国家和地区`);
  if (placesShown) counts.push(`${format(placesShown)} 个位置`);
  return counts.join(" · ");
}

function renderControls() {
  const { continent, iso, region } = selection;
  const list = [['世界', '#map']];
  if (continent) list.push([continent, `#map/continent/${safePath(continent)}`]);
  if (iso) list.push([countries.get(iso).name, countryPath(iso)]);
  if (region?.parent) list.push([records.get(region.parent).name, regionPath(region.parent)]);
  if (region) list.push([region.name, regionPath(region.id)]);
  $("#crumbs").innerHTML = list.map(([label, target], i) =>
    i === list.length - 1 ? `<span class="crumb-current" aria-current="location">${escape(label)}</span>`
      : `<a class="crumb-current" href="${target}">${escape(label)}</a><span aria-hidden="true">/</span>`).join("");
  $("#modes").innerHTML = region ? `<button type="button" title="Flat map" data-mode="map" aria-pressed="${mode === "map"}">平面地图</button>
    <button type="button" title="3D terrain" data-mode="terrain" aria-pressed="${mode === "terrain"}">三维地形</button>
    ${mode === "terrain" ? '<button id="relief" type="button" aria-label="切换高程倍率">垂直 ×2</button>' : ""}` : "";
  if (iso && mode === "map" && countries.get(iso).cells) {
    $("#modes").insertAdjacentHTML("beforeend", `<button type="button" id="toggle-grid" aria-pressed="${cropGrid}">种植分布</button>`);
    $("#toggle-grid").onclick = e => {
      cropGrid = !cropGrid;
      e.currentTarget.setAttribute("aria-pressed", cropGrid);
      map.showGrid(cropGrid);
    };
  }
  $("#modes").querySelectorAll("[data-mode]").forEach(button => button.onclick = () => {
    mode = button.dataset.mode;
    showMap();
  });
  let factor = 2;
  terrain.relief(factor);
  if ($("#relief")) $("#relief").onclick = e => {
    factor = factor % 3 + 1;
    terrain.relief(factor);
    e.currentTarget.textContent = `垂直 ×${factor}`;
  };
}

async function showMap() {
  const request = ++terrainRequest;
  const inTerrain = mode === "terrain";
  const region = selection.region;
  geography.toggleAttribute("hidden", inTerrain);
  canvas.hidden = !inTerrain;
  help.hidden = !inTerrain;
  $("#map-tooltip").hidden = true;
  $("#map-error").hidden = true;
  renderControls();
  if (!inTerrain) {
    $("#legend").innerHTML = selection.iso
      ? '<span class="map-key" title="Named origins">具名产区</span><span class="map-key model-key" title="Modelled locations">模型位置</span><span class="map-key area-key" title="Estimated crop areas">种植估计网格</span>'
      : '<span class="map-key" title="Coffee-producing countries and areas">生产国和地区</span><span class="map-key band" title="Tropics of Cancer and Capricorn">南北回归线</span>';
    $("#credit").innerHTML = `底图 · <a href="${sourcePath("world")}">自然地球（Natural Earth）</a>`;
    map.select({ ...selection, kind:indexSettings.kind });
    map.showGrid(cropGrid);
    const iso = selection.iso;
    if (iso && countries.get(iso)?.cells) {
      if (!grids.has(iso)) grids.set(iso, fetchJSON(`./data/grids/${iso}.json`).catch(() => { grids.delete(iso); return []; }));
      grids.get(iso).then(cells => {
        if (request === terrainRequest && cells.length) map.grid(cells);
      });
    }
    if (atlas.shapeCountries.has(iso)) {
      if (!outlines.has(iso)) outlines.set(iso, fetchJSON(`./data/origin-shapes/${iso}.json`).catch(() => { outlines.delete(iso); return []; }));
      outlines.get(iso).then(shapes => {
        if (request === terrainRequest && shapes.length) map.outlines(shapes);
      });
    }
    return;
  }
  $("#legend").textContent = "载入高程…";
  $("#credit").innerHTML = `高程 · <a href="${sourcePath("dem")}">数字高程模型（Mapzen / AWS）</a>`;
  help.textContent = "正在读取真实高程…";
  try {
    if (!meshCache.has(region.id)) {
      const directory = region.kind === "archive" ? "./data" : "./data/meshes";
      meshCache.set(region.id, fetchJSON(`${directory}/terrain-${region.id}.json`).catch(error => {
        meshCache.delete(region.id);
        throw error;
      }));
    }
    const data = await meshCache.get(region.id);
    if (request !== terrainRequest) return;
    currentMesh = data;
    profileRow = Math.floor(data.size / 2);
    terrain.load(data, region, row => { profileRow = row; renderProfile(); });
    $("#legend").innerHTML = `<span>${format(data.min)} 米</span><span class="ramp" aria-hidden="true"></span><span>${format(data.max)} 米</span> · ${data.span} 公里视窗${data.min < -40 ? "（含水下高程）" : ""}`;
    renderProfile();
  } catch {
    if (request !== terrainRequest) return;
    mode = "map";
    showMap();
    $("#map-error").textContent = "高程未能加载。可使用平面地图，或重新开启 3D。";
    $("#map-error").hidden = false;
  }
}

function renderProfile() {
  const target = $("#elevation-profile");
  if (!target || !currentMesh) return;
  target.hidden = false;
  const { size, meters, span, min, max } = currentMesh;
  if (!target.hasChildNodes()) {
    target.innerHTML = `<h3>东西向地形剖面</h3><p>沿着三维图中所选采样点的纬线绘制。高度以视窗范围作比例。</p>
      <svg id="profile-chart" viewBox="0 0 740 155" role="img"></svg>
      <label class="note" for="profile-lat">从北向南移动剖面</label>
      <input id="profile-lat" type="range" min="0" max="${size - 1}" step="1">
      <output id="profile-values" class="note" for="profile-lat"></output>${evidence(["dem"])}`;
    $("#profile-lat").oninput = e => { profileRow = Number(e.currentTarget.value); renderProfile(); };
  }
  const row = meters.slice(profileRow * size, (profileRow + 1) * size);
  const path = row.map((value, i) => `${(48 + 658 * i / (size - 1)).toFixed(1)},${(119 - 96 * (value - min) / (max - min || 1)).toFixed(1)}`).join(" L");
  const range = `${format(Math.min(...row))}–${format(Math.max(...row))} m`;
  $("#profile-lat").value = profileRow;
  $("#profile-values").textContent = range;
  $("#profile-chart").setAttribute("aria-label", `东西向 ${span} 公里地形，剖面海拔 ${range}`);
  $("#profile-chart").innerHTML = `<path d="M48 20V120H706" fill="none" stroke="#b2b9a9"/>
    <path d="M48,120 L${path} L706,120 Z" fill="#d6e0ca"/><path d="M${path}" fill="none" stroke="#44644e" stroke-width="2"/>
    <g fill="#5e6759" font-size="11" font-family="monospace"><text x="2" y="25">${format(max)}</text><text x="2" y="120">${format(min)}</text>
    <text x="48" y="141">0 km</text><text x="659" y="141">${span} km</text></g>`;
}

function renderDossier() {
  const region = selection.region;
  const dossier = $("#dossier");
  dossier.hidden = !region;
  if (!region) return;
  dossier.classList.add("dossier");
  const linked = tab === "plant" ? region.varieties.map(id => [varieties.get(id).display, `#varieties/${id}`])
    : tab === "people" ? region.methods.map(id => [methods.get(id).name, `#process/${id}`]) : [];
  dossier.innerHTML = `<div class="archive-head"><div><h2>${escape(region.name)} · 风土档案</h2>
    ${region.dossier ? `<p class="archive-source">${escape(region.dossier)}</p>` : ""}</div>
    <span class="note">${escape(region.admin)}${region.adminOriginal && region.adminOriginal !== region.admin ? ` · ${escape(region.adminOriginal)}` : ""}</span></div>
    <div class="detail-tabs" role="group" aria-label="档案分类">${Object.entries(groups).map(([key, [label]]) =>
      `<button class="tab" type="button" aria-pressed="${tab === key}" data-tab="${key}">${label}</button>`).join("")}</div>
    <div class="detail-body">${groups[tab][1].map(key => detailFact(region, key)).join("")}
      ${tab === "land" ? `<article class="fact"><div class="confidence">有来源</div><h3>地理参考点</h3><p>${coordinates(region)} · ${escape(region.point)}</p>${evidence(region.geoSources)}</article>` : ""}
      ${tab === "land" && region.nameNote ? `<article class="fact"><h3>名称与范围</h3><p>${escape(region.nameNote)}</p>${evidence(region.nameSources)}</article>` : ""}
      ${linked.length ? `<article class="fact"><h3>相关档案</h3><div class="citations">${linked.map(([name, href]) =>
        `<a class="button" href="${href}">${escape(name)} ↗</a>`).join("")}</div></article>` : ""}</div>
    ${tab === "land" ? renderDesignation(region) + '<section class="profile" id="elevation-profile" aria-label="地形剖面" hidden></section>' + renderPhoto(region.photo) : ""}
    ${tab === "people" ? renderHarvest(region) + renderCases(region.id) : ""}
    ${tab === "people" && (region.lotSource || atlas.lotOrigins[region.id]) ? `<p class="dossier-action"><a class="button" href="#lots/origin/${region.id}">查看该产区的批次 ↗</a></p>` : ""}`;
  dossier.querySelectorAll("[data-tab]").forEach(button => button.onclick = () => {
    tab = button.dataset.tab;
    renderDossier();
    dossier.querySelector(`[data-tab="${tab}"]`).focus({ preventScroll:true });
  });
  renderProfile();
}

function renderDesignation(region) {
  if (!region.designations?.length) return "";
  return `<section class="dossier-section"><h3>地理标志</h3><div class="collection">${region.designations.map(item =>
    `<article class="card"><h4>${escape(item.name)}</h4><p class="scope">${escape(item.scope)}</p>${evidence(item.sources)}</article>`).join("")}</div></section>`;
}

function renderHarvest(region) {
  const entries = region.calendar.filter(entry => entry.stage === "harvest");
  if (!entries.length) return "";
  return `<section class="dossier-section"><h3>采收季节</h3><div class="collection">${entries.map(entry =>
    `<article class="card"><h4>${entry.months.join("、")} 月</h4><p class="scope">${escape(entry.scope)}</p>${evidence(entry.sources)}</article>`).join("")}</div></section>`;
}

function renderPhoto(photo) {
  if (!photo) return "";
  return `<figure class="field-photo"><img src="./photos/${escape(photo.file)}" alt="${escape(photo.caption)}" loading="lazy">
    <figcaption><h3>${escape(photo.caption)}</h3>
    <a href="${sourcePath(photo.source)}">${escape(photo.credit)}</a> · <a href="${escape(photo.licenseUrl)}" target="_blank" rel="noopener">${escape(photo.license)}</a> · 缩放与格式转换</figcaption></figure>`;
}

const heading = (title, caption) => `<header class="section-head"><h1>${title}</h1><p>${caption}</p></header>`;
const empty = message => `<p class="fact">${message}</p>`;

let lotRegister;
const estateKey = lot => lot.farm && lot.locality ? `${lot.iso}/${lot.farm}/${lot.locality}`.normalize("NFC").toLowerCase() : "";
const estatePath = lot => `#lots/estate/${safePath(estateKey(lot))}`;
const lotName = lot => lot.farm || lot.producer;
const lotText = lot => lot.variety && /\bgesha\b/i.test(lot.variety) ? `${lot.variety} Geisha`
  : lot.variety && /\bgeisha\b/i.test(lot.variety) ? `${lot.variety} Gesha` : lot.variety || "";
const normalizedSearch = value => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const varietyWords = value => normalizedSearch(value).match(/[\p{Letter}\p{Number}]+/gu) || [];
const competitionTerms = {
  "Cup of Excellence":"卓越杯", "National Winners":"国家优胜组",
  Experimental:"实验处理组", Natural:"日晒组", Washed:"水洗组", Dry:"干法组", Wet:"湿法组",
  "Washed + Honey":"水洗与蜜处理组", "Washed Processes":"水洗组", "Natural & Honey":"日晒与蜜处理组",
  "Natural and Honey":"日晒与蜜处理组", "Honey - Natural":"蜜处理与日晒组",
  "Traditional Washed Processes":"传统水洗组", "Traditional Honey & Natural Processes":"传统蜜处理与日晒组",
  "Exotic Washed":"特别水洗组", "Exotic Natural & Honey":"特别日晒与蜜处理组",
  "Exotic Natural and Honey":"特别日晒与蜜处理组", "Exotic Varieties":"特别品种组",
  "One Of A Kind":"独特批次组", "Honduras Traditional":"洪都拉斯传统品种组",
  "Honduras Traditional Varieties":"洪都拉斯传统品种组", "Parainema Variety":"帕莱内玛品种组",
  "Parainema Catracha":"帕莱内玛品种组", "Honduras Exotic":"洪都拉斯特别品种组",
  "Categoría Procesos":"特别处理组", "Otros Especiales":"其他特别组",
  "Categoría de Lavados":"水洗组", "Categoría Honeys":"蜜处理组", "Categoría Naturales":"日晒组",
};
const lotTerms = new Map(Object.entries(competitionTerms).map(([term, name]) => [normalizedSearch(term), name]));
const bilingualLotTerm = term => {
  const translation = term && lotTerms.get(normalizedSearch(term));
  return translation ? `${translation}（${term}）` : term;
};
const lotProcessWords = new Map([
  ["washed","水洗"],["lavado","水洗"],["natural","整果干法"],["honey","蜜处理"],["experimental","实验性处理"],
  ["wet hulled","湿刨"],["pulped natural","去皮日晒"],["fermentation","发酵"],["mezcla","混合"],
]);
function bilingualProcessLabel(value) {
  const translation = lotProcessWords.get(normalizedSearch(value));
  return translation ? `${translation}（${value}）` : value;
}

const varietyTradeNames = new Map([
  ["geisha","瑰夏"],["gesha","瑰夏"],["typica","铁皮卡"],["tipica","铁皮卡"],["bourbon","波旁"],["borbon","波旁"],
  ["caturra","卡杜拉"],["catuai","卡杜艾"],["pacamara","帕卡马拉"],["pacas","帕卡斯"],
  ["castillo","卡斯蒂略"],["maragogipe","马拉戈吉佩"],["java","爪哇"],["mezcla","混合"],
]);
function lotVarietyName(value) {
  const translation = value && varietyTradeNames.get(normalizedSearch(value));
  return translation ? `${translation}（${value}）` : value;
}

async function renderLots(target, type, raw) {
  const startingHash = location.hash;
  const intro = heading("咖啡批次档案", "按产地、品种、处理法和届次检索。名次和杯测分数对应各届赛事的原始分组。");
  target.innerHTML = intro + '<p class="note" role="status">正在读取批次档案…</p>';
  let lots;
  try {
    lotRegister ??= readLotRegister(fetchJSON, atlas.lotEditions).then(rows => rows.map(lot => ({
      ...lot, key:estateKey(lot),
      search:normalizedSearch([
        lot.farm, lot.producer, lot.locality, lotText(lot), lotVarietyName(lot.variety), lot.processLabel && bilingualProcessLabel(lot.processLabel), bilingualLotTerm(lot.group),
        lot.year, bilingualLotTerm(lot.category), countries.get(lot.iso).name, countries.get(lot.iso).en,
        lot.origin ? placeNames(records.get(lot.origin)) : "",
      ].filter(Boolean).join(" ")),
    })));
    lots = await lotRegister;
  } catch {
    lotRegister = undefined;
    if (location.hash === startingHash) {
      target.innerHTML = intro + '<p class="error-box" role="alert">批次档案载入失败。</p><button class="button" type="button" id="retry-lots">重新载入</button>';
      $("#retry-lots").onclick = () => renderLots(target, type, raw);
    }
    return;
  }
  if (location.hash !== startingHash) return;

  let decoded = "";
  try { decoded = decodeURIComponent(raw || ""); } catch { decoded = ""; }
  const estate = type === "estate" ? decoded : "";
  const origin = type === "origin" ? records.get(raw) : null;
  const selected = lots.find(lot => lot.id === type);
  const edition = type === "edition" && Object.hasOwn(atlas.sources, raw) ? raw : "";
  const varietyName = type === "variety" ? decoded.trim() : "";
  const requestedVariety = varietyWords(varietyName);
  const context = estate || selected?.key;
  const scope = context ? lots.filter(lot => lot.key === context)
    : selected ? [selected]
    : origin ? lots.filter(lot => lot.origin === origin.id)
    : edition ? lots.filter(lot => lot.source === edition)
    : requestedVariety.length ? lots.filter(lot => {
      const cultivar = varietyWords(`${lotText(lot)} ${lotVarietyName(lot.variety) || ""}`);
      return requestedVariety.every(word => cultivar.includes(word));
    }) : lots;
  if (selected && scope.length > 1) scope.sort((a, b) => Number(b === selected) - Number(a === selected));
  const editionInfo = atlas.lotEditions[edition];
  const editionTitle = editionInfo ? `${countries.get(editionInfo.iso).name} ${editionInfo.year} · 卓越杯` : edition && atlas.sources[edition][0];
  const title = selected ? lotName(selected) : scope[0] && estate ? lotName(scope[0])
    : origin?.name || editionTitle || varietyName;
  const frequencies = new Map();
  for (const lot of lots) {
    if (lot.key) frequencies.set(lot.key, (frequencies.get(lot.key) || 0) + 1);
  }
  const displayRow = lot => {
    const country = countries.get(lot.iso);
    const place = records.get(lot.origin);
    const processLinks = lot.processes?.map(id =>
      `<a class="chip lot-process" href="#process/${id}">${escape(methods.get(id).name)}</a>`).join("");
    const rank = lot.rankLabel && (/^\d+$/.test(lot.rankLabel) ? `第 ${lot.rankLabel} 名` : `批次 ${lot.rankLabel}`);
    const marker = lot.auctionOnly ? "公开拍卖表" : lot.group === "National Winners" ? "国家优胜" : "";
    const group = [lot.group, lot.category !== lot.group && lot.category].filter(Boolean).map(bilingualLotTerm).join(" · ");
    return `<article class="lot-row${selected?.id === lot.id ? " lot-selected" : ""}" ${selected?.id === lot.id ? 'aria-current="true"' : ""}>
      <div><h3><a href="#lots/${lot.id}">${escape(lotName(lot))}</a></h3>
        ${lot.farm && lot.producer ? `<p class="note">${escape(lot.producer)}</p>` : ""}
        <p class="note">${escape([country.name, lot.locality].filter(Boolean).join(" · "))}</p>
        ${lot.altitudeM ? `<p class="note">批次海拔 ${format(lot.altitudeM)} m</p>` : ""}
        ${!context && frequencies.get(lot.key) > 1 ? `<a class="lot-related" href="${estatePath(lot)}">同庄园 · ${frequencies.get(lot.key)} 条 ↗</a>` : ""}</div>
      <div><span class="lot-label">品种原名</span>${lot.variety
        ? `<a class="lot-variety" href="#lots/variety/${safePath(lot.variety)}">${escape(lotVarietyName(lot.variety))}</a>` : '<p class="note">品种待考证</p>'}
        <p class="note">${lot.processLabel ? escape(bilingualProcessLabel(lot.processLabel)) : "处理法待考证"}</p>
        ${processLinks ? `<div class="lot-tags">${processLinks}</div>` : ""}</div>
      <div><span class="lot-label">杯测与分组</span>
        ${lot.score != null ? `<p class="lot-score">${lot.score.toFixed(2)}<span> 分</span></p>` : ""}
        <p><a class="lot-edition" href="#lots/edition/${lot.source}">${escape(lot.year)}</a>${rank ? ` · ${escape(rank)}` : ""}</p>
        <p class="note">${escape(group)}${marker ? ` · ${marker}` : ""}</p></div>
      <div>${place ? `<a class="lot-map" href="${regionPath(place.id)}">${escape(place.name)} ↗</a>`
        : `<a class="lot-map" href="${countryPath(lot.iso)}">${escape(country.name)} ↗</a>`}${evidence([lot.source])}</div>
    </article>`;
  };
  const methodIds = [...new Set(scope.flatMap(lot => lot.processes || []))];
  const known = scope.filter(lot => lot.processLabel).length;
  const countryOptions = [...new Set(scope.map(lot => lot.iso))].map(iso => countries.get(iso))
    .sort((a, b) => a.name.localeCompare(b.name, "zh"));
  const yearOptions = [...new Set(scope.map(lot => lot.year))].sort((a, b) => b.localeCompare(a));
  target.innerHTML = (title ? heading(escape(title), context ? `同庄园、同登记地点的 ${scope.length} 条公开记录。`
    : varietyName ? "按原表中的品种名称匹配。使用下方筛选比较产地和处理法。"
    : editionInfo ? escape(atlas.sources[edition][0])
    : "档案保留赛事分组、原始称谓和实录字段。") : intro) +
    `<div class="lot-scope"><p><b>${format(scope.length)}</b> 条批次记录 <span>· ${format(known)} 条公开了处理法</span></p>
    ${scope === lots ? `<span>${countryOptions.length} 个国家和地区 · ${Object.keys(atlas.lotEditions).length + 1} 届赛事</span>`
      : '<a class="button" href="#lots">全部批次</a>'}</div>
    <div class="lot-tools">
      <label>搜索<input id="lot-search" type="search" placeholder="庄园、产地、品种或处理名称"></label>
      ${countryOptions.length > 1 ? `<label>产地<select id="lot-country"><option value="">全部产地</option>${countryOptions.map(country =>
        `<option value="${country.iso}">${escape(country.name)}</option>`).join("")}</select></label>` : ""}
      ${yearOptions.length > 1 ? `<label>年份<select id="lot-year"><option value="">全部年份</option>${yearOptions.map(year =>
        `<option>${escape(year)}</option>`).join("")}</select></label>` : ""}
      <label>处理法<select id="lot-process"><option value="">全部处理法</option>${methodIds.map(id =>
        `<option value="${id}">${escape(methods.get(id).name)}</option>`).join("")}
        ${scope.some(lot => lot.processLabel && !lot.processes?.length) ? '<option value="other">其他原始称谓</option>' : ""}
        ${known < scope.length ? '<option value="unknown">待考证</option>' : ""}</select></label>
    </div>
    <p id="lot-count" class="note" aria-live="polite"></p><div class="lot-list" id="lot-list"></div><div class="cards-tools" id="lot-more"></div>`;
  const search = $("#lot-search");
  const country = $("#lot-country");
  const year = $("#lot-year");
  const process = $("#lot-process");
  if (type === "country" && country && countries.has(raw)) country.value = raw;
  if (type === "process" && methodIds.includes(raw)) process.value = raw;
  let visible = 24;
  function show() {
    const terms = normalizedSearch(search.value.trim()).split(/\s+/).filter(Boolean);
    const selectedCountry = country?.value;
    const selectedYear = year?.value;
    const selectedProcess = process.value;
    const matches = scope.filter(lot => (!selectedCountry || lot.iso === selectedCountry) &&
      (!selectedYear || lot.year === selectedYear) &&
      (!selectedProcess || lot.processes?.includes(selectedProcess) ||
        (selectedProcess === "unknown" && !lot.processLabel) ||
        (selectedProcess === "other" && lot.processLabel && !lot.processes?.length)) &&
      terms.every(term => lot.search.includes(term)));
    const placeCount = new Set(matches.map(lot => lot.iso)).size;
    $("#lot-count").textContent = `${format(matches.length)} 条匹配${placeCount > 1 ? ` · ${placeCount} 个国家和地区` : ""}`;
    $("#lot-list").innerHTML = matches.slice(0, visible).map(displayRow).join("") || empty("暂无匹配批次。");
    $("#lot-more").innerHTML = visible < matches.length ? '<button class="button" type="button">显示更多批次</button>' : "";
    $("#lot-more button")?.addEventListener("click", () => { visible += 24; show(); });
  }
  const filter = () => { visible = 24; show(); };
  search.oninput = filter;
  for (const select of [country, year, process]) if (select) select.onchange = filter;
  show();
}

const varietyForms = {
  landrace:"地方群体", traditional:"传统栽培群", cultivar:"栽培品种", line:"选系", material:"育种或种质材料",
  composite:"复合品种", f1:"一代杂交种", clone:"无性系", polyclonal:"多无性系品种", "local-name":"地方称谓",
  unknown:"材料类型待核",
};
const varietyTraits = {
  stature:"株型", leaf:"嫩叶尖颜色", bean:"豆粒大小", yield:"产量潜力", rust:"咖啡叶锈病",
  berry:"咖啡浆果病", quality:"高海拔品质潜力", ripening:"成熟期", fruit:"熟果颜色", breeder:"育种机构", release:"发布国家",
};
const traitTranslations = {
  "Dwarf/Compact":"矮株／紧凑", Tall:"高株", Green:"绿色", Bronze:"古铜色", "Light Bronze":"浅铜色",
  "Dark Bronze":"深铜色", "Green or Bronze":"绿色或古铜色", Large:"大粒", Average:"中等", "Very Large":"很大",
  "Below Average":"小于平均", "Medium (screen size 15-16)":"中粒（15–16 号筛）",
  "Large (screen size >17)":"大粒（大于 17 号筛）", "Small (screen size 14 or below)":"小粒（14 号筛及以下）",
  High:"高", Medium:"中等", "Very High":"很高", Low:"低", "Very Low":"很低", Good:"良好", "Very Good":"很好",
  Exceptional:"卓越", "Highly resistant":"高抗性", "Intermediate resistance":"中等抗性",
  "Low resistance/susceptible":"低抗性／易感", "Resistant breeding lines":"由抗性选系组成",
  Resistant:"有抗性", Susceptible:"易感", Tolerant:"耐受",
  Early:"早熟", Late:"晚熟", "Very Late":"很晚熟",
  "Pink ripe cherries":"成熟果常以粉色辨识",
  Indonesia:"印度尼西亚", India:"印度", Brazil:"巴西", Uganda:"乌干达", Vietnam:"越南", Mexico:"墨西哥", Rwanda:"卢旺达",
  "Mexico, The Philippines":"墨西哥、菲律宾", Nicaragua:"尼加拉瓜", Thailand:"泰国",
};
const relationNames = { cross:"杂交组合", mutation:"自然突变", selection:"选育来源", ancestor:"已知祖代组成" };
let varietyArchive;
let varietyCompareIds = [];
const varietyLink = id => `#varieties/${id}`;
const varietyComparePath = ids => `#varieties/compare/${ids.join(",")}`;

function getVarietyArchive() {
  varietyArchive ??= Promise.all([fetchJSON("./data/variety-tree.json"), fetchJSON("./data/variety-dossiers.json")]).then(([tree, profiles]) => {
    Object.assign(atlas.sources, tree.sources);
    const records = atlas.varieties.concat(tree.additions.map(entry => ({ ...entry, display:entry.name }))).map(entry => {
      const imported = profiles[entry.id];
      const edited = tree.profiles[entry.id];
      const group = edited?.group || imported?.group || entry.group || "unassigned";
      const form = edited?.form || imported?.form || entry.form || (/f1$/.test(group) ? "f1" : "unknown");
      return { ...entry, ...edited, group, form, traits:{ ...imported?.traits, ...edited?.traits },
        sources:[...new Set([edited?.source, imported?.source, ...entry.sources].filter(Boolean))] };
    });
    return { ...tree, records, index:new Map(records.map(record => [record.id, record])) };
  }).catch(error => {
    varietyArchive = undefined;
    throw error;
  });
  return varietyArchive;
}

function varietyTrait(record, field) {
  const value = record.traits[field];
  if (!value) return "待考证";
  const translation = traitTranslations[value] || value.replace("Medium-High kg/ha", "中至高").replace("kg/ha", "公斤／公顷");
  return escape(translation === value || !translation ? value : `${translation}（${value}）`);
}

async function renderVarieties(target, chosen, raw) {
  const hash = location.hash;
  const intro = heading("咖啡品种树", "Coffee Variety Tree · 从物种展开遗传群与育种类别，查看有来源的谱系和品种性状。");
  target.innerHTML = intro + '<p class="note" role="status">正在读取品种树…</p>';
  let tree;
  try { tree = await getVarietyArchive(); } catch {
    if (location.hash === hash) {
      target.innerHTML = intro + '<p class="error-box" role="alert">品种档案暂时无法载入。</p><button class="button" id="retry-variety">重新载入</button>';
      $("#retry-variety").onclick = () => renderVarieties(target, chosen, raw);
    }
    return;
  }
  if (location.hash !== hash) return;
  if (chosen === "compare") {
    renderVarietyCompare(target, tree, raw);
    return;
  }
  const selected = tree.index.get(chosen);
  if (selected) {
    renderVarietyDossier(target, tree, selected);
    return;
  }
  const selectSpecies = species.find(item => item.id === chosen);
  const typeNames = selectSpecies ? [selectSpecies] : species;
  const groupTitle = id => tree.groups[id]?.name || "遗传群待考证";
  const compareLinks = tree.compare.map(({name,ids}) => `<a class="chip" href="${varietyComparePath(ids)}">${escape(name)} ↗</a>`).join("");
  target.innerHTML = (selectSpecies ? heading(`${selectSpecies.name} <i>${selectSpecies.latin}</i>`, selectSpecies.text) : intro) +
    `<div class="variety-presets"><h2>容易混淆的品种</h2><div class="citations">${compareLinks}</div></div>
    ${selectSpecies?.id === "arabica" ? `<article class="card"><h2>祖先物种</h2><p>
      <a class="chip" href="#varieties/robusta">C. canephora · 罗布斯塔</a>
      <a class="chip" href="#varieties/eugenioides">C. eugenioides · 尤金尼奥伊德斯咖啡</a></p>${evidence(["arabica-genome"])}</article>` : ""}
    ${selectSpecies ? evidence(selectSpecies.sources) : ""}
    <div class="cards-tools variety-toolbar"><label class="toolbar-label" for="variety-search">搜索品种与别名</label>
      <input type="search" id="variety-search" placeholder="如铁皮卡、艺伎、SL28">
      <label class="toolbar-label" for="variety-form">材料类型</label><select id="variety-form"><option value="">全部材料类型</option>
      ${Object.entries(varietyForms).map(([id,name]) => `<option value="${id}">${name}</option>`).join("")}</select>
      ${selectSpecies ? '<a class="button" href="#varieties">全部物种与品种</a>' : ""}</div>
    <p id="variety-count" class="note" aria-live="polite"></p><div id="variety-list" class="variety-tree"></div>`;
  const search = $("#variety-search");
  const formSelect = $("#variety-form");
  function show() {
    const query = search.value.trim();
    const form = formSelect.value;
    const matches = tree.records.filter(record => (!selectSpecies || record.species === selectSpecies.id) &&
      (!form || record.form === form) &&
      isMatch([record.display, record.en, record.id, record.origin, groupTitle(record.group), tree.groups[record.group]?.en,
        ...(record.aliases || [])].filter(Boolean).join(" "), query));
    $("#variety-count").textContent = `${matches.length} 条品种和种质记录`;
    $("#variety-list").innerHTML = typeNames.map(item => {
      const branch = matches.filter(record => record.species === item.id);
      if ((query || form) && !branch.length) return "";
      const groups = new Map();
      for (const record of branch) {
        if (!groups.has(record.group)) groups.set(record.group, []);
        groups.get(record.group).push(record);
      }
      return `<details class="tree-species" ${item.id === "arabica" || selectSpecies || query || form ? "open" : ""}>
        <summary><span>${escape(item.name)} <i>${escape(item.latin)}</i></span><small>${branch.length} 条材料记录</small></summary>
        <div class="tree-branches">${!groups.size ? `<p class="note">${escape(item.text)}</p>${evidence(item.sources)}`
          : [...groups].map(([id, entries]) => `<details class="tree-group" ${query || form ? "open" : ""}>
          <summary><span>${escape(groupTitle(id))} <small>${escape(tree.groups[id]?.en)}</small></span><small>${entries.length} 条</small></summary>
          <ul class="tree-leaves">${entries.map(record => `<li><a href="${varietyLink(record.id)}">
            <strong>${escape(record.display)}</strong>${record.en !== record.display ? `<small>${escape(record.en)}</small>` : ""}
            <span>${varietyForms[record.form]}</span></a></li>`).join("")}</ul></details>`).join("")}</div>
        ${!selectSpecies ? `<a class="tree-species-link" href="#varieties/${item.id}">查看物种档案 ↗</a>` : ""}</details>`;
    }).join("") || empty("没有匹配的品种记录。");
  }
  search.oninput = formSelect.onchange = show;
  show();
}

function renderVarietyDossier(target, tree, record) {
  const group = tree.groups[record.group];
  const label = varietyForms[record.form];
  const links = tree.links.filter(link => link.to === record.id || link.from.includes(record.id));
  const locations = atlas.regions.filter(region => region.varieties.includes(record.id));
  const linkNode = id => `<a class="lineage-node${id === record.id ? " current" : ""}" href="${varietyLink(id)}">${escape(tree.index.get(id).display)}</a>`;
  const scope = species.find(item => item.id === record.species);
  const rows = Object.entries(varietyTraits).filter(([id]) => record.traits[id]);
  target.innerHTML = heading(escape(record.display), `${escape(record.en)} · ${escape(label)}`) +
    `<div class="cards-tools"><a class="button" href="#varieties">返回品种树</a><a class="chip" href="#varieties/${scope.id}">${escape(scope.name)} ↗</a>
    <span class="note">${escape(group?.name || "遗传群待考证")}${group ? ` · ${escape(group.en)}` : ""}</span>
    <button class="button" id="variety-add" type="button">加入品种对照</button></div>
    <article class="card"><h2>来源与身份</h2><p>${escape(record.origin || "原始名录记录了这一材料。地理来源和更细的选育过程可在所列资料中核对。")}</p>
      ${record.aliases?.length > 1 ? `<p class="scope">可用别名 ${escape(record.aliases.slice(1).join(" · "))}</p>` : ""}
      ${evidence(record.sources)}</article>
    <section class="dossier-section"><h3>已核实的育种关系</h3>
      ${links.length ? `<div class="lineage-list">${links.map(link => `<article class="lineage-row"><div class="lineage-path">
        <div class="lineage-parents">${link.from.map(linkNode).join("")}</div>
        <div class="lineage-arrow"><span>${relationNames[link.type]}</span><b aria-hidden="true">→</b></div>
        ${linkNode(link.to)}</div>${evidence([link.source])}</article>`).join("")}</div>`
        : '<p class="note">暂无足以连线的亲本或选育证据。</p>'}</section>
    <section class="dossier-section"><h3>形态、农艺与品质潜力</h3>
      ${rows.length ? `<dl class="trait-grid">${rows.map(([id,label]) => `<div><dt>${label}</dt><dd>${varietyTrait(record,id)}</dd></div>`).join("")}</dl>`
        : '<p class="note">目前可用资料未提供可对照的性状。</p>'}
      ${rows.length ? `<p class="note trait-scope">性状和品质潜力沿用名录及研究的评价范围。环境、种植管理与批次会影响实际结果。</p>` : ""}
      ${evidence(record.sources.slice(0,1))}</section>
    <section class="dossier-section"><h3>产地与批次记录</h3><div class="citations">${locations.map(region =>
      `<a class="chip" href="${regionPath(region.id)}">${escape(region.name)} ↗</a>`).join("")}
      <a class="button" href="#lots/variety/${safePath(record.en.split(" (")[0])}">查找同名批次 ↗</a>
      ${locations.length > 1 ? '<button class="button" id="variety-place-compare" type="button">比较这些产地</button>' : ""}</div></section>`;
  $("#variety-add").onclick = () => {
    varietyCompareIds = [...new Set([record.id, ...varietyCompareIds])].slice(0,4);
    navigate(varietyComparePath(varietyCompareIds));
  };
  if ($("#variety-place-compare")) $("#variety-place-compare").onclick = () => {
    compareIds = locations.slice(0,4).map(region => region.id);
    navigate("#compare");
  };
}

function renderVarietyCompare(target, tree, raw) {
  varietyCompareIds = [...new Set((raw || "").split(",").filter(id => tree.index.has(id)))].slice(0,4);
  if (!varietyCompareIds.length) varietyCompareIds = ["sl28","sl34"];
  const chosen = varietyCompareIds.map(id => tree.index.get(id));
  const traits = ["stature","leaf","bean","fruit","yield","rust","berry","quality"];
  const comparisons = [
    ["物种", record => escape(species.find(item => item.id === record.species).name)],
    ["来源与选育", record => escape(record.origin || record.traits.release || "待考证")],
    ["遗传群／育种类别", record => escape(tree.groups[record.group]?.name || "待考证")],
    ["材料类型", record => varietyForms[record.form]],
    ...traits.map(id => [varietyTraits[id], record => varietyTrait(record, id)]),
  ];
  target.innerHTML = heading("品种对照", "Variety comparison · 同时比较最多四种材料。品质潜力对应名录评估的条件。") +
    `<div class="cards-tools"><a class="button" href="#varieties">返回品种树</a>
    ${chosen.length < 4 ? `<label class="toolbar-label" for="variety-add-select">加入品种</label><select id="variety-add-select"><option value="">选择材料</option>
      ${tree.records.filter(record => !varietyCompareIds.includes(record.id)).map(record =>
        `<option value="${record.id}">${escape(record.display)}${record.display !== record.en ? ` · ${escape(record.en)}` : ""}</option>`).join("")}</select>` : ""}
    ${chosen.length > 1 ? '<button class="button" id="remove-variety" type="button">移除末列</button>' : ""}</div>
    <div class="table-wrap"><table class="comparison"><thead><tr><th scope="col">对照维度</th>
      ${chosen.map(record => `<th scope="col"><a href="${varietyLink(record.id)}">${escape(record.display)} ↗</a>
        <p class="note">${escape(record.en)}</p>${evidence(record.sources.slice(0,1))}</th>`).join("")}</tr></thead>
      <tbody>${comparisons.map(([title,value]) => `<tr><th scope="row">${title}</th>
        ${chosen.map(record => `<td>${value(record)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  if ($("#variety-add-select")) $("#variety-add-select").onchange = e => {
    if (e.currentTarget.value) navigate(varietyComparePath([...varietyCompareIds, e.currentTarget.value]));
  };
  if ($("#remove-variety")) $("#remove-variety").onclick = () => navigate(varietyComparePath(varietyCompareIds.slice(0,-1)));
}

const processKinds = { route:"基础处理路线", layer:"可叠加工序", term:"商品与地方称谓" };
const processRouteRows = [
  ["washed", "去皮，再除去大部分果胶", "带羊皮层豆", "终干后"],
  ["natural", "保留果皮和果肉", "整颗鲜果", "终干后"],
  ["honey", "去皮，仍留部分或大部分果胶", "带果胶和羊皮层的豆", "终干后"],
  ["pulped-natural", "剥去外果皮，通常带胶", "带果胶和羊皮层的豆", "终干后"],
  ["wet-hulled", "去皮和去胶，先部分干燥", "先带羊皮层，后裸豆", "终干前"],
];
let processDossiers;
function getProcessDossiers() {
  processDossiers ??= fetchJSON("./data/process-dossiers.json").catch(error => {
    processDossiers = undefined;
    throw error;
  });
  return processDossiers;
}

function processRouteTable() {
  return `<details class="process-matrix" open><summary>比较基础路线 <span>Compare processing routes</span></summary>
    <div class="table-wrap"><table><thead><tr><th>处理路线</th><th>干燥前</th><th>干燥时的物料</th><th>除去羊皮层</th></tr></thead>
    <tbody>${processRouteRows.map(([id, ...cells]) => `<tr><th scope="row"><a href="#process/${id}">${escape(methods.get(id).name)} ↗</a></th>
      ${cells.map(cell => `<td>${escape(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${evidence(["ico-process","processing-review"])}</details>`;
}

function renderProcess(target, chosen) {
  const selected = methods.get(chosen);
  if (selected) {
    renderProcessDetail(target, selected);
    return;
  }
  const groups = atlas.processGroups;
  const hash = location.hash;
  let estates = [];
  target.innerHTML = heading("处理法档案", `Processing Atlas · ${atlas.methods.length} 个条目，按基础路线、可叠加工序和商品称谓浏览。`) +
    processRouteTable() +
    `<div class="cards-tools variety-toolbar"><label class="toolbar-label" for="process-query">搜索处理法</label>
      <input id="process-query" type="search" placeholder="如厌氧日晒、Giling Basah、脱因">
      <label class="toolbar-label" for="process-kind">类别</label><select id="process-kind"><option value="">全部类别</option>${Object.entries(processKinds).map(([id,name]) =>
        `<option value="${id}">${name}</option>`).join("")}</select>
      <label class="toolbar-label" for="process-group">工序</label><select id="process-group"><option value="">全部工序</option>${groups.map(group =>
        `<option value="${group.id}">${escape(group.name)}</option>`).join("")}</select></div>
      <p id="process-count" class="note" aria-live="polite"></p><div id="process-estates"></div><div id="process-results"></div>`;
  function refresh() {
    const query = $("#process-query").value.trim();
    const group = $("#process-group").value;
    const kind = $("#process-kind").value;
    const results = atlas.methods.filter(method => (!kind || method.kind === kind) &&
      (!group || method.group === group) && isMatch(`${method.name} ${method.en} ${method.aliases.join(" ")} ${method.body}`, query));
    const cases = estates.filter(item => (!kind || item.methods.some(id => methods.get(id).kind === kind)) &&
      (!group || item.methods.some(id => methods.get(id).group === group)) &&
      isMatch([item.name,item.en,item.scope,item.record].join(" "), query));
    $("#process-count").textContent = `${results.length} 个工艺条目${cases.length ? ` · ${cases.length} 个庄园或处理站实例` : ""}`;
    $("#process-estates").innerHTML = cases.length ? `<details class="process-estates"${query ? " open" : ""}>
      <summary>庄园与处理站实例　${cases.length} 条</summary>${renderProcessingCases(cases)}</details>` : "";
    $("#process-results").innerHTML = groups.map(entry => {
      const items = results.filter(method => method.group === entry.id);
      if (!items.length) return "";
      return `<section class="process-section"><h2>${escape(entry.name)}</h2><p class="note">${escape(entry.body)}</p>
        <div class="collection">${items.map(method => `<article class="card process-card">
          <h2><a href="#process/${method.id}">${escape(method.name)} ↗</a></h2>
          <p class="scope">${escape(method.en)}</p><p>${escape(method.body)}</p></article>`).join("")}</div></section>`;
    }).join("") || (cases.length ? "" : empty("没有找到匹配工艺。"));
  }
  $("#process-query").oninput = $("#process-group").onchange = $("#process-kind").onchange = refresh;
  refresh();
  getProcessDossiers().then(data => {
    if (location.hash !== hash) return;
    estates = data.cases;
    refresh();
  }).catch(() => undefined);
}

function renderProcessingCases(cases) {
  return `<div class="collection">${cases.map(item => `<article class="card process-case"><h3>${escape(item.name)}</h3>
    <p class="scope">${escape(item.en)}</p><p>${escape(item.record)}</p><p class="scope">${escape(item.scope)}</p>
    <div class="citations">${item.methods.map(id => `<a class="chip" href="#process/${id}">${escape(methods.get(id).name)}</a>`).join("")}
    ${item.region ? `<a class="chip" href="${regionPath(item.region)}">查看产区地形 ↗</a>` : ""}</div>
    ${evidence(item.sources)}</article>`).join("")}</div>`;
}

async function renderProcessDetail(target, method) {
  const hash = location.hash;
  const header = heading(escape(method.name), escape(method.en));
  target.innerHTML = header + '<p class="note" role="status">正在读取工艺档案…</p>';
  let data;
  try {
    data = await getProcessDossiers();
  } catch {
    processDossiers = undefined;
    if (location.hash === hash) {
      target.innerHTML = header + '<p class="error-box" role="alert">工艺档案暂时无法载入。</p><button id="retry-process" class="button" type="button">重新载入</button>';
      $("#retry-process").onclick = () => renderProcessDetail(target, method);
    }
    return;
  }
  if (location.hash !== hash) return;
  const profile = data.profiles[method.id];
  if (!profile) {
    target.innerHTML = header + empty("工艺档案待补。") + '<a class="button" href="#process">查看全部处理法</a>';
    return;
  }
  const related = new Set([...(method.base || []), ...atlas.methods.filter(item => item.base?.includes(method.id)).map(item => item.id)]);
  const cases = data.cases.filter(item => item.methods.includes(method.id));
  const sites = atlas.regions.filter(region => region.methods.includes(method.id));
  const list = items => `<ul class="archive-list">${items.map(item => `<li>${escape(item)}</li>`).join("")}</ul>`;
  target.innerHTML = header +
    `<div class="cards-tools"><a class="button" href="#process">全部处理法</a>
      ${atlas.lotProcesses[method.id] ? `<a class="button" href="#lots/process/${method.id}">查看使用此处理法的批次 ↗</a>` : ""}
      ${cases.length ? '<button class="button" id="jump-process-cases" type="button">查看庄园实例 ↓</button>' : ""}</div>
    <section class="process-banner process-intro"><div><p class="process-class">${processKinds[method.kind]}</p><h2>工序如何组成</h2><p>${escape(method.body)}</p></div>
      <p>别称 ${escape(method.aliases.join(" · "))}</p></section>
    <ol class="workflow" aria-label="工序时间线">${profile.phases.map(([title, detail]) =>
      `<li><h3>${escape(title)}</h3><p>${escape(detail)}</p></li>`).join("")}</ol>
    <div class="collection process-notes"><article class="card"><h2>常见变体</h2>${list(profile.variants)}</article>
      <article class="card"><h2>相近做法的区别</h2>${list(profile.differences)}</article>
      <article class="card"><h2>阅读批次时要核对</h2>${list(profile.checks)}${evidence([...new Set([...method.sources, ...profile.sources])])}</article></div>
    ${related.size ? `<div class="citations process-links" aria-label="相关工艺条目">${[...related].map(id =>
      `<a class="chip" href="#process/${id}">${escape(methods.get(id).name)} ↗</a>`).join("")}</div>` : ""}
    ${cases.length ? `<section class="process-section" id="process-cases"><h2>庄园与处理站实例</h2>${renderProcessingCases(cases)}</section>` : ""}
    ${sites.length ? `<section class="dossier-section"><h3>风土档案</h3><div class="citations">${sites.map(region =>
      `<a class="chip" href="${regionPath(region.id)}">${escape(region.name)} ↗</a>`).join("")}</div></section>` : ""}`;
  if ($("#jump-process-cases")) $("#jump-process-cases").onclick = () => $("#process-cases").scrollIntoView();
}

function renderCases(region) {
  return atlas.cases.filter(item => !region || item.region === region).map(item =>
    `<section class="dossier"><div class="archive-head"><h2>${escape(item.title)}</h2>
      <a class="button" href="${regionPath(item.region)}">${escape(records.get(item.region).name)} ↗</a></div>
      <p class="note detail-tabs">${escape(item.scope)}</p><div class="collection">${item.samples.map(sample =>
        `<article class="card"><h2>${escape(sample.label)}</h2><p>${escape(sample.plot)} · ${escape(sample.month)}</p>
        <div class="citations"><a class="chip" href="#process/${sample.method}">${escape(methods.get(sample.method).name)}</a>
        <a class="chip" href="#varieties/${sample.variety}">${escape(varieties.get(sample.variety).display)}</a></div></article>`).join("")}</div>
      ${evidence(item.sources)}</section>`).join("");
}

const stageSelect = () => Object.entries(stages).map(([id, name]) => `<option value="${id}" ${id === calendarStage ? "selected" : ""}>${name}</option>`).join("");
function renderCalendar(target) {
  target.innerHTML = heading("咖啡季节日历", "月份来自有明确地域范围的报告。采收会因海拔、年份和地块而提前或推迟。") +
    `<div class="cards-tools"><label class="toolbar-label" for="calendar-stage">查看阶段</label><select id="calendar-stage">${stageSelect()}</select>
    <label class="toolbar-label" for="calendar-query">搜索产地</label><input id="calendar-query" type="search" placeholder="产区或国家"></div>
    <div class="table-wrap"><table class="calendar"><thead><tr><th>地区与证据范围</th>${Array.from({length:12}, (_, index) => `<th scope="col">${index + 1}月</th>`).join("")}</tr></thead><tbody>
    ${atlas.regions.filter(region => region.kind !== "model").map(region => {
      const entries = region.calendar.filter(item => item.stage === calendarStage);
      return (entries.length ? entries : [null]).map(entry =>
        `<tr data-origin="${region.id}"><th scope="row"><a href="${regionPath(region.id)}">${escape(region.name)} ↗</a><p class="note">${escape(region.country)} · ${entry ? escape(entry.scope) : "月份待考证"}</p>${entry ? evidence(entry.sources) : ""}</th>
        ${entry ? Array.from({length:12}, (_, index) => `<td>${entry.months.includes(index + 1) ? `<span class="season">${stages[calendarStage]}</span>` : "·"}</td>`).join("") : '<td colspan="12" class="note">资料待考证</td>'}</tr>`).join("");
    }).join("")}<tr id="calendar-empty" hidden><td colspan="13">暂无匹配产地。</td></tr></tbody></table></div>`;
  const search = $("#calendar-query");
  search.oninput = () => {
    const query = search.value.trim();
    let matches = 0;
    for (const row of target.querySelectorAll("[data-origin]")) {
      const place = records.get(row.dataset.origin);
      row.hidden = !isMatch(placeNames(place), query);
      if (!row.hidden) matches++;
    }
    $("#calendar-empty").hidden = matches > 0;
  };
  $("#calendar-stage").onchange = e => {
    calendarStage = e.currentTarget.value;
    const query = search.value;
    renderCalendar(target);
    $("#calendar-query").value = query;
    $("#calendar-query").oninput();
    $("#calendar-stage").focus();
  };
}

function renderCompare(target) {
  const workingList = atlas.regions.filter(region => region.kind !== "model" || compareIds.includes(region.id));
  const options = (chosen, emptyLabel = "", list = workingList) => (emptyLabel ? `<option value="">${emptyLabel}</option>` : "") + list.map(region =>
    `<option value="${region.id}" ${region.id === chosen ? "selected" : ""} ${region.id !== chosen && compareIds.includes(region.id) ? "disabled" : ""}>${escape(region.country)} · ${escape(region.name)}</option>`).join("");
  const chosen = compareIds.map(id => records.get(id));
  target.innerHTML = heading("风土对照", "并排查看最多四个产地。对照表保留来源的地理范围、样本条件与资料缺口。") +
    `<div class="cards-tools">${chosen.map((region, i) =>
      `<select class="compare-select" data-i="${i}" aria-label="产地 ${i + 1}">${options(region.id)}</select>`).join("")}
      ${chosen.length < 4 ? `<input id="compare-query" type="search" aria-label="搜索对比产地" placeholder="按名称筛选可添加产地"><select id="compare-add" aria-label="添加对比产地">${options("", "＋ 添加产地")}</select>` : ""}
      ${chosen.length > 2 ? '<button class="button" id="compare-remove" type="button">移除末列</button>' : ""}</div>
    <div class="table-wrap"><table class="comparison"><thead><tr><th scope="col">维度</th>${chosen.map(region => `<th scope="col"><a href="${regionPath(region.id)}">${escape(region.name)} ↗</a><p class="note">${escape(region.country)} · ${escape(region.admin)}</p></th>`).join("")}</tr></thead>
    <tbody>${["altitude","terrain","climate","soil","plant","process","harvest","flavor"].map(key =>
      `<tr><th scope="row">${facts[key] || "采收季节"}</th>${chosen.map(region => {
        if (key === "harvest") {
          const entries = region.calendar.filter(item => item.stage === key);
          return entries.length ? `<td>${entries.map(item => `<div class="comparison-season">${item.months.join("、")} 月<br><span class="note">${escape(item.scope)}</span>${evidence(item.sources)}</div>`).join("")}</td>` : "<td>待考证</td>";
        }
        const [value, ids] = region.facts[key];
        return `<td>${escape(value)}${evidence(ids)}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table></div>${renderCases()}`;
  target.querySelectorAll(".compare-select").forEach(select => select.onchange = e => {
    const i = Number(e.currentTarget.dataset.i);
    compareIds[i] = e.currentTarget.value;
    renderCompare(target);
    target.querySelector(`[data-i="${i}"]`).focus();
  });
  if ($("#compare-add")) $("#compare-add").onchange = e => {
    if (e.currentTarget.value) compareIds.push(e.currentTarget.value);
    renderCompare(target);
    target.querySelector(`[data-i="${compareIds.length - 1}"]`).focus();
  };
  if ($("#compare-query")) $("#compare-query").oninput = e => {
    const query = e.currentTarget.value.trim();
    const list = query ? atlas.regions.filter(region => !compareIds.includes(region.id) &&
      isMatch(placeNames(region), query)).slice(0, 100) : workingList;
    $("#compare-add").innerHTML = options("", list.length ? "＋ 添加产地" : "暂无匹配产地", list);
  };
  if ($("#compare-remove")) $("#compare-remove").onclick = () => {
    compareIds.pop();
    renderCompare(target);
    $("#compare-add").focus();
  };
}

function sourceCard(id) {
  const [title, author, type, date, scope, url] = atlas.sources[id];
  const zh = /\p{Script=Han}/u.test(title);
  return `<span class="eyeline">${escape(type)}</span><h2 id="evidence-title-${id}">${escape(zh ? title : scope)}</h2>
    ${zh ? "" : `<p class="scope" lang="en">${escape(title)}</p>`}
    <p>${escape(sourceName(author))} · ${escape(date || "发布日期待考证")}</p>${zh ? `<p class="scope">适用范围 ${escape(scope)}</p>` : ""}
    <a href="${escape(url)}" target="_blank" rel="noopener">查看原始资料 ↗</a>`;
}

const sourceDialog = $("#source-dialog");
document.addEventListener("click", event => {
  const link = event.target.closest("a[data-source]");
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !sourceDialog.showModal) return;
  const id = link.dataset.source;
  event.preventDefault();
  sourceDialog.innerHTML = `<div class="source-card"><form method="dialog"><button class="button" type="submit" autofocus>关闭</button></form>
    ${sourceCard(id)}<p class="dialog-actions"><a href="${sourcePath(id)}">档案来源页 ↗</a></p></div>`;
  sourceDialog.setAttribute("aria-labelledby", `evidence-title-${id}`);
  sourceDialog.querySelector(".dialog-actions a").addEventListener("click", () => sourceDialog.close());
  sourceDialog.showModal();
});

async function renderSources(target, chosen) {
  if (chosen && !Object.hasOwn(atlas.sources, chosen)) {
    const hash = location.hash;
    await getVarietyArchive().catch(() => undefined);
    if (location.hash !== hash) return;
  }
  target.innerHTML = heading("资料与方法", "地域范围、资料类型和核验时间与来源一起存档。地图点位表示参考位置，采样窗口用于阅读地形。") +
    `<div class="collection"><article class="card"><h2>目录和取样</h2><p>FAOSTAT 2024 年生咖啡有正产量的名录覆盖 ${atlas.coverage.positiveCountries} 个独立统计地区。MapSPAM 的 2020 年模型网格按中心点落区，约 9 公里一格；${format(atlas.coverage.unassignedCells)} 个格心在采用的行政图外，未归入行政档案。具名产区的行政替代轮廓用虚线。</p>${evidence(["faostat","spam","admin1"])}</article>
    <article class="card"><h2>地形的读法</h2><p>三维图使用 Mapzen Terrarium 数字高程数据，按产地重采样为 49 或 71 行。三维图默认垂直放大两倍，可调整为实地比例。剖面、图例和点读数显示原始高程的近似值。</p>${evidence(["world","dem"])}</article>
    <article class="card"><h2>资料可信度</h2><p><b>已交叉验证</b> 同一事实由两份列出的可靠资料共同支持。<br><b>有来源</b> 有可追溯资料，适用范围见条目。<br><b>待考证</b> 目前缺少足以填写该字段的来源。</p>
    <p><a class="chip" href="./data/open-origins.json" download>具名产区数据</a> <a class="chip" href="./data/primary-dossiers.json" download>原始资料档案数据</a> <a class="chip" href="./data/data-credits.txt">数据许可</a></p></article></div>
    <article class="card process-section"><h2>批次与届次</h2><p>目前收录 Anacafé 区域赛和 Cup of Excellence 公开结果。拍卖分包编号、杯测分数、产地与处理称谓按原表存档。组合处理只链接明确提及的工序。</p>
    <div class="citations"><a class="chip" href="./data/lot-register.json" download>Anacafé 批次</a><a class="chip" href="./data/coe-lots.json" download>Cup of Excellence 批次</a><a class="chip" href="./data/coe-editions.json" download>赛事和来源索引</a></div></article>
    <div class="detail-tabs">${chosen ? '<a class="button" href="#sources">全部来源</a>' : '<strong>档案来源</strong>'}</div>
    <div class="collection">${Object.keys(atlas.sources).filter(id => !chosen || chosen === id).map(id =>
      `<article class="card source-card" id="evidence-${id}">${sourceCard(id)}</article>`).join("")}</div>`;
}

function route() {
  const [page, type, raw] = location.hash.slice(1).split("/");
  const isMap = !["varieties","process","lots","calendar","compare","sources"].includes(page);
  $("#map-page").hidden = !isMap;
  $("#knowledge").hidden = isMap;
  document.querySelectorAll(".topnav a").forEach(link => {
    if (link.dataset.page === (isMap ? "map" : page)) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (isMap) {
    const region = type === "region" ? records.get(raw) : null;
    const country = type === "country" ? countries.get(raw) : null;
    let continent;
    try { continent = type === "continent" ? decodeURIComponent(raw) : ""; } catch { continent = ""; }
    const iso = region?.iso || country?.iso;
    const nextContinent = region?.continent || country?.continent || continents.find(name => name === continent);
    if (selection.iso !== iso || selection.continent !== nextContinent) {
      indexSettings.query = "";
      indexSettings.kind = "";
    }
    selection = { region, iso, continent:nextContinent };
    const same = currentMesh && oldPage === "map" && canvas.dataset.region === region?.id;
    if (!same) currentMesh = null;
    canvas.dataset.region = region?.id || "";
    mode = region ? "terrain" : "map";
    tab = "land";
    renderRail();
    renderDossier();
    showMap();
  } else {
    ++terrainRequest;
    const target = $("#knowledge");
    const renderer = { varieties: renderVarieties, process: renderProcess, lots: renderLots, calendar: renderCalendar, compare: renderCompare, sources: renderSources };
    renderer[page](target, type, raw);
  }
  if (oldPage && (oldPage !== (isMap ? "map" : page) || window.scrollY > $("#stage").offsetTop)) window.scrollTo(0, 0);
  oldPage = isMap ? "map" : page;
}

$("#zoom-in").onclick = () => (mode === "terrain" ? terrain : map).zoom(1.35);
$("#zoom-out").onclick = () => (mode === "terrain" ? terrain : map).zoom(1 / 1.35);
$("#reset").onclick = () => (mode === "terrain" ? terrain : map).reset();
window.addEventListener("hashchange", route);
route();
