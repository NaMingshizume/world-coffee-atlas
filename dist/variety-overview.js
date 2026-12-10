import { routeFamilyLinks, roundedFamilyPath } from "./variety-routing.js";

const relationLabels = {
  cross:"杂交", mutation:"自然突变", selection:"选育", ancestor:"祖代组成",
};

export const varietyBranchId = record => record.group === "unassigned" ? "unassigned-" + record.species : record.group;
const branchPath = id => "#varieties/branch/" + encodeURIComponent(id);
const graphPath = id => "#varieties/graph/" + encodeURIComponent(id);
const speciesPath = id => "#varieties/" + encodeURIComponent(id);

export function buildVarietyOverview(tree, species) {
  const taxa = species.map(item => ({ ...item, branches:[] }));
  const bySpecies = new Map(taxa.map(item => [item.id, item]));
  const branches = new Map();
  for (const [id, group] of Object.entries(tree.groups)) {
    branches.set(id, { ...group, id, records:[], relations:new Set() });
  }
  for (const record of tree.records) {
    const id = varietyBranchId(record);
    if (!branches.has(id)) branches.set(id, {
      id, species:record.species, name:"遗传群待考证", en:"Unassigned",
      description:"已有材料档案，遗传群仍待查证。", records:[], relations:new Set(),
    });
    branches.get(id).records.push(record);
  }
  for (const branch of branches.values()) {
    const taxon = bySpecies.get(branch.species);
    taxon.branches.push(branch);
  }
  const crossings = new Map();
  for (const link of tree.links) {
    const target = varietyBranchId(tree.index.get(link.to));
    const sources = new Set(link.from.map(id => varietyBranchId(tree.index.get(id))));
    branches.get(target).relations.add(link);
    for (const source of sources) {
      branches.get(source).relations.add(link);
      if (source === target) continue;
      const key = source + "/" + target;
      if (!crossings.has(key)) crossings.set(key, { from:source, to:target, links:[] });
      crossings.get(key).links.push(link);
    }
  }
  return { taxa, branches, crossings:[...crossings.values()] };
}

export function renderVarietyOverview(overview, tree, escape, evidence) {
  const { taxa, crossings } = overview;
  const longestBranch = Math.max(1, ...taxa.map(taxon => taxon.branches.length));
  const speciesOrder = [...taxa.filter(taxon => taxon.id !== "robusta"), ...taxa.filter(taxon => taxon.id === "robusta")];
  const renderSpecies = taxon => `<a class="family-species" data-taxon="${escape(taxon.id)}" href="${speciesPath(taxon.id)}">
    <strong>${escape(taxon.name)}</strong><i lang="la">${escape(taxon.latin)}</i>
  </a>`;
  return `<section class="variety-overview" aria-label="品种树总览">
    <div class="family-toolbar">
      <div class="family-key"><span><i></i>分类归属</span><span><i class="dashed"></i>跨分支谱系 · ${crossings.length} 条</span></div>
      <div class="family-selection">
        <p id="family-status" aria-live="polite">点击分支，查看它的谱系连线。</p>
        <a class="button primary" data-open-branch hidden>查看分支谱系</a>
        <button class="button" type="button" data-clear-branch hidden>取消高亮</button>
      </div>
    </div>
    <section class="family-focus" aria-labelledby="family-focus-title" tabindex="-1" hidden></section>
    <div class="family-stage">
      <svg class="family-connections" aria-hidden="true">
        <defs>
          <marker id="family-arrow" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#72897e"/></marker>
          <marker id="family-arrow-active" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#a24d2c"/></marker>
        </defs>
        <g class="family-taxonomy"></g><g class="family-lineage"></g>
      </svg>
      <div class="variety-root">
        <div><h2 tabindex="-1">咖啡属</h2><i lang="la">Coffea</i></div>
        <p>${taxa.length} 个物种 <span>·</span> ${tree.records.length} 项材料 <span>·</span> ${tree.links.length} 组谱系记录</p>
      </div>
      <div class="family-species-row">${speciesOrder.map(renderSpecies).join("")}</div>
      <div class="family-branches" style="--family-rows:${Math.ceil(longestBranch/2)};--family-mobile-rows:${longestBranch}">${taxa.filter(taxon => taxon.branches.length).map(taxon => `<ul aria-label="${escape(taxon.name)}分支" data-species="${escape(taxon.id)}">
        ${taxon.branches.map(branch => `<li><button class="family-branch" type="button" data-branch="${escape(branch.id)}" aria-pressed="false">
          <span><strong>${escape(branch.name)}</strong><small lang="en">${escape(branch.en)}</small></span><span class="branch-count" aria-label="${branch.records.length} 项材料">${branch.records.length}</span>
        </button></li>`).join("")}
      </ul>`).join("")}</div>
    </div>
    <div class="variety-species-lineage">
      <p><a href="#varieties/robusta">罗布斯塔</a> ＋ <a href="#varieties/eugenioides">尤金尼奥伊德斯咖啡</a> <span aria-label="为祖先物种">→</span> <a href="#varieties/arabica">阿拉比卡</a></p>
      ${evidence(["arabica-genome"], "物种祖源")}
    </div>
  </section>`;
}

function renderFamilyFocus(overview, branch, escape) {
  function group(edges, flow, title) {
    if (!edges.length) return "";
    const items = edges.map(({from,to,links}) => {
      const neighbor = overview.branches.get(flow === "incoming" ? from : to);
      return `<li><button type="button" class="family-focus-node" data-branch="${escape(neighbor.id)}">
        <strong>${escape(neighbor.name)}</strong><small>${links.length} 组谱系记录</small>
      </button></li>`;
    }).join("");
    return `<section class="family-focus-group ${flow}">
      <h3>${title}</h3><ul>${items}</ul>
    </section>`;
  }
  const sources = overview.crossings.filter(edge => edge.to === branch.id);
  const targets = overview.crossings.filter(edge => edge.from === branch.id);
  return `${group(sources, "incoming", "来源分支")}
    <div class="family-focus-current">
      <h2 id="family-focus-title">${escape(branch.name)}</h2>
      <p><span lang="en">${escape(branch.en)}</span> · ${branch.records.length} 项材料</p>
    </div>
    ${group(targets, "outgoing", "指向的分支")}
    ${!sources.length && !targets.length ? '<p class="family-focus-empty note">暂无跨分支连线。可以打开分支谱系，查看本分支的材料与记录。</p>' : ""}`;
}


export function mountVarietyOverview(host, overview, escape) {
  const stage = host.querySelector(".family-stage");
  const focusView = host.querySelector(".family-focus");
  const mobile = matchMedia("(max-width:760px)");
  const svg = stage.querySelector("svg");
  const root = stage.querySelector(".variety-root");
  const taxLayer = svg.querySelector(".family-taxonomy");
  const lineage = svg.querySelector(".family-lineage");
  const taxa = [...stage.querySelectorAll("[data-taxon]")];
  const buttons = new Map([...stage.querySelectorAll("[data-branch]")].map(node => [node.dataset.branch, node]));
  const status = host.querySelector("#family-status");
  const open = host.querySelector("[data-open-branch]");
  const clear = host.querySelector("[data-clear-branch]");
  const paths = overview.crossings.map(({from,to}) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", "path");
    node.dataset.from = from;
    node.dataset.to = to;
    lineage.append(node);
    return node;
  });
  let active;
  let branchBoxes, routeBounds, allRoutes;
  function showRoutes() {
    if (!allRoutes || stage.hidden) return;
    if (!active) {
      paths.forEach((path,index) => path.setAttribute("d", allRoutes[index]));
      return;
    }
    const selected = paths.filter(path => path.dataset.from === active || path.dataset.to === active);
    const routes = routeFamilyLinks(branchBoxes, selected.map(path => path.dataset), routeBounds);
    selected.forEach((path,index) => path.setAttribute("d", roundedFamilyPath(routes[index])));
  }

  function select(id, moveFocus = false) {
    const wasFocused = !focusView.hidden;
    active = id;
    const branch = overview.branches.get(id);
    const neighbors = new Set();
    let incoming = 0, outgoing = 0;
    for (const path of paths) {
      const { from, to } = path.dataset;
      const related = from === id || to === id;
      path.classList.toggle("is-related", related);
      if (related) {
        lineage.append(path); // Paint selected lines above the rest.
        neighbors.add(from === id ? to : from);
        if (from === id) outgoing++;
        else incoming++;
      }
    }
    for (const [key, button] of buttons) {
      button.setAttribute("aria-pressed", String(key === id));
      button.classList.toggle("is-neighbor", neighbors.has(key));
    }
    stage.classList.toggle("has-selection", Boolean(branch));
    clear.hidden = open.hidden = !branch;
    if (branch) open.href = branchPath(branch.id);
    else open.removeAttribute("href");
    if (!branch) status.textContent = "点击分支，查看它的谱系连线。";
    else if (!neighbors.size) status.textContent = `${branch.name} · 暂无跨分支连线`;
    else status.textContent = `${branch.name} · ${incoming + outgoing} 条连线（${incoming} 入／${outgoing} 出）`;
    const focused = Boolean(branch && mobile.matches);
    focusView.hidden = !focused;
    stage.hidden = focused;
    host.classList.toggle("is-focused", focused);
    clear.textContent = focused ? "返回完整总览" : "取消高亮";
    if (focused) {
      focusView.innerHTML = renderFamilyFocus(overview, branch, escape);
      status.textContent = `${incoming + outgoing} 条跨分支关系`;
      if (moveFocus) {
        focusView.focus({preventScroll:true});
        host.scrollIntoView({block:"start"});
      }
    } else {
      focusView.replaceChildren();
      if (moveFocus && wasFocused) {
        root.querySelector("h2").focus({preventScroll:true});
        host.scrollIntoView({block:"start"});
      }
      showRoutes();
    }
  }

  function draw() {
    if (stage.hidden) return;
    const frame = svg.getBoundingClientRect();
    const box = element => {
      const {left,right,top,bottom,width,height} = element.getBoundingClientRect();
      return { left:left-frame.left, right:right-frame.left, top:top-frame.top, bottom:bottom-frame.top,
        x:left-frame.left+width/2, y:top-frame.top+height/2 };
    };
    svg.setAttribute("viewBox", `0 0 ${frame.width} ${frame.height}`);
    const main = box(root);
    const speciesBoxes = new Map(taxa.map(element => [element.dataset.taxon, box(element)]));
    branchBoxes = new Map([...buttons].map(([id,node]) => [id, box(node)]));
    const stemY = main.bottom + 11;
    const taxPaths = [...speciesBoxes.values()].map(item => `M${main.x},${main.bottom} V${stemY} H${item.x} V${item.top}`);
    for (const [id, item] of branchBoxes) {
      const taxon = speciesBoxes.get(overview.branches.get(id).species);
      const busY = taxon.bottom + 12, spine = item.left - 10;
      taxPaths.push(`M${taxon.x},${taxon.bottom} V${busY} H${spine} V${item.y} H${item.left}`);
    }
    taxLayer.innerHTML = taxPaths.map(d => `<path d="${d}"/>`).join("");
    routeBounds = { width:frame.width, height:frame.height, top:Math.max(...[...speciesBoxes.values()].map(item => item.bottom)) + 4 };
    allRoutes = routeFamilyLinks(branchBoxes, paths.map(path => path.dataset), routeBounds).map(roundedFamilyPath);
    showRoutes();
  }

  function clearSelection() {
    const previous = buttons.get(active);
    const wasFocused = !focusView.hidden;
    select(undefined, true);
    if (!wasFocused) previous?.focus({preventScroll:true});
  }
  host.addEventListener("click", event => {
    const branch = event.target.closest("[data-branch]");
    if (branch) select(branch.dataset.branch === active ? undefined : branch.dataset.branch, true);
    if (event.target.closest("[data-clear-branch]")) clearSelection();
  });
  host.addEventListener("keydown", event => {
    if (event.key === "Escape" && active) clearSelection();
  });
  const resize = new ResizeObserver(draw);
  resize.observe(stage);
  const changeLayout = () => select(active);
  mobile.addEventListener("change", changeLayout);
  draw();
  return () => {
    resize.disconnect();
    mobile.removeEventListener("change", changeLayout);
  };
}

export function renderVarietyBranch(branch, tree, escape, evidence, forms) {
  const memberLink = id => {
    const item = tree.index.get(id);
    return `<a class="lineage-node${varietyBranchId(item) === branch.id ? " current" : ""}" href="${graphPath(id)}">${escape(item.display)}</a>`;
  };
  return `<div class="branch-grid">
    <section class="branch-pane" aria-label="分支谱系">
      <h2>分支谱系</h2>
      <p class="note">共 ${branch.relations.size} 组记录。点选材料查看它的来源与后代。</p>
      ${branch.relations.size ? `<div class="lineage-list">${[...branch.relations].map(link => `<article class="lineage-row">
        <div class="lineage-path"><div class="lineage-parents">${link.from.map(memberLink).join('<span class="branch-plus" aria-hidden="true">＋</span>')}</div>
        <div class="lineage-arrow"><span>${relationLabels[link.type]}</span><b aria-hidden="true">→</b></div>
        ${memberLink(link.to)}</div>${evidence([link.source])}
      </article>`).join("")}</div>` : '<p class="fact">此分支暂无可确认的谱系记录。</p>'}
    </section>
    <section class="branch-pane" aria-label="分支材料">
      <h2>分支材料</h2>
      <p class="note">${branch.records.length} 项 · 点击查看单项谱系</p>
      <ul class="branch-members">${[...branch.records].sort((a,b) => a.en.localeCompare(b.en)).map(record => `<li>
        <a href="${graphPath(record.id)}"><strong>${escape(record.display)}</strong>
        <small lang="en">${escape(record.en)}</small><span>${escape(forms[record.form] || "材料类型待核")}</span></a>
      </li>`).join("")}</ul>
    </section>
  </div>`;
}
