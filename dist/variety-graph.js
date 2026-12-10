import { varietyBranchId } from "./variety-overview.js";

const tileWidth = 188;
const tileHeight = 62;
const rowGap = 79;
const columnGap = 248;
const relationNames = { cross:"杂交", mutation:"自然突变", selection:"选育", ancestor:"祖代组成" };

export function varietyGraphLayout(tree, species, focus, mode, vertical = false) {
  const taxa = Object.fromEntries(species.map(item => [item.id, {
    ...item, en:item.latin, form:"species", description:item.text,
  }]));
  const groups = Object.fromEntries(Object.entries(tree.groups).map(([id, item]) => [id, {
    ...item, id, form:"group",
  }]));
  for (const record of tree.records) {
    if (groups[record.group] || !record.species) continue;
    const id = "unassigned-" + record.species;
    groups[id] = { id, name:"遗传群待考证", en:"Unassigned", species:record.species, form:"group" };
  }
  const groupOf = record => groups[record.group] ? record.group : "unassigned-" + record.species;
  const entries = new Map([
    ["coffee", { id:"coffee", name:"咖啡属", en:"Coffea", form:"genus",
      description:"从物种进入遗传群、育种类别与地方材料，可继续查看个别品种。" }],
    ...Object.entries(taxa), ...Object.entries(groups), ...tree.index,
  ]);
  let columns;
  let links;
  if (mode === "pedigree") {
    const parents = tree.links.filter(link => link.to === focus);
    const children = tree.links.filter(link => link.from.includes(focus));
    columns = [[...new Set(parents.flatMap(link => link.from))], [focus], [...new Set(children.map(link => link.to))]];
    links = [...parents, ...children].flatMap(link => link.from
      .filter(id => link.to === focus || id === focus)
      .map(from => ({ from, to:link.to, type:link.type, source:link.source })));
  } else {
    const node = entries.get(focus);
    if (focus === "coffee") {
      columns = [["coffee"], species.map(item => item.id)];
    } else if (node?.form === "species") {
      columns = [["coffee"], [focus], Object.values(groups).filter(group => group.species === focus).map(group => group.id)];
    } else {
      const group = node?.form === "group" ? node : groups[groupOf(node || {})];
      columns = [[group?.species], [group?.id], tree.records
        .filter(record => groupOf(record) === group?.id).map(record => record.id)];
    }
    links = columns.slice(1).flatMap((column, i) => column.map(to => ({ from:columns[i][0], to, type:"taxonomy" })));
  }
  columns = columns.map(column => column.filter(id => id && entries.has(id)));
  const rows = Math.max(1, ...columns.map(column => column.length));
  const cardWidth = vertical ? 138 : tileWidth;
  const horizontalStep = vertical ? 152 : columnGap;
  const verticalStep = vertical ? 91 : rowGap;
  const width = vertical ? rows * horizontalStep + 16 : (columns.length - 1) * columnGap + tileWidth + 32;
  const height = vertical ? columns.length * verticalStep + 8 : rows * rowGap + 24;
  const nodes = columns.flatMap((column, i) => column.map((id, row) => ({
    ...entries.get(id),
    x:vertical ? (width - (column.length - 1) * horizontalStep - cardWidth) / 2 + row * horizontalStep : 16 + i * columnGap,
    y:vertical ? 12 + i * verticalStep : (height - (column.length - 1) * rowGap - tileHeight) / 2 + row * rowGap,
  })));
  return { entries, nodes, links, width, height, cardWidth, vertical };
}

export function mountVarietyGraph(host, tree, species, initial, render) {
  let mode = species.some(item => item.id === initial) ? "taxonomy" : "pedigree";
  let taxonomyFocus = mode === "taxonomy" ? initial : "coffee";
  let pedigreeFocus = tree.index.has(initial) ? initial : "wcr-pacamara";
  let view = { x:0, y:0, scale:1 };
  let layout;
  let pointer;
  let suppressClick = false;
  const connected = new Set(tree.links.flatMap(link => [...link.from, link.to]));
  const esc = render.escape;
  host.innerHTML = `<div class="graph-header">
    <div class="graph-tabs" aria-label="图谱视图">
      <button type="button" data-mode="pedigree">品种关系</button><button type="button" data-mode="taxonomy">物种分类</button>
    </div>
    <div class="graph-search"><label for="graph-choice">查找品种</label><select id="graph-choice" aria-label="查找品种"><option value="">选择品种或材料…</option>
    ${[...tree.records].sort((a,b) => a.en.localeCompare(b.en)).map(record =>
      `<option value="${esc(record.id)}">${esc(record.display)}${record.display !== record.en ? " · " + esc(record.en) : ""}</option>`).join("")}</select></div>
  </div>
  <div class="graph-examples"><span>常见品种</span><button type="button" data-example="wcr-pacamara">帕卡马拉 <small>Pacamara</small></button><button type="button" data-example="bourbon">波旁 <small>Bourbon</small></button><button type="button" data-example="typica">铁皮卡 <small>Typica</small></button><button type="button" data-example="caturra">卡杜拉 <small>Caturra</small></button></div>
  <div class="graph-grid">
    <div class="graph-workspace">
      <div class="graph-orientation" aria-hidden="true"></div>
      <div class="graph-stage" tabindex="0" role="group" aria-label="可缩放品种图谱。方向键平移，加号或减号缩放，零键复位。">
        <div class="graph-plane"></div>
      </div>
      <div class="graph-footer"><div class="graph-legend"></div><div class="graph-zoom zoom" aria-label="图谱控制">
        <button type="button" data-zoom="in" aria-label="放大品种图">+</button>
        <button type="button" data-zoom="out" aria-label="缩小品种图">−</button>
        <button type="button" data-zoom="reset" aria-label="重置品种图">⌖</button>
      </div></div>
    </div>
    <aside class="graph-inspector" aria-label="当前图谱节点"></aside>
  </div>`;
  const stage = host.querySelector(".graph-stage");
  const plane = host.querySelector(".graph-plane");
  const legend = host.querySelector(".graph-legend");
  const inspector = host.querySelector(".graph-inspector");
  const select = host.querySelector("#graph-choice");
  const controls = [...host.querySelectorAll("[data-mode]")];
  const orientation = host.querySelector(".graph-orientation");
  const focusId = () => mode === "pedigree" ? pedigreeFocus : taxonomyFocus;
  const position = () => {
    plane.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  };
  const verticalView = () => mode === "pedigree" && stage.clientWidth < 470;
  function fit() {
    const { width, height, nodes, cardWidth } = layout;
    const focus = nodes.find(node => node.id === focusId());
    const availableWidth = stage.clientWidth;
    const availableHeight = stage.clientHeight;
    const scale = Math.max(.64, Math.min(1.12, (availableWidth - 14) / width, (availableHeight - 22) / height));
    const x = width * scale <= availableWidth || !focus ? width / 2 : focus.x + cardWidth / 2;
    const y = height * scale <= availableHeight || !focus ? height / 2 : focus.y + tileHeight / 2;
    view = { scale, x:availableWidth / 2 - x * scale, y:availableHeight / 2 - y * scale };
    position();
  }
  function zoom(factor, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
    const next = Math.min(2.4, Math.max(.36, view.scale * factor));
    const ratio = next / view.scale;
    view = { scale:next, x:x - (x - view.x) * ratio, y:y - (y - view.y) * ratio };
    position();
  }
  function draw() {
    const id = focusId();
    const directChildren = tree.links.filter(link => link.from.includes(id));
    const shownChildren = directChildren.slice(0, 3);
    const graphTree = mode === "pedigree" && directChildren.length > shownChildren.length
      ? { ...tree, links:tree.links.filter(link => !link.from.includes(id) || shownChildren.includes(link)) } : tree;
    layout = varietyGraphLayout(graphTree, species, id, mode, verticalView());
    const { nodes, links, entries, width, height, cardWidth, vertical } = layout;
    plane.style.setProperty("--graph-node-width", cardWidth + "px");
    const byId = new Map(nodes.map(node => [node.id, node]));
    const lines = links.map(link => {
      const from = byId.get(link.from);
      const to = byId.get(link.to);
      if (!from || !to) return "";
      const x = from.x + (vertical ? cardWidth / 2 : cardWidth);
      const y = from.y + (vertical ? tileHeight : tileHeight / 2);
      const endX = to.x + (vertical ? cardWidth / 2 : -3);
      const endY = to.y + (vertical ? -3 : tileHeight / 2);
      const middleX = (x + endX) / 2, middleY = (y + endY) / 2;
      const controls = vertical ? `${x} ${middleY} ${endX} ${middleY}` : `${middleX} ${y} ${middleX} ${endY}`;
      return `<path class="graph-line ${link.type}" d="M${x} ${y} C${controls} ${endX} ${endY}" ${link.type !== "taxonomy" ? 'marker-end="url(#graph-arrow)"' : ""}/>`;
    }).join("");
    plane.innerHTML = `<svg width="${width}" height="${height}" aria-hidden="true"><defs><marker id="graph-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#9a6040"/></marker></defs>${lines}</svg>
      ${nodes.map(node => `<button type="button" class="graph-node" data-node="${esc(node.id)}" data-form="${esc(node.form)}"
      aria-pressed="${node.id === id}" style="--x:${node.x}px;--y:${node.y}px">
       <strong>${esc(node.display || node.name)}</strong>${node.en !== (node.display || node.name) ? `<small>${esc(node.en)}</small>` : ""}
      </button>`).join("")}`;
    select.value = tree.index.has(id) ? id : "";
    controls.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.mode === mode)));
    const current = entries.get(id);
    orientation.innerHTML = mode === "pedigree"
      ? "<span>来源材料</span><span>当前品种</span><span>相关品种</span>"
      : "<span>上一级</span><span>当前分类</span><span>下一级</span>";
    host.querySelectorAll("[data-example]").forEach(button => button.setAttribute("aria-pressed", String(mode === "pedigree" && button.dataset.example === id)));
    const type = ({ genus:"咖啡属", species:"物种", group:"遗传群／育种类别" })[current.form] || render.forms[current.form];
    const allRelations = tree.links.filter(link => link.to === id || link.from.includes(id));
    const citations = allRelations.length && mode === "pedigree"
      ? render.evidence([...new Set(allRelations.map(link => link.source))]) : render.evidence(current.sources || []);
    const relations = [...new Set(links.map(link => link.type))];
    const incoming = tree.links.filter(link => link.to === id);
    const outgoing = tree.links.filter(link => link.from.includes(id));
    const relationCard = (link, direction) => {
      const relatives = direction === "来源" ? link.from : [link.to];
      const otherParents = direction === "后代" ? link.from.filter(parent => parent !== id) : [];
      const names = relatives.map(relative => {
        const item = entries.get(relative);
        return item ? `<button type="button" class="graph-related" data-jump="${esc(relative)}">${esc(item.display || item.name)}</button>` : "";
      }).join('<span class="graph-join">＋</span>');
      const partners = otherParents.map(parent => entries.get(parent)).filter(Boolean).map(item => esc(item.display || item.name)).join("、");
      return `<div class="graph-relation"><span>${link.type === "ancestor" ? "相关材料" : direction} · ${esc(relationNames[link.type])}</span><div>${names}</div>${partners ? `<small>共同来源：${partners}</small>` : ""}</div>`;
    };
    legend.innerHTML = mode === "taxonomy"
      ? '<span><i class="taxonomy"></i>分类归属</span>'
      : relations.length ? relations.map(type => `<span><i class="${type}"></i>${relationNames[type]}</span>`).join("")
        : "<span>当前材料的谱系待考证</span>";
    inspector.innerHTML = `<span class="eyeline">${esc(type)}</span>
      <h2>${esc(current.display || current.name)}</h2>
      ${current.en !== (current.display || current.name) ? `<p class="graph-en">${esc(current.en)}</p>` : ""}
      ${mode === "pedigree" ? `<div class="graph-relations"><h3>已知关系</h3>${directChildren.length > 3 ? `<p class="graph-overflow">图中展示部分关系，下方列出全部 ${directChildren.length} 条相关关系。</p>` : ""}${incoming.map(link => relationCard(link, "来源")).join("")}${outgoing.map(link => relationCard(link, "后代")).join("")}${!incoming.length && !outgoing.length ? '<p class="graph-empty">暂无可确认的关系。没有连线不代表没有亲缘关系。</p>' : ""}</div>` : ""}
      <div class="graph-actions">
        ${mode === "taxonomy" && id !== "coffee" ? '<button type="button" class="button" data-root>返回物种总览</button>' : ""}
        ${tree.index.has(id) ? `<a class="button" href="#varieties/${esc(id)}">品种档案 ↗</a><a class="button" href="#varieties/branch/${encodeURIComponent(varietyBranchId(current))}">所属分支</a>` : ""}
        ${mode === "taxonomy" && connected.has(id) ? '<button type="button" class="button" data-show-pedigree>查看育种关系</button>' : ""}
      </div>
      ${current.description || current.origin ? (mode === "pedigree"
        ? `<details class="graph-origin"><summary>来源与选育说明</summary><p>${esc(current.description || current.origin)}</p></details>`
        : `<p>${esc(current.description || current.origin)}</p>`) : ""}
      ${citations}`;
    fit();
  }

  host.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.example || button.dataset.jump) {
      mode = "pedigree";
      pedigreeFocus = button.dataset.example || button.dataset.jump;
    } else if (button.dataset.mode) {
      mode = button.dataset.mode;
    } else if (button.dataset.node && !suppressClick) {
      if (mode === "pedigree") pedigreeFocus = button.dataset.node;
      else taxonomyFocus = button.dataset.node;
    } else if (button.hasAttribute("data-root")) {
      taxonomyFocus = "coffee";
    } else if (button.hasAttribute("data-show-pedigree")) {
      mode = "pedigree";
      pedigreeFocus = taxonomyFocus;
    } else {
      if (button.dataset.zoom === "reset") fit();
      if (button.dataset.zoom === "in") zoom(1.3);
      if (button.dataset.zoom === "out") zoom(1 / 1.3);
      return;
    }
    draw();
    if (button.dataset.node && event.detail === 0) {
      plane.querySelector('[aria-pressed="true"]')?.focus({ preventScroll:true });
    }
  });
  select.addEventListener("change", () => {
    if (!select.value) return;
    if (mode === "pedigree") pedigreeFocus = select.value;
    else taxonomyFocus = select.value;
    draw();
  });
  stage.addEventListener("wheel", event => {
    if (!event.ctrlKey && !event.metaKey && !stage.contains(document.activeElement)) return;
    event.preventDefault();
    const rect = stage.getBoundingClientRect();
    zoom(Math.exp(-event.deltaY * .002), event.clientX - rect.left, event.clientY - rect.top);
  }, { passive:false });
  stage.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    pointer = { id:event.pointerId, x:event.clientX, y:event.clientY, dragging:false };
  });
  stage.addEventListener("pointermove", event => {
    if (pointer?.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (!pointer.dragging && Math.hypot(dx, dy) < 6) return;
    if (!pointer.dragging) stage.setPointerCapture(event.pointerId);
    pointer = { id:event.pointerId, x:event.clientX, y:event.clientY, dragging:true };
    suppressClick = true;
    view.x += dx;
    view.y += dy;
    position();
  });
  function release(event) {
    if (pointer?.id !== event.pointerId) return;
    const wasDrag = pointer.dragging;
    pointer = undefined;
    if (wasDrag) setTimeout(() => { suppressClick = false; }, 0);
  }
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);
  stage.addEventListener("lostpointercapture", release);
  stage.addEventListener("keydown", event => {
    const direction = { ArrowLeft:[48,0], ArrowRight:[-48,0], ArrowUp:[0,48], ArrowDown:[0,-48] }[event.key];
    if (direction) {
      view.x += direction[0];
      view.y += direction[1];
      position();
    } else if (event.key === "+" || event.key === "=") zoom(1.3);
    else if (event.key === "-") zoom(1 / 1.3);
    else if (event.key === "0") fit();
    else return;
    event.preventDefault();
  });
  stage.addEventListener("focusin", event => {
    const node = layout.nodes.find(entry => entry.id === event.target.dataset.node);
    if (!node) return;
    const { x, y, scale } = view;
    const left = x + node.x * scale, right = left + layout.cardWidth * scale;
    const top = y + node.y * scale, bottom = top + tileHeight * scale;
    const margin = 12;
    if (left < margin) view.x += margin - left;
    if (right > stage.clientWidth - margin) view.x -= right - stage.clientWidth + margin;
    if (top < margin) view.y += margin - top;
    if (bottom > stage.clientHeight - margin) view.y -= bottom - stage.clientHeight + margin;
    position();
  });
  const resize = new ResizeObserver(() => {
    if (layout.vertical !== verticalView()) draw();
    else fit();
  });
  resize.observe(stage);
  draw();
  return () => resize.disconnect();
}
