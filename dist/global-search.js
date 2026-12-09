const types = { place:"产区与国家", variety:"品种", process:"处理法", estate:"庄园与处理站", source:"资料来源" };
const pageSize = 18;
const collator = new Intl.Collator("zh-CN", { sensitivity:"base", numeric:true });
const han = /\p{Script=Han}/u;

const fold = value => String(value ?? "").normalize("NFKD").replace(/\p{Mark}+/gu, "")
  .toLowerCase().replace(/[^\p{Letter}\p{Number}]+/gu, " ").trim();
const key = value => {
  const text = fold(value);
  return { text, compact:text.replaceAll(" ", "") };
};

export function searchRecords({ atlas, countries, species, tree, cases = [], sourceName = value => value }) {
  const records = new Map(atlas.regions.map(region => [region.id, region]));
  const processes = new Map(atlas.methods.map(method => [method.id, method]));
  const speciesById = new Map(species.map(item => [item.id, item]));
  const varietyMaterial = (tree?.records || atlas.varieties).map(item => ({
    type:"variety", label:"品种与种质", title:item.display || item.name, subtitle:item.en,
    context:tree?.groups[item.group]?.name || speciesById.get(item.species)?.name,
    aliases:[item.name, item.en, ...(item.aliases || [])], details:[item.origin, item.id],
    href:`#varieties/${item.id}`, priority:4,
  }));
  const entries = [
    ...[...countries.values()].map(item => ({
      type:"place", label:"国家与地区", title:item.name, subtitle:item.en, context:item.continent,
      aliases:item.iso === "156" ? ["中国","China"] : [], href:`#map/country/${item.iso}`, priority:8,
    })),
    ...atlas.regions.map(item => ({
      type:"place", label:item.kind === "model" ? "种植分布估计" : "产区", title:item.name, subtitle:item.en,
      context:[item.country, item.admin !== item.name && item.admin !== item.country ? item.admin : null].filter(Boolean).join(" · "),
      aliases:item.aliases || [], details:[item.country,item.admin,item.adminOriginal,item.tag],
      href:`#map/region/${item.id}`, priority:item.kind === "archive" ? 9 : item.kind === "model" ? 0 : 6,
    })),
    ...species.map(item => ({
      type:"variety", label:"物种", title:item.name, subtitle:item.latin,
      aliases:item.id === "robusta" ? ["Robusta","Canephora","中粒咖啡"] : [item.id],
      href:`#varieties/${item.id}`, priority:8,
    })),
    ...varietyMaterial,
    ...atlas.methods.map(item => ({
      type:"process", label:"处理法", title:item.name, subtitle:item.en,
      context:atlas.processGroups.find(group => group.id === item.group)?.name,
      aliases:item.aliases || [], details:[item.body, item.steps], href:`#process/${item.id}`, priority:5,
    })),
    ...cases.map(item => ({
      type:"estate", label:"庄园与处理站", title:item.name, subtitle:item.en,
      context:records.get(item.region)?.name,
      details:[item.scope, item.record, ...item.methods.flatMap(id => {
        const method = processes.get(id);
        return method ? [method.name, method.en, ...method.aliases] : [];
      })], href:`#process/case/${item.id}`, priority:3,
    })),
    ...Object.entries(atlas.sources).map(([id, [title, author, type, , scope]]) => ({
      type:"source", label:"资料来源", title:han.test(title) || !han.test(scope) ? title : scope,
      subtitle:han.test(title) || !han.test(scope) ? "" : title, context:sourceName(author),
      details:[title,author,type,scope], href:`#sources/${id}`, priority:0,
    })),
  ];
  return entries.map(item => ({ ...item,
    primary:[item.title, item.subtitle, ...(item.aliases || [])].map(key).filter(field => field.text),
    extra:key([item.context, ...(item.details || [])].filter(Boolean).join(" ")),
  }));
}

export function matchArchiveSearch(index, raw, type = "") {
  const query = key(raw);
  if (!query.text) return [];
  const terms = query.text.split(" ");
  return index.filter(item => !type || item.type === type).flatMap(item => {
    let score = 0;
    for (const field of item.primary) {
      if (field.compact === query.compact) score = Math.max(score, 120);
      else if (field.text.startsWith(query.text) || field.compact.startsWith(query.compact)) score = Math.max(score, 84);
      else if (field.text.includes(query.text) || field.compact.includes(query.compact)) score = Math.max(score, 65);
    }
    if (!score && terms.every(term => item.primary.some(field => field.text.includes(term)) || item.extra.text.includes(term))) {
      score = terms.every(term => item.primary.some(field => field.text.includes(term))) ? 49 : 20;
    }
    return score ? [{ item, score:score + item.priority }] : [];
  }).sort((a,b) => b.score - a.score || collator.compare(a.item.title,b.item.title)).map(({item}) => item);
}

export function createGlobalSearch(dialog, button, options) {
  const { escape, getVarietyArchive, getProcessDossiers } = options;
  let tree;
  let cases;
  let index = searchRecords(options);
  let hits = [];
  let type = "";
  let selected = -1;
  let limit = pageSize;
  let loading = false;
  let incomplete = false;
  dialog.innerHTML = `<div class="archive-search-head">
    <h2 id="archive-search-title">全站搜索</h2>
    <form method="dialog"><button class="archive-search-close" aria-label="关闭全站搜索" value="dismiss">×</button></form>
  </div>
  <div class="archive-search-field">
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
    <input id="archive-search-query" type="search" enterkeyhint="search" role="combobox" aria-label="搜索整个档案" aria-autocomplete="list"
      aria-controls="archive-search-results" aria-expanded="false" autocomplete="off" spellcheck="false" maxlength="160" placeholder="试试西达摩、Geisha 或山泉水脱因">
  </div>
  <div class="archive-search-tabs" aria-label="搜索类别">
    <button class="tab" type="button" aria-pressed="true" data-search-type="">全部</button>
    ${Object.entries(types).map(([id,name]) => `<button class="tab" type="button" aria-pressed="false" data-search-type="${id}">${name}</button>`).join("")}
  </div>
  <p class="archive-search-status" role="status"></p>
  <div class="archive-search-body">
    <ul class="archive-search-results" id="archive-search-results" role="listbox" aria-label="全站搜索结果" hidden></ul>
    <button class="archive-search-more button" type="button" hidden>显示更多结果</button>
  </div>`;
  const input = dialog.querySelector("#archive-search-query");
  const results = dialog.querySelector("#archive-search-results");
  const status = dialog.querySelector(".archive-search-status");
  const more = dialog.querySelector(".archive-search-more");
  const tabs = [...dialog.querySelectorAll("[data-search-type]")];

  function select(index, scroll = false) {
    const previous = results.children[selected];
    if (previous) previous.setAttribute("aria-selected","false");
    selected = index;
    const item = results.children[selected];
    if (!item) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    item.setAttribute("aria-selected","true");
    input.setAttribute("aria-activedescendant",item.id);
    if (scroll) item.scrollIntoView({ block:"nearest" });
  }
  function refresh(keepPosition = false) {
    hits = matchArchiveSearch(index, input.value, type);
    const shown = hits.slice(0, limit);
    const previous = selected;
    results.hidden = !shown.length;
    input.setAttribute("aria-expanded",String(!results.hidden));
    more.hidden = limit >= hits.length;
    results.innerHTML = shown.map((item, i) => `<li id="archive-search-option-${i}" role="option" aria-selected="false">
      <a href="${escape(item.href)}" tabindex="-1">
        <span class="archive-search-result-text"><strong>${escape(item.title)}</strong>
          ${item.subtitle && item.subtitle !== item.title ? `<small lang="en">${escape(item.subtitle)}</small>` : ""}
          ${item.context && item.context !== item.title ? `<small>${escape(item.context)}</small>` : ""}</span>
        <span class="archive-search-type">${escape(item.label)}</span>
      </a></li>`).join("");
    selected = -1;
    select(shown.length ? Math.min(keepPosition ? Math.max(0,previous) : 0,shown.length - 1) : -1);
    if (!keepPosition) results.parentElement.scrollTop = 0;
    const query = input.value.trim();
    const progress = loading ? " · 正在读取扩展档案" : incomplete ? " · 部分档案暂未载入，重新打开可重试" : "";
    status.textContent = query ? (hits.length ? `找到 ${hits.length} 条结果${progress}` : `没有找到匹配结果${progress}`)
      : "输入中文名、英文名或别名，直达相应档案。";
  }
  function loadMoreRecords() {
    if (loading || (tree && cases)) return;
    loading = true;
    refresh(true);
    Promise.allSettled([tree || getVarietyArchive(), cases || getProcessDossiers().then(data => data.cases)]).then(([varieties, processes]) => {
      if (varieties.status === "fulfilled") tree = varieties.value;
      if (processes.status === "fulfilled") cases = processes.value;
      incomplete = !tree || !cases;
      loading = false;
      index = searchRecords({ ...options, tree, cases });
      refresh(true);
    });
  }
  tabs.forEach(tab => tab.addEventListener("click", () => {
    type = tab.dataset.searchType;
    tabs.forEach(item => item.setAttribute("aria-pressed", String(item === tab)));
    limit = pageSize;
    refresh();
    input.focus();
  }));
  more.addEventListener("click", () => {
    const next = limit;
    limit += pageSize;
    refresh(true);
    input.focus({ preventScroll:true });
    select(next, true);
  });
  input.addEventListener("input", () => { limit = pageSize; refresh(); });
  input.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
      return;
    }
    if (!hits.length) return;
    const shown = Math.min(hits.length,limit);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      select((selected + (event.key === "ArrowDown" ? 1 : shown - 1)) % shown, true);
    } else if (event.key === "Enter") {
      event.preventDefault();
      results.children[selected]?.querySelector("a").click();
    }
  });
  results.addEventListener("click", event => {
    if (event.target.closest("a") && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) dialog.close();
  });
  dialog.addEventListener("close", () => button.focus({ preventScroll:true }));
  return () => {
    if (!dialog.open) {
      type = "";
      limit = pageSize;
      tabs.forEach(tab => tab.setAttribute("aria-pressed", String(tab.dataset.searchType === "")));
      dialog.showModal();
    }
    input.focus();
    input.select();
    refresh();
    loadMoreRecords();
  };
}
