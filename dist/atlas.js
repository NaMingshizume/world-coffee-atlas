import { worldMap } from "./geography.js";
import { terrainView } from "./terrain.js";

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
const [atlas, topology] = await Promise.all([fetchJSON("./data/atlas.json"), fetchJSON("./data/world.json")]).catch(() => {
  $("main").innerHTML = '<p class="shell error-box" role="alert">档案载入失败。请刷新后重试。</p>';
  return [];
});
if (!atlas) throw new Error("Atlas data could not be loaded");

const records = new Map(atlas.regions.map(record => [record.id, record]));
const primary = atlas.regions.filter(record => !record.parent);
const continents = Object.keys(levelIndex).filter(name => primary.some(region => region.continent === name));
const countries = new Map(primary.map(record => [record.iso, record]));
const varieties = new Map(atlas.varieties.map(record => [record.id, record]));
const methods = new Map(atlas.methods.map(record => [record.id, record]));
const canvas = $("#terrain"), geography = $("#geography"), help = $("#terrain-help");
const terrain = terrainView(canvas, help);
const map = worldMap(geography, $("#map-tooltip"), topology, atlas.regions, {
  region: id => navigate(regionPath(id)),
  country: iso => navigate(`#map/country/${iso}`),
});
const meshCache = new Map();
let selection = {}, mode = "map", tab = "land", currentMesh, profileRow, terrainRequest = 0, oldPage;
let compareIds = ["yirgacheffe", "nyeri"];
let calendarStage = "harvest";

function coordinates(region) {
  return `${Math.abs(region.lat).toFixed(3)}°${region.lat < 0 ? "S" : "N"}  ·  ${Math.abs(region.lon).toFixed(3)}°${region.lon < 0 ? "W" : "E"}`;
}

function evidence(ids, context = "") {
  if (!ids?.length) return "";
  return `<div class="citations">${ids.map(id =>
    `<a class="cite" href="${sourcePath(id)}" aria-label="${escape(atlas.sources[id][0])}">${escape(atlas.sources[id][1].split(" · ")[0].split(" / ")[0])}</a>`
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
    const rows = primary.filter(item => (!continent || item.continent === continent) && (!iso || item.iso === iso));
    rail.innerHTML = `<div class="rail-title"><h2>${iso ? escape(countries.get(iso).country) : continent || "产区索引"}</h2><span>${String(rows.length).padStart(2, "0")} / 产区</span></div>
      <p class="sub">选择一个产区，进入三维地形</p>
      <div class="rail-list">${rows.map(item => `<a class="rail-row" href="${regionPath(item.id)}"><span class="index">${levelIndex[item.continent]}</span>
        <span><strong>${escape(item.name)}</strong><small>${escape(item.country)} · ${escape(item.en)}</small></span><span class="next" aria-hidden="true">↗</span></a>`).join("")}</div>
      <div class="rail-context"><p>按大洲浏览</p><div class="continent-filters">${continents.map(name =>
        `<a class="chip" ${name === continent && !iso ? 'aria-current="location"' : ""} href="#map/continent/${safePath(name)}">${name}</a>`).join("")}</div></div>`;
    return;
  }
  const children = atlas.regions.filter(item => item.parent === region.id);
  rail.innerHTML = `<div class="rail-title"><span>${region.parent ? "微产区视窗" : "产区档案"}</span></div>
    <h2>${escape(region.name)}</h2><p class="sub">${escape(region.en)} · ${escape(region.country)}</p>
    <div class="coordinates">${coordinates(region)}<br><span class="coords-label">${escape(region.point)}</span></div>
    <p class="rail-copy">${escape(region.intro)}</p>${evidence(region.introSources)}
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

function renderControls() {
  const { continent, iso, region } = selection;
  const list = [['世界', '#map']];
  if (continent) list.push([continent, `#map/continent/${safePath(continent)}`]);
  if (iso) list.push([countries.get(iso).country, `#map/country/${iso}`]);
  if (region?.parent) list.push([records.get(region.parent).name, regionPath(region.parent)]);
  if (region) list.push([region.name, regionPath(region.id)]);
  $("#crumbs").innerHTML = list.map(([label, target], i) =>
    i === list.length - 1 ? `<span class="crumb-current" aria-current="location">${escape(label)}</span>`
      : `<a class="crumb-current" href="${target}">${escape(label)}</a><span aria-hidden="true">/</span>`).join("");
  $("#modes").innerHTML = region ? `<button type="button" data-mode="map" aria-pressed="${mode === "map"}">平面</button>
    <button type="button" data-mode="terrain" aria-pressed="${mode === "terrain"}">3D 地形</button>
    ${mode === "terrain" ? '<button id="relief" type="button" aria-label="切换高程倍率">垂直 ×2</button>' : ''}` : "";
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
    $("#legend").innerHTML = '<span class="map-key">档案参考点</span><span class="map-key band">南北回归线</span>';
    $("#credit").innerHTML = `底图 · <a href="${sourcePath("world")}">Natural Earth</a>`;
    map.select(selection);
    return;
  }
  $("#legend").textContent = "载入高程…";
  $("#credit").innerHTML = `高程 · <a href="${sourcePath("dem")}">Mapzen / AWS</a>`;
  help.textContent = "正在读取真实高程…";
  try {
    if (!meshCache.has(region.id)) {
      meshCache.set(region.id, fetchJSON(`./data/terrain-${region.id}.json`).catch(error => {
        meshCache.delete(region.id);
        throw error;
      }));
    }
    const data = await meshCache.get(region.id);
    if (request !== terrainRequest) return;
    currentMesh = data;
    profileRow = Math.floor(data.size / 2);
    terrain.load(data, region, row => { profileRow = row; renderProfile(); });
    $("#legend").innerHTML = `<span>${format(data.min)} m</span><span class="ramp" aria-hidden="true"></span><span>${format(data.max)} m</span> · ${data.span} km 视窗`;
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
  dossier.innerHTML = `<div class="archive-head"><h2>${escape(region.name)} · 风土档案</h2><span class="note">${escape(region.admin)}</span></div>
    <div class="detail-tabs" role="group" aria-label="档案分类">${Object.entries(groups).map(([key, [label]]) =>
      `<button class="tab" type="button" aria-pressed="${tab === key}" data-tab="${key}">${label}</button>`).join("")}</div>
    <div class="detail-body">${groups[tab][1].map(key => detailFact(region, key)).join("")}
      ${tab === "land" ? `<article class="fact"><div class="confidence">有来源</div><h3>地理参考点</h3><p>${coordinates(region)} · ${escape(region.point)}</p>${evidence(region.geoSources)}</article>` : ""}
      ${linked.length ? `<article class="fact"><h3>相关档案</h3><div class="citations">${linked.map(([name, href]) =>
        `<a class="button" href="${href}">${escape(name)} ↗</a>`).join("")}</div></article>` : ""}</div>
    ${tab === "land" ? '<section class="profile" id="elevation-profile" aria-label="地形剖面" hidden></section>' + renderPhoto(region.photo) : ""}
    ${tab === "people" ? renderCases(region.id) : ""}`;
  dossier.querySelectorAll("[data-tab]").forEach(button => button.onclick = () => {
    tab = button.dataset.tab;
    renderDossier();
    dossier.querySelector(`[data-tab="${tab}"]`).focus({ preventScroll:true });
  });
  renderProfile();
}

function renderPhoto(photo) {
  if (!photo) return "";
  return `<figure class="field-photo"><img src="./photos/${escape(photo.file)}" alt="${escape(photo.caption)}" loading="lazy">
    <figcaption><h3>${escape(photo.caption)}</h3>
    <a href="${sourcePath(photo.source)}">${escape(photo.credit)}</a> · <a href="${escape(photo.licenseUrl)}" target="_blank" rel="noopener">${escape(photo.license)}</a> · 缩放与格式转换</figcaption></figure>`;
}

const heading = (title, caption) => `<header class="section-head"><h1>${title}</h1><p>${caption}</p></header>`;
const empty = message => `<p class="fact">${message}</p>`;

function renderVarieties(target, chosen) {
  target.innerHTML = heading("品种谱系", "查看阿拉比卡栽培材料的选育和传播。每份档案列出本图已有的产地记录。") +
    '<div class="cards-tools"><label class="toolbar-label" for="variety-search">搜索品种</label><input type="search" id="variety-search" placeholder="如 SL28 或 Gesha"><a class="button" href="#varieties">全部品种</a></div><div class="collection" id="variety-list"></div>';
  const search = $("#variety-search");
  function show() {
    const text = search.value.trim().toLowerCase();
    const list = atlas.varieties.filter(variety => (!chosen || chosen === variety.id) && `${variety.name} ${variety.id} ${variety.type} ${variety.origin}`.toLowerCase().includes(text));
    $("#variety-list").innerHTML = list.map(variety => {
      const locations = atlas.regions.filter(region => region.varieties.includes(variety.id));
      return `<article class="card"><span class="eyeline">${escape(variety.type)} · Coffea arabica</span><h2>${escape(variety.name)}</h2>
        <p class="scope">${escape(variety.origin)}</p><p>${escape(variety.relation)}</p>
        ${variety.parents?.length ? `<p>相关亲本或祖代 ${variety.parents.map(id => `<a class="chip" href="#varieties/${id}">${escape(varieties.get(id).name)}</a>`).join(" ")}</p>` : ""}
        ${locations.length ? `<div class="citations" aria-label="地图中的产地记录">${locations.map(region => `<a class="button" href="${regionPath(region.id)}">${escape(region.name)} ↗</a>`).join("")}</div>` : ""}
        ${locations.length > 1 ? `<button class="button" type="button" data-pair="${locations.map(region => region.id).slice(0,4).join(",")}">比较同品种的产地</button>` : ""}
        ${evidence(variety.sources)}</article>`;
    }).join("") || empty("没有匹配的品种记录。");
    target.querySelectorAll("[data-pair]").forEach(button => button.onclick = () => {
      compareIds = button.dataset.pair.split(",");
      navigate("#compare");
    });
  }
  search.oninput = show;
  show();
}

function renderProcess(target, chosen) {
  target.innerHTML = heading("处理法档案", "沿着鲜果到生豆的工序，查看果皮、果胶、发酵环境与干燥方式怎样组合。") +
    (chosen ? '<p class="cards-tools"><a class="button" href="#process">查看全部处理法</a></p>' : "") +
    `<div class="collection">${atlas.methods.filter(method => !chosen || method.id === chosen).map(method =>
      `<article class="card"><h2>${escape(method.name)}</h2><p class="eyeline">${escape(method.steps)}</p><p>${escape(method.body)}</p>
      <div class="citations">${atlas.regions.filter(region => region.methods.includes(method.id)).map(region => `<a class="chip" href="${regionPath(region.id)}">${escape(region.name)} ↗</a>`).join("")}</div>
      ${evidence(method.sources)}</article>`).join("")}</div>`;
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
    `<div class="cards-tools"><label class="toolbar-label" for="calendar-stage">查看阶段</label><select id="calendar-stage">${stageSelect()}</select></div>
    <div class="table-wrap"><table class="calendar"><thead><tr><th>地区与证据范围</th>${Array.from({length:12}, (_, index) => `<th scope="col">${index + 1}月</th>`).join("")}</tr></thead><tbody>
    ${atlas.regions.map(region => {
      const entry = region.calendar.find(item => item.stage === calendarStage);
      return `<tr><th scope="row"><a href="${regionPath(region.id)}">${escape(region.name)} ↗</a><p class="note">${entry ? escape(entry.scope) : "月份待考证"}</p>${entry ? evidence(entry.sources) : ""}</th>
        ${entry ? Array.from({length:12}, (_, index) => `<td>${entry.months.includes(index + 1) ? `<span class="season">${stages[calendarStage]}</span>` : "·"}</td>`).join("") : '<td colspan="12" class="note">资料待考证</td>'}</tr>`;
    }).join("")}</tbody></table></div>`;
  $("#calendar-stage").onchange = e => {
    calendarStage = e.currentTarget.value;
    renderCalendar(target);
    $("#calendar-stage").focus();
  };
}

function renderCompare(target) {
  const options = (chosen, emptyLabel = "") => (emptyLabel ? `<option value="">${emptyLabel}</option>` : "") + atlas.regions.map(region =>
    `<option value="${region.id}" ${region.id === chosen ? "selected" : ""} ${region.id !== chosen && compareIds.includes(region.id) ? "disabled" : ""}>${escape(region.country)} · ${escape(region.name)}</option>`).join("");
  const chosen = compareIds.map(id => records.get(id));
  target.innerHTML = heading("风土对照", "并排查看最多四个产地。对照表保留来源的地理范围、样本条件与资料缺口。") +
    `<div class="cards-tools">${chosen.map((region, i) =>
      `<select class="compare-select" data-i="${i}" aria-label="产地 ${i + 1}">${options(region.id)}</select>`).join("")}
      ${chosen.length < 4 ? `<select id="compare-add" aria-label="添加对比产地">${options("", "＋ 添加产地")}</select>` : ""}
      ${chosen.length > 2 ? '<button class="button" id="compare-remove" type="button">移除末列</button>' : ""}</div>
    <div class="table-wrap"><table class="comparison"><thead><tr><th scope="col">维度</th>${chosen.map(region => `<th scope="col"><a href="${regionPath(region.id)}">${escape(region.name)} ↗</a><p class="note">${escape(region.country)} · ${escape(region.admin)}</p></th>`).join("")}</tr></thead>
    <tbody>${["altitude","terrain","climate","soil","plant","process","harvest","flavor"].map(key =>
      `<tr><th scope="row">${facts[key] || "采收季节"}</th>${chosen.map(region => {
        if (key === "harvest") {
          const item = region.calendar.find(entry => entry.stage === key);
          return item ? `<td>${item.months.join("、")} 月<br><span class="note">${escape(item.scope)}</span>${evidence(item.sources)}</td>` : "<td>待考证</td>";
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
  if ($("#compare-remove")) $("#compare-remove").onclick = () => {
    compareIds.pop();
    renderCompare(target);
    $("#compare-add").focus();
  };
}

function renderSources(target, chosen) {
  target.innerHTML = heading("资料与方法", "地域范围、资料类型和核验时间与来源一起存档。地图点位表示参考位置，采样窗口用于阅读地形。") +
    `<div class="collection"><article class="card"><h2>地形的读法</h2><p>三维图以 Mapzen Terrarium 数字高程瓦片为底，从缩放层级 12 解码并重采样为 71 × 71 网格。三维图默认垂直放大两倍，可调整为实地比例。剖面、图例和点读数显示原始高程的近似值。</p>${evidence(["world","dem"])}</article>
    <article class="card"><h2>资料可信度</h2><p><b>已交叉验证</b> 同一事实由两份列出的可靠资料共同支持。<br><b>有来源</b> 有可追溯资料，适用范围见条目。<br><b>待考证</b> 目前缺少足以填写该字段的来源。</p></article></div>
    <div class="detail-tabs">${chosen ? '<a class="button" href="#sources">全部来源</a>' : '<strong>档案来源</strong>'}</div>
    <div class="collection">${Object.entries(atlas.sources).filter(([id]) => !chosen || chosen === id).map(([id, [title, author, type, date, scope, url]]) =>
      `<article class="card source-card" id="evidence-${id}"><span class="eyeline">${escape(type)}</span><h2>${escape(title)}</h2>
      <p>${escape(author)} · ${escape(date || "发布日期待考证")}</p><p class="scope">适用范围 ${escape(scope)}<br>最后核验 ${escape(atlas.verified)}</p>
      <a href="${escape(url)}" target="_blank" rel="noopener">查看原始资料 ↗</a></article>`).join("")}</div>`;
}

function route() {
  const [page, type, raw] = location.hash.slice(1).split("/");
  const isMap = !["varieties","process","calendar","compare","sources"].includes(page);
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
    selection = { region, iso: region?.iso || country?.iso, continent: region?.continent || country?.continent || continents.find(name => name === continent) };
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
    const renderer = { varieties: renderVarieties, process: renderProcess, calendar: renderCalendar, compare: renderCompare, sources: renderSources };
    renderer[page](target, type);
  }
  if (oldPage && (oldPage !== (isMap ? "map" : page) || window.scrollY > $("#stage").offsetTop)) window.scrollTo(0, 0);
  oldPage = isMap ? "map" : page;
}

$("#zoom-in").onclick = () => (mode === "terrain" ? terrain : map).zoom(1.35);
$("#zoom-out").onclick = () => (mode === "terrain" ? terrain : map).zoom(1 / 1.35);
$("#reset").onclick = () => (mode === "terrain" ? terrain : map).reset();
window.addEventListener("hashchange", route);
route();
