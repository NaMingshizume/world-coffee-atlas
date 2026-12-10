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
  const { taxa, branches, crossings } = overview;
  const targets = new Map();
  for (const crossing of crossings) {
    if (!targets.has(crossing.to)) targets.set(crossing.to, []);
    targets.get(crossing.to).push(crossing);
  }
  const routeGroups = [...targets].sort((a,b) => b[1].length - a[1].length);
  return `<section class="variety-overview" aria-label="品种树总览">
    <div class="variety-root">
      <div><h2>咖啡属</h2><i lang="la">Coffea</i></div>
      <p>${taxa.length} 个物种 <span>·</span> ${tree.records.length} 项材料 <span>·</span> ${tree.links.length} 组谱系记录</p>
    </div>
    <div class="variety-overview-body">
    <div class="variety-classification">
    <div class="variety-species-grid">${taxa.map(taxon => `<section class="variety-taxon${taxon.branches.length ? " has-branches" : ""}">
      <header><h3><a href="${speciesPath(taxon.id)}">${escape(taxon.name)}</a></h3><i lang="la">${escape(taxon.latin)}</i></header>
      ${taxon.branches.length ? `<ul class="variety-branches">${taxon.branches.map(branch => `<li><a href="${branchPath(branch.id)}">
        <span><strong>${escape(branch.name)}</strong><small lang="en">${escape(branch.en)}</small></span><span class="branch-count" aria-label="${branch.records.length} 项材料">${branch.records.length}</span>
      </a></li>`).join("")}</ul>` : `<a class="variety-taxon-link" href="${speciesPath(taxon.id)}">查看物种档案</a>`}
    </section>`).join("")}</div>
    <div class="variety-species-lineage">
      <p><a href="#varieties/robusta">罗布斯塔</a> ＋ <a href="#varieties/eugenioides">尤金尼奥伊德斯咖啡</a> <span aria-label="为祖先物种">→</span> <a href="#varieties/arabica">阿拉比卡</a></p>
      ${evidence(["arabica-genome"], "物种祖源")}
    </div>
    </div>
    <section class="variety-crossings">
      <h2>跨分支谱系</h2>
      <p class="note">按目标分支汇总。数字为双方涉及的谱系记录数。</p>
      <ul class="cross-targets">${routeGroups.map(([target, sources]) => `<li>
        <a class="cross-target" href="${branchPath(target)}">${escape(branches.get(target).name)}</a>
        <div class="cross-sources">
          <span class="cross-direction">来源</span>
          ${sources.map(({from,links}) => {
            const types = [...new Set(links.map(link => relationLabels[link.type]))].join("／");
            const label = escape(branches.get(from).name);
            return `<a href="${branchPath(from)}" aria-label="${label}，${links.length} 组，${types}" title="${types}">${label}<small>${links.length}</small></a>`;
          }).join("")}
        </div>
      </li>`).join("")}</ul>
    </section>
    </div>
  </section>`;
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
