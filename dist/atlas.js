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

$("#coverage-summary").innerHTML = `<span><b>${format(countries.size)}</b> 个生产国和地区</span><span><b>${format(atlas.regions.length)}</b> 个产区与种植位置</span>`;

function coordinates(region) {
  return `${Math.abs(region.lat).toFixed(3)}°${region.lat < 0 ? "S" : "N"}  ·  ${Math.abs(region.lon).toFixed(3)}°${region.lon < 0 ? "W" : "E"}`;
}

function evidence(ids, context = "") {
  if (!ids?.length) return "";
  return `<div class="citations">${ids.map(id =>
    `<a class="cite" data-source="${id}" href="${sourcePath(id)}" aria-label="${escape(atlas.sources[id][0])}">${escape(atlas.sources[id][1].split(" · ")[0].split(" / ")[0])}</a>`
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
        isMatch(`${item.name} ${item.en} ${item.country} ${item.admin}`, query));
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
  $("#modes").innerHTML = region ? `<button type="button" data-mode="map" aria-pressed="${mode === "map"}">平面</button>
    <button type="button" data-mode="terrain" aria-pressed="${mode === "terrain"}">3D 地形</button>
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
      ? '<span class="map-key">具名产区</span><span class="map-key model-key">模型位置</span><span class="map-key area-key">估计网格</span>'
      : '<span class="map-key">生产国和地区</span><span class="map-key band">南北回归线</span>';
    $("#credit").innerHTML = `底图 · <a href="${sourcePath("world")}">Natural Earth</a>`;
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
  $("#credit").innerHTML = `高程 · <a href="${sourcePath("dem")}">Mapzen / AWS</a>`;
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
    $("#legend").innerHTML = `<span>${format(data.min)} m</span><span class="ramp" aria-hidden="true"></span><span>${format(data.max)} m</span> · ${data.span} km 视窗${data.min < -40 ? "（含水下高程）" : ""}`;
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
  const linked = tab === "plant" ? region.varieties.map(id => [varieties.get(id).name, `#varieties/${id}`])
    : tab === "people" ? region.methods.map(id => [methods.get(id).name, `#process/${id}`]) : [];
  dossier.innerHTML = `<div class="archive-head"><div><h2>${escape(region.name)} · 风土档案</h2>
    ${region.dossier ? `<p class="archive-source">${escape(region.dossier)}</p>` : ""}</div><span class="note">${escape(region.admin)}</span></div>
    <div class="detail-tabs" role="group" aria-label="档案分类">${Object.entries(groups).map(([key, [label]]) =>
      `<button class="tab" type="button" aria-pressed="${tab === key}" data-tab="${key}">${label}</button>`).join("")}</div>
    <div class="detail-body">${groups[tab][1].map(key => detailFact(region, key)).join("")}
      ${tab === "land" ? `<article class="fact"><div class="confidence">有来源</div><h3>地理参考点</h3><p>${coordinates(region)} · ${escape(region.point)}</p>${evidence(region.geoSources)}</article>` : ""}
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

async function renderLots(target, type, raw) {
  const startingHash = location.hash;
  const intro = heading("咖啡批次档案", "按产地、品种、处理法和届次检索。名次和杯测分数对应各届赛事的原始分组。");
  target.innerHTML = intro + '<p class="note" role="status">正在读取批次档案…</p>';
  let lots;
  try {
    lotRegister ??= readLotRegister(fetchJSON, atlas.lotEditions).then(rows => rows.map(lot => ({
      ...lot, key:estateKey(lot),
      search:normalizedSearch([
        lot.farm, lot.producer, lot.locality, lotText(lot), lot.processLabel, lot.group,
        lot.year, lot.category, countries.get(lot.iso).name, countries.get(lot.iso).en,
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
      const cultivar = varietyWords(lotText(lot));
      return requestedVariety.every(word => cultivar.includes(word));
    }) : lots;
  if (selected && scope.length > 1) scope.sort((a, b) => Number(b === selected) - Number(a === selected));
  const title = selected ? lotName(selected) : scope[0] && estate ? lotName(scope[0])
    : origin?.name || (edition && atlas.sources[edition][0]) || varietyName;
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
    const group = [lot.group, lot.category !== lot.group && lot.category].filter(Boolean).join(" · ");
    return `<article class="lot-row${selected?.id === lot.id ? " lot-selected" : ""}" ${selected?.id === lot.id ? 'aria-current="true"' : ""}>
      <div><h3><a href="#lots/${lot.id}">${escape(lotName(lot))}</a></h3>
        ${lot.farm && lot.producer ? `<p class="note">${escape(lot.producer)}</p>` : ""}
        <p class="note">${escape([country.name, lot.locality].filter(Boolean).join(" · "))}</p>
        ${lot.altitudeM ? `<p class="note">批次海拔 ${format(lot.altitudeM)} m</p>` : ""}
        ${!context && frequencies.get(lot.key) > 1 ? `<a class="lot-related" href="${estatePath(lot)}">同庄园 · ${frequencies.get(lot.key)} 条 ↗</a>` : ""}</div>
      <div><span class="lot-label">品种原名</span>${lot.variety
        ? `<a class="lot-variety" href="#lots/variety/${safePath(lot.variety)}">${escape(lot.variety)}</a>` : '<p class="note">品种待考证</p>'}
        <p class="note">${escape(lot.processLabel || "处理法待考证")}</p>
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

function renderVarieties(target, chosen) {
  const selected = varieties.get(chosen);
  const selectSpecies = species.find(item => item.id === chosen);
  target.innerHTML = heading(selected?.name || selectSpecies?.name || "物种与品种谱系",
    selectSpecies?.text || (selected ? "栽培材料与资料来源" : `按物种识别 ${atlas.varieties.length} 个栽培材料与地方称谓，查看可追溯的品种档案和产地记录。`)) +
    (!chosen ? `<div class="species-index collection">${species.map(item =>
      `<article class="card"><span class="eyeline">咖啡物种</span><h2><a href="#varieties/${item.id}">${escape(item.name)} ↗</a></h2>
      <p class="scope"><i>${escape(item.latin)}</i></p><p>${escape(item.text)}</p>${evidence(item.sources)}</article>`).join("")}</div>` : "") +
    (selectSpecies ? evidence(selectSpecies.sources) : "") +
    '<div class="cards-tools variety-toolbar"><label class="toolbar-label" for="variety-search">搜索品种</label><input type="search" id="variety-search" placeholder="如 SL28 或 Gesha"><a class="button" href="#varieties">全部物种与品种</a></div><p id="variety-count" class="note"></p><div class="collection" id="variety-list"></div><div class="cards-tools" id="variety-more"></div>';
  const search = $("#variety-search");
  let visible = 24;
  function show() {
    const text = search.value.trim();
    const list = atlas.varieties.filter(variety => (!chosen || chosen === variety.id || chosen === variety.species) &&
      isMatch(`${variety.name} ${variety.id} ${variety.type} ${variety.origin || ""}`, text));
    $("#variety-count").textContent = list.length ? `${list.length} 条品种与称谓记录` : "";
    $("#variety-list").innerHTML = list.slice(0, visible).map(variety => {
      const locations = atlas.regions.filter(region => region.varieties.includes(variety.id));
      const latin = species.find(item => item.id === variety.species)?.latin;
      return `<article class="card"><span class="eyeline">${escape(variety.type)} · ${escape(latin)}</span>
        <h2>${selected ? escape(variety.name) : `<a href="#varieties/${variety.id}">${escape(variety.name)} ↗</a>`}</h2>
        ${variety.origin ? `<p class="scope">${escape(variety.origin)}</p>` : ""}
        ${variety.relation ? `<p>${escape(variety.relation)}</p>` : '<p class="scope">名录条目。详细性状和育种来源见原始品种记录。</p>'}
        ${variety.parents?.length ? `<p>相关亲本或祖代 ${variety.parents.map(id => `<a class="chip" href="#varieties/${id}">${escape(varieties.get(id).name)}</a>`).join(" ")}</p>` : ""}
        ${locations.length ? `<div class="citations" aria-label="地图中的产地记录">${locations.slice(0, selected ? locations.length : 3).map(region => `<a class="button" href="${regionPath(region.id)}">${escape(region.name)} ↗</a>`).join("")}</div>` : ""}
        ${selected && locations.length > 1 ? `<button class="button details-link" type="button" data-pair="${locations.map(region => region.id).slice(0,4).join(",")}">比较同品种的产地</button>` : ""}
        ${selected ? `<a class="button details-link" href="#lots/variety/${safePath(selected.name.split(" (")[0])}">查找同名品种批次 ↗</a>` : ""}
        ${evidence(variety.sources)}</article>`;
    }).join("") || empty("没有匹配的品种记录。");
    $("#variety-more").innerHTML = visible < list.length ? '<button class="button" type="button">显示更多品种</button>' : "";
    $("#variety-more button")?.addEventListener("click", () => { visible += 24; show(); });
    target.querySelectorAll("[data-pair]").forEach(button => button.onclick = () => {
      compareIds = button.dataset.pair.split(",");
      navigate("#compare");
    });
  }
  search.oninput = () => { visible = 24; show(); };
  show();
}

function renderProcess(target, chosen) {
  const selected = methods.get(chosen);
  const groups = atlas.processGroups;
  const stepList = steps => `<ol class="steps" aria-label="工序">${steps.split(" → ").map(step => `<li>${escape(step)}</li>`).join("")}</ol>`;
  target.innerHTML = heading(selected?.name || "处理法档案", selected?.en || `${atlas.methods.length} 个条目，从鲜果分选到生豆调理。按工序组织常见路线、地方称谓和实验做法。`) +
    (selected ? `<div class="cards-tools"><a class="button" href="#process">查看全部处理法</a>
      ${atlas.lotProcesses[selected.id] ? `<a class="button" href="#lots/process/${selected.id}">查看使用此处理法的批次 ↗</a>` : ""}</div>`
      : `<section class="process-banner"><div><h2>从鲜果到生豆</h2><p>先选主处理路线，再查看发酵、去胶与干燥怎样组合。</p></div>
        ${stepList("鲜果 → 去皮或整果 → 发酵与调理 → 干燥 → 生豆")}</section>
        <div class="cards-tools"><label class="toolbar-label" for="process-query">搜索工艺</label><input id="process-query" type="search" placeholder="如湿刨、Giling Basah、脱因">
          <label class="toolbar-label" for="process-group">工序</label><select id="process-group"><option value="">全部工序</option>${groups.map(group =>
           `<option value="${group.id}">${escape(group.name)}</option>`).join("")}</select></div>`) +
    '<div id="process-results"></div>';
  function card(method) {
    const sites = atlas.regions.filter(region => region.methods.includes(method.id));
    const linked = [...(method.base || []), ...atlas.methods.filter(candidate => candidate.base?.includes(method.id)).map(candidate => candidate.id)];
    return `<article class="card process-card">
      <span class="caption">${escape(groups.find(group => group.id === method.group).name)}</span>
      <h2>${selected ? escape(method.name) : `<a href="#process/${method.id}">${escape(method.name)} ↗</a>`}</h2>
      <p class="scope">${escape(method.en)}</p>${stepList(method.steps)}
      <p>${escape(method.body)}</p>
      <div class="citations">${linked.map(id => `<a class="chip" href="#process/${id}">${escape(methods.get(id).name)}</a>`).join("")}</div>
      ${sites.length && selected ? `<p class="note details-link">产地档案</p><div class="citations">${sites.map(region => `<a class="chip" href="${regionPath(region.id)}">${escape(region.name)} ↗</a>`).join("")}</div>` : ""}
      ${sites.length && !selected ? `<a class="note details-link" href="#process/${method.id}">${sites.length} 个关联产地 ↗</a>` : ""}
      <div class="record note">${escape(method.record)}</div>${evidence(method.sources)}</article>`;
  }
  function refresh() {
    const query = $("#process-query")?.value.trim() || "";
    const group = $("#process-group")?.value || "";
    const results = atlas.methods.filter(method => (!selected || method.id === selected.id) &&
      (!group || method.group === group) && isMatch(`${method.name} ${method.en} ${method.aliases.join(" ")} ${method.body}`, query));
    $("#process-results").innerHTML = (selected
      ? `<div class="collection">${results.map(card).join("")}</div>`
      : groups.map(entry => {
        const items = results.filter(method => method.group === entry.id);
        return items.length ? `<section class="process-section"><h2>${escape(entry.name)}</h2><p class="note">${escape(entry.body)}</p>
        <div class="collection">${items.map(card).join("")}</div></section>` : "";
      }).join("")) || empty("没有找到匹配工艺。");
  }
  if (!selected) {
    $("#process-query").oninput = refresh;
    $("#process-group").onchange = refresh;
  }
  refresh();
}

function renderCases(region) {
  return atlas.cases.filter(item => !region || item.region === region).map(item =>
    `<section class="dossier"><div class="archive-head"><h2>${escape(item.title)}</h2>
      <a class="button" href="${regionPath(item.region)}">${escape(records.get(item.region).name)} ↗</a></div>
      <p class="note detail-tabs">${escape(item.scope)}</p><div class="collection">${item.samples.map(sample =>
        `<article class="card"><h2>${escape(sample.label)}</h2><p>${escape(sample.plot)} · ${escape(sample.month)}</p>
        <div class="citations"><a class="chip" href="#process/${sample.method}">${escape(methods.get(sample.method).name)}</a>
        <a class="chip" href="#varieties/${sample.variety}">${escape(varieties.get(sample.variety).name)}</a></div></article>`).join("")}</div>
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
      row.hidden = !isMatch(`${place.name} ${place.en} ${place.country}`, query);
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
      isMatch(`${region.name} ${region.en} ${region.country}`, query)).slice(0, 100) : workingList;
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
  return `<span class="eyeline">${escape(type)}</span><h2 id="evidence-title-${id}">${escape(title)}</h2>
    <p>${escape(author)} · ${escape(date || "发布日期待考证")}</p><p class="scope">适用范围 ${escape(scope)}</p>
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

function renderSources(target, chosen) {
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
