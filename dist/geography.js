import { matchesKind } from "./catalog.js";

const svgNS = "http://www.w3.org/2000/svg";
const views = {
  "非洲": [22, 4, 79], "亚洲": [89, 32, 138],
  "北美洲": [-96, 35, 136], "南美洲": [-61, -13, 75],
  "大洋洲": [145, -19, 80], "欧洲": [17, 52, 54],
};
const labels = [
  [-112, 48, "北美洲", "NORTH AMERICA"], [-62, -25, "南美洲", "SOUTH AMERICA"],
  [19, -16, "非洲", "AFRICA"], [27, 53, "欧洲", "EUROPE"], [100, 47, "亚洲", "ASIA"],
  [135, -25, "大洋洲", "OCEANIA"], [-134, -14, "太平洋", "PACIFIC OCEAN", 1],
  [-36, 5, "大西洋", "ATLANTIC OCEAN", 1], [80, -27, "印度洋", "INDIAN OCEAN", 1],
];
const callouts = {
  yirgacheffe: [-21, -16], nyeri: [25, 26], haraz: [26, -15],
  boquete: [-16, -14], huila: [20, 26],
};

function tag(name, attributes = {}, label) {
  const node = document.createElementNS(svgNS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (label) node.textContent = label;
  return node;
}

export function worldMap(svg, tooltip, topology, regions, countries, callbacks) {
  const { scale, translate } = topology.transform;
  const arcs = topology.arcs.map(arc => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]);
  });
  function ring(indices) {
    const coords = [];
    for (const index of indices) {
      const part = index < 0 ? [...arcs[~index]].reverse() : arcs[index];
      coords.push(...(coords.length ? part.slice(1) : part));
    }
    const unwrapped = [];
    for (const [lon, lat] of coords) {
      const previous = unwrapped.at(-1)?.[0] ?? lon;
      unwrapped.push([lon + 360 * Math.round((previous - lon) / 360), lat]);
    }
    return unwrapped;
  }
  const land = topology.objects.countries.geometries.filter(geometry => geometry.id !== "010").map(geometry => {
    const polygons = geometry.type === "Polygon" ? [geometry.arcs] : geometry.arcs;
    const shape = polygons.map(polygon => polygon.map(ring)).map(polygon => {
      const crosses = polygon[0].some(([x]) => x < -180.00001 || x > 180.00001);
      return (crosses ? [-360, 0, 360] : [0]).map(offset => polygon.map(coords => {
        if (!coords.length) return "";
        const first = coords[0][0];
        const offsetToOuter = 360 * Math.round((polygon[0][0][0] - first) / 360);
        return "M" + coords.map(([x, y]) => `${(x + offset + offsetToOuter).toFixed(3)},${y.toFixed(3)}`).join("L") + "Z";
      }).join("")).join("");
    }).join("");
    return { id: geometry.id, shape };
  });
  const markers = regions.filter(region => !region.parent);
  const countryPoints = [...countries.values()];
  const landLayer = tag("g");
  const gridLayer = tag("g", { "pointer-events": "none" });
  const outlines = tag("g");
  const guides = tag("g", { "pointer-events": "none" });
  const overlays = tag("g");
  const pinsLayer = tag("g");
  svg.append(guides, landLayer, gridLayer, outlines, overlays, pinsLayer);
  for (const country of land) {
    const path = tag("path", { d: country.shape, class: "land", "fill-rule": "evenodd" });
    if (countries.has(country.id)) {
      path.style.cursor = "pointer";
      path.dataset.country = country.id;
    }
    landLayer.append(path);
  }
  let selection = {}, center, width, height, zoomLevel = 1, frame = 0;
  let gridVisible = true;
  const contacts = new Map();

  function draw() {
    frame = 0;
    if (svg.hasAttribute("hidden")) return;
    ({ width, height } = svg.getBoundingClientRect());
    if (!width || !height) return;
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const [lon, lat, span] = center;
    const unit = Math.min((width - 14) / span, height / (span * 0.54)) * zoomLevel;
    const px = x => width / 2 + (x - lon) * unit;
    const py = y => height / 2 - (y - lat) * unit;
    const fragment = document.createDocumentFragment();
    for (let i = -180; i <= 180; i += 20) fragment.append(tag("path", { d: `M${px(i)} 0V${height}`, class: "gridline" }));
    for (let i = -80; i <= 80; i += 20) fragment.append(tag("path", { d: `M0 ${py(i)}H${width}`, class: "gridline" }));
    guides.replaceChildren(fragment);
    const transform = `translate(${px(0)} ${py(0)}) scale(${unit} ${-unit})`;
    landLayer.setAttribute("transform", transform);
    gridLayer.setAttribute("transform", transform);
    outlines.setAttribute("transform", transform);
    gridLayer.toggleAttribute("hidden", !gridVisible);
    fragment.append(tag("rect", { x: 0, y: py(23.44), width, height: unit * 46.88, class: "belt", "pointer-events": "none" }));
    for (const latitude of [-23.44, 23.44]) {
      fragment.append(tag("path", { d: `M0 ${py(latitude)}H${width}`, class: "gridline tropic", "pointer-events": "none" }));
    }
    if (!selection.iso && !selection.region) {
      for (const [x, y, text, english, isOcean] of labels) {
        if (width < 540 && isOcean) continue;
        const xPos = px(x);
        const label = tag("text", { x:xPos, y:py(y), "text-anchor":"middle", class:isOcean ? "ocean-name" : "continent-name" }, text);
        label.append(tag("tspan", { x:xPos, dy:12, lang:"en" }, english));
        fragment.append(label);
      }
    }
    overlays.replaceChildren(fragment);
    const pins = selection.region
      ? regions.filter(region => region.id === selection.region.id || region.parent === selection.region.id || region.id === selection.region.parent)
      : selection.iso
        ? markers.filter(region => region.iso === selection.iso && matchesKind(region, selection.kind))
        : countryPoints.filter(item => (!selection.continent || item.continent === selection.continent)).map(item => ({ ...item, lon:item.position[0], lat:item.position[1], kind:"country" }));
    pins.sort((a, b) => Number(a.kind === "model") - Number(b.kind === "model"));
    const labelled = [];
    for (const region of pins) {
      const x = px(region.lon), y = py(region.lat);
      if (x < -80 || x > width + 80 || y < -25 || y > height + 25) continue;
      const country = region.kind === "country";
      const compact = country || region.kind === "model";
      const pin = tag("g", { class: `pin ${region.kind}${region.id && region.id === selection.region?.id ? " selected" : ""}`,
        transform: `translate(${x} ${y})`, role: "button", tabindex: "0", "aria-label": country ? `查看${region.name}产区` : `进入${region.name}三维地形` });
      if (country) pin.dataset.country = region.iso;
      else pin.dataset.region = region.id;
      let [lx, ly] = callouts[region.id] || [16, 24];
      if (width < 540) {
        lx = Math.sign(lx) * 13;
        if (region.id === "haraz") ly = -25;
      }
      pin.append(tag("circle", { class: "pin-target", r: compact ? "9" : "13" }));
      if (!compact || (!country && zoomLevel >= 2)) pin.append(tag("circle", { class: "pin-halo", r: compact ? "7" : "10" }));
      pin.append(tag("circle", { class: "pin-dot", r: country ? (region.production > 200000 ? "4.6" : "3") : compact ? "3.2" : "5" }));
      const label = (!compact || (selection.continent && country && region.production > 50000) || (!country && zoomLevel >= 2.2));
      if (label && labelled.every(([left, top]) => Math.abs(left - x) > 61 || Math.abs(top - y) > 20)) {
        labelled.push([x, y]);
        pin.append(tag("text", { x: lx, y: ly, "text-anchor": lx < 0 ? "end" : "start" }, region.name));
      }
      pin.addEventListener("pointerenter", () => showTooltip(region, x, y));
      pin.addEventListener("pointerleave", hideTooltip);
      pin.addEventListener("focus", () => showTooltip(region, x, y));
      pin.addEventListener("blur", hideTooltip);
      fragment.append(pin);
    }
    pinsLayer.replaceChildren(fragment);
  }

  function showTooltip(region, x, y) {
    tooltip.textContent = region.kind === "country" ? `${region.name} · ${region.regions?.filter(place => !place.parent).length || 0} 个位置`
      : `${region.country} · ${region.name}｜${region.tag}`;
    tooltip.style.left = `${Math.max(8, Math.min(x + 18, width - 214))}px`;
    tooltip.style.top = `${Math.max(10, y - 50)}px`;
    tooltip.hidden = false;
  }

  function hideTooltip() { tooltip.hidden = true; }

  function schedule() {
    hideTooltip();
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function setCenter() {
    const { region, iso, continent } = selection;
    const mobile = svg.getBoundingClientRect().width < 540;
    const country = countries.get(iso);
    const relevant = iso && markers.filter(item => item.iso === iso);
    const box = country?.cropBounds || country?.bounds;
    const focus = relevant?.length ? relevant.map(place => [place.lon, place.lat]) : (box ? [[box[0], box[1]], [box[2], box[3]]] : [country?.position || [0, 0]]);
    const west = Math.min(...focus.map(point => point[0])), east = Math.max(...focus.map(point => point[0]));
    const south = Math.min(...focus.map(point => point[1])), north = Math.max(...focus.map(point => point[1]));
    const extent = Math.min(115, Math.max((east - west) * 1.24, (north - south) * (mobile ? 1.35 : 2.35), 2.1));
    center = region ? [region.lon, region.lat, Math.max(1.4, region.span / 58)]
      : iso ? [(west + east) / 2, (south + north) / 2, extent]
      : continent ? views[continent].slice()
      : mobile ? [7, 8, 318] : [3, 14, 373];
    zoomLevel = 1;
    schedule();
  }

  function zoom(ratio, x = width / 2, y = height / 2) {
    if (!width || !height) return;
    const next = Math.max(0.68, Math.min(zoomLevel * ratio, Math.max(12, center[2] / 0.45)));
    const unit = Math.min((width - 14) / center[2], height / (center[2] * 0.54));
    center[0] += (x - width / 2) * (1 / zoomLevel - 1 / next) / unit;
    center[1] -= (y - height / 2) * (1 / zoomLevel - 1 / next) / unit;
    zoomLevel = next;
    if (ratio > 1 && !selection.region && contacts.size < 2 && enterAtCenter()) return;
    schedule();
  }

  function enterAtCenter() {
    const span = center[2] / zoomLevel;
    if (!selection.iso) {
      const nearest = countryPoints.find(country => (!selection.continent || country.continent === selection.continent) &&
        span < 11 && Math.hypot(center[0] - country.position[0], center[1] - country.position[1]) < span / 4);
      if (!nearest) return false;
      callbacks.country(nearest.iso);
      return true;
    }
    const candidate = markers.find(region =>
      (!selection.continent || region.continent === selection.continent) &&
      (!selection.iso || region.iso === selection.iso) &&
      span < Math.max(1.2, region.span / 42) &&
      Math.hypot(center[0] - region.lon, center[1] - region.lat) < span / 3);
    if (!candidate) return false;
    callbacks.region(candidate.id);
    return true;
  }

  function activate(target) {
    const region = target.closest("[data-region]")?.dataset.region;
    const iso = target.closest("[data-country]")?.dataset.country;
    if (region) callbacks.region(region);
    else if (iso) callbacks.country(iso);
  }

  svg.addEventListener("pointerdown", e => {
    contacts.set(e.pointerId, { x: e.clientX, y: e.clientY, node: e.target, moved: contacts.size > 0 });
    if (contacts.size > 1) for (const contact of contacts.values()) contact.moved = true;
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener("pointermove", e => {
    const contact = contacts.get(e.pointerId);
    if (!contact) return;
    const dx = e.clientX - contact.x, dy = e.clientY - contact.y;
    if (!contact.moved && Math.hypot(dx, dy) < 3) return;
    const unit = Math.min((width - 14) / center[2], height / (center[2] * 0.54)) * zoomLevel;
    if (contacts.size > 1) {
      const other = [...contacts.entries()].find(([id]) => id !== e.pointerId)[1];
      const oldDistance = Math.hypot(contact.x - other.x, contact.y - other.y);
      const newDistance = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (oldDistance > 8 && newDistance > 8) zoom(newDistance / oldDistance);
    }
    center[0] -= dx / unit / contacts.size;
    center[1] += dy / unit / contacts.size;
    Object.assign(contact, { x: e.clientX, y: e.clientY, moved: true });
    schedule();
  });
  svg.addEventListener("pointerup", e => {
    const contact = contacts.get(e.pointerId);
    contacts.delete(e.pointerId);
    if (contact && !contact.moved) activate(contact.node);
    else if (!contacts.size && !selection.region) enterAtCenter();
  });
  svg.addEventListener("pointercancel", e => contacts.delete(e.pointerId));
  svg.addEventListener("wheel", e => {
    e.preventDefault();
    const rect = svg.getBoundingClientRect();
    zoom(Math.exp(Math.max(-0.55, Math.min(0.55, -e.deltaY * 0.0018))), e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });
  svg.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") activate(e.target);
    else if (e.key === "+" || e.key === "=") zoom(1.4);
    else if (e.key === "-") zoom(1 / 1.4);
    else if (e.key === "ArrowLeft") { center[0] -= center[2] / (14 * zoomLevel); schedule(); }
    else if (e.key === "ArrowRight") { center[0] += center[2] / (14 * zoomLevel); schedule(); }
    else if (e.key === "ArrowUp") { center[1] += center[2] / (14 * zoomLevel); schedule(); }
    else if (e.key === "ArrowDown") { center[1] -= center[2] / (14 * zoomLevel); schedule(); }
    else return;
    e.preventDefault();
  });
  new ResizeObserver(schedule).observe(svg);
  return {
    select(nextSelection) {
      if (nextSelection.iso !== selection.iso) {
        gridLayer.replaceChildren();
        outlines.replaceChildren();
      }
      landLayer.querySelector(".active")?.classList.remove("active");
      if (nextSelection.iso) landLayer.querySelector(`[data-country="${nextSelection.iso}"]`)?.classList.add("active");
      selection = nextSelection;
      setCenter();
    },
    grid(cells) {
      const parts = [[], [], []];
      for (const [row, col, arabica, robusta] of cells) {
        const longitude = (col / 12 - 180).toFixed(4);
        const latitude = (90 - (row + 1) / 12).toFixed(4);
        const group = robusta === 0 || arabica > robusta * 4 ? 0 : (arabica === 0 || robusta > arabica * 4 ? 1 : 2);
        parts[group].push(`M${longitude},${latitude}h.082v.082h-.082z`);
      }
      gridLayer.replaceChildren(...parts.map((part, i) => tag("path", { d: part.join(""), class: `crop-grid crop-${i}` })));
    },
    outlines(shapes) {
      outlines.replaceChildren(...shapes.map(shape => {
        const d = shape.polygons.map(polygon => polygon.map(ring =>
          "M" + ring.map(([x, y]) => `${x},${y}`).join("L") + "Z").join("")).join("");
        const path = tag("path", { d, class: `origin-outline ${shape.precision}`, "fill-rule": "evenodd" });
        path.dataset.region = shape.id;
        return path;
      }));
    },
    showGrid(visible) { gridVisible = visible; schedule(); },
    filter(kind) { selection = { ...selection, kind }; schedule(); },
    reset: setCenter,
    zoom,
  };
}
