const svgNS = "http://www.w3.org/2000/svg";
const views = {
  "非洲": [22, 4, 79], "亚洲": [89, 32, 138],
  "北美洲": [-96, 35, 136], "南美洲": [-61, -13, 75],
  "大洋洲": [145, -19, 80], "欧洲": [17, 52, 54],
};
const countries = {
  "231": [39.7, 8.5, 16], "404": [37.5, 0.45, 13],
  "887": [47.8, 15.6, 14], "591": [-80.2, 8.6, 8],
  "170": [-73.7, 4, 18],
};
const labels = [
  [-112, 48, "NORTH AMERICA", 0], [-62, -25, "SOUTH AMERICA", 0],
  [19, -16, "AFRICA", 0], [27, 53, "EUROPE", 0], [100, 47, "ASIA", 0],
  [135, -25, "OCEANIA", 0], [-134, -14, "PACIFIC OCEAN", 1],
  [-36, 5, "ATLANTIC OCEAN", 1], [80, -27, "INDIAN OCEAN", 1],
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

export function worldMap(svg, tooltip, topology, regions, callbacks) {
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
    return { id: geometry.id, polygons: polygons.map(polygon => polygon.map(ring)) };
  });
  const markers = regions.filter(region => !region.parent);
  let selection = {}, center, width, height, zoomLevel = 1, frame = 0;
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
    for (const country of land) {
      const d = country.polygons.map(polygon => {
        const crosses = polygon[0].some(([x]) => x < -180.00001 || x > 180.00001);
        return (crosses ? [-360, 0, 360] : [0]).map(offset => polygon.map(coords => {
          if (!coords.length) return "";
          const first = coords[0][0];
          const offsetToOuter = 360 * Math.round((polygon[0][0][0] - first) / 360);
          return "M" + coords.map(([x, y]) => `${px(x + offset + offsetToOuter).toFixed(1)},${py(y).toFixed(1)}`).join("L") + "Z";
        }).join("")).join("");
      }).join("");
      const target = markers.find(region => region.iso === country.id);
      const path = tag("path", { d, class: selection.iso === country.id ? "land active" : "land", "fill-rule": "evenodd" });
      if (target) {
        path.style.cursor = "pointer";
        path.dataset.country = country.id;
      }
      fragment.append(path);
    }
    fragment.append(tag("rect", { x: 0, y: py(23.44), width, height: unit * 46.88, class: "belt", "pointer-events": "none" }));
    for (const latitude of [-23.44, 23.44]) {
      fragment.append(tag("path", { d: `M0 ${py(latitude)}H${width}`, class: "gridline tropic", "pointer-events": "none" }));
    }
    if (!selection.iso && !selection.region) {
      for (const [x, y, text, isOcean] of labels) {
        if (width < 540 && isOcean) continue;
        fragment.append(tag("text", { x: px(x), y: py(y), "text-anchor": "middle", class: isOcean ? "ocean-name" : "continent-name" }, text));
      }
    }
    const pins = selection.region
      ? regions.filter(region => region.id === selection.region.id || region.parent === selection.region.id || region.id === selection.region.parent)
      : markers.filter(region => (!selection.continent || region.continent === selection.continent) && (!selection.iso || region.iso === selection.iso));
    for (const region of pins) {
      const x = px(region.lon), y = py(region.lat);
      if (x < -80 || x > width + 80 || y < -25 || y > height + 25) continue;
      const pin = tag("g", { class: region.id === selection.region?.id ? "pin selected" : "pin",
        transform: `translate(${x} ${y})`, role: "button", tabindex: "0", "aria-label": `进入${region.name}三维地形` });
      pin.dataset.region = region.id;
      let [lx, ly] = callouts[region.id] || [16, 24];
      if (width < 540) {
        lx = Math.sign(lx) * 13;
        if (region.id === "haraz") ly = -25;
      }
      pin.append(tag("circle", { class: "pin-halo", r: "12" }));
      pin.append(tag("path", { class: "pin-stem", d: `M0 0L${lx * .68} ${ly - 4}H${lx - Math.sign(lx) * 2}` }));
      pin.append(tag("circle", { class: "pin-dot", r: "5.5" }));
      pin.append(tag("text", { x: lx, y: ly, "text-anchor": lx < 0 ? "end" : "start" }, region.name));
      pin.addEventListener("pointerenter", () => showTooltip(region, x, y));
      pin.addEventListener("pointerleave", hideTooltip);
      pin.addEventListener("focus", () => showTooltip(region, x, y));
      pin.addEventListener("blur", hideTooltip);
      fragment.append(pin);
    }
    svg.replaceChildren(fragment);
  }

  function showTooltip(region, x, y) {
    tooltip.textContent = `${region.country} · ${region.name}｜${region.tag}`;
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
    const countryPin = iso && markers.find(item => item.iso === iso);
    center = region ? [region.lon, region.lat, Math.max(1.4, region.span / 58)]
      : iso ? (countries[iso] || [countryPin.lon, countryPin.lat, 17]).slice()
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
    select(nextSelection) { selection = nextSelection; setCenter(); },
    reset: setCenter,
    zoom,
  };
}
