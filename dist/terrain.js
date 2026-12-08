const angles = { yaw: -0.61, pitch: 0.63, zoom: 1, x: 0, y: 0 };
const ramp = [[53,85,78], [104,127,103], [157,158,108], [225,190,141]];
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

export function terrainView(canvas, help) {
  const context = canvas.getContext("2d");
  const camera = { ...angles };
  const pointers = new Map();
  let mesh, title, frame, faces = [], relief = 2;
  let marker, reading, onActivate;

  function render() {
    frame = 0;
    if (!mesh || canvas.hidden) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const dpi = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpi);
    canvas.height = Math.round(height * dpi);
    context.setTransform(dpi, 0, 0, dpi, 0, 0);
    const scale = Math.min(width * 0.60, height * 0.96) * camera.zoom;
    const cx = width / 2 + camera.x;
    const cy = height * 0.47 + camera.y;
    const { size, meters, min, max, span } = mesh;
    const cosine = Math.cos(camera.yaw);
    const sine = Math.sin(camera.yaw);
    const pitchSin = Math.sin(camera.pitch);
    const pitchCos = Math.cos(camera.pitch);
    function project(col, row, elevation) {
      const x = col / (size - 1) - 0.5;
      const y = row / (size - 1) - 0.5;
      const height = (elevation - (min + max) / 2) / (span * 1000) * relief;
      const northSouth = x * sine + y * cosine;
      return [cx + scale * (x * cosine - y * sine),
        cy + scale * (northSouth * pitchSin - height * pitchCos),
        northSouth * pitchCos + height * pitchSin];
    }
    function polygon(vertices, fill, edge = fill) {
      context.beginPath();
      context.moveTo(vertices[0][0], vertices[0][1]);
      for (const point of vertices.slice(1)) context.lineTo(point[0], point[1]);
      context.closePath();
      context.fillStyle = fill;
      context.strokeStyle = edge;
      context.lineWidth = 0.62;
      context.fill();
      context.stroke();
    }
    const vertices = meters.map((meters, index) => project(index % size, Math.floor(index / size), meters));
    faces = [];
    for (let row = 0; row < size - 1; row++) {
      for (let col = 0; col < size - 1; col++) {
        const i = row * size + col;
        const indices = [i, i + 1, i + size + 1, i + size];
        const corners = indices.map(index => vertices[index]);
        const elevation = indices.reduce((sum, index) => sum + meters[index], 0) / 4;
        const slope = (meters[i + 1] + meters[i + size] - 2 * meters[i]) * (size - 1) / (span * 1000);
        const light = clamp(0.95 - slope * relief * 0.5, 0.54, 1.25);
        const band = clamp((elevation - min) / (max - min || 1), 0, 1) * (ramp.length - 1);
        const lo = Math.min(ramp.length - 2, Math.floor(band));
        const rgb = ramp[lo].map((value, channel) =>
          Math.round(clamp((value + (ramp[lo + 1][channel] - value) * (band - lo)) * light, 0, 255)));
        const color = `rgb(${rgb.join(",")})`;
        faces.push({ corners, depth: corners.reduce((sum, point) => sum + point[2], 0) / 4, color, indices });
      }
    }
    const last = size - 1;
    const base = min - span * 8;
    const segments = [
      i => [i, 0, i + 1, 0], i => [i + 1, last, i, last],
      i => [0, i + 1, 0, i], i => [last, i, last, i + 1],
    ];
    for (const edge of segments) {
      for (let i = 0; i < last; i++) {
        const [x, y, xx, yy] = edge(i);
        const a = vertices[y * size + x], b = vertices[yy * size + xx];
        if (b[0] - a[0] < 0) continue;
        const corners = [a, b, project(xx, yy, base), project(x, y, base)];
        faces.push({ corners, depth: corners.reduce((sum, point) => sum + point[2], 0) / 4, color: "#293c35" });
      }
    }
    faces.sort((a, b) => a.depth - b.depth);
    for (const face of faces) polygon(face.corners, face.color);
    if (marker) {
      const markerCol = clamp(Math.round((marker.lon - mesh.bounds[0]) / (mesh.bounds[2] - mesh.bounds[0]) * last), 0, last);
      const markerRow = clamp(Math.round((mesh.bounds[3] - marker.lat) / (mesh.bounds[3] - mesh.bounds[1]) * last), 0, last);
      const point = vertices[markerRow * size + markerCol];
      context.fillStyle = "#ffca97";
      context.beginPath();
      context.arc(point[0], point[1], 4.6, 0, Math.PI * 2);
      context.fill();
      context.font = "600 12px system-ui";
      context.strokeStyle = "#223930";
      context.lineWidth = 3.5;
      context.strokeText(title, point[0] + 8, point[1] - 8);
      context.fillText(title, point[0] + 8, point[1] - 8);
    }
    if (reading != null) {
      const [x, y] = vertices[reading];
      context.strokeStyle = "#fef2d0";
      context.lineWidth = 1.4;
      context.beginPath();
      context.arc(x, y, 5, 0, 2 * Math.PI);
      context.stroke();
    }
    const north = [width - 31, 29];
    context.save();
    context.translate(...north);
    context.rotate(camera.yaw);
    polygon([[0, -12], [4, 4], [0, 1], [-4, 4]], "#eac5a2");
    context.restore();
    context.fillStyle = "#eac5a2";
    context.font = "11px monospace";
    context.fillText("N", north[0] + 8, north[1] + 3);
  }

  function update() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  function zoom(factor) {
    camera.zoom = clamp(camera.zoom * factor, 0.56, 5);
    update();
  }

  function reset() {
    Object.assign(camera, angles);
    reading = null;
    help.textContent = "拖动旋转 · 滚轮缩放 · Shift 拖动平移 · 点击读取海拔";
    delete help.dataset.elevation;
    update();
  }

  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    for (let index = faces.length - 1; index >= 0; index--) {
      const { corners, indices } = faces[index];
      let inside = false;
      for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
        const [ax, ay] = corners[i];
        const [bx, by] = corners[j];
        if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
      }
      if (!inside) continue;
      if (!indices) return;
      const distances = corners.map(([px, py]) => (px - x) ** 2 + (py - y) ** 2);
      reading = indices[distances.indexOf(Math.min(...distances))];
      publishReading();
      return;
    }
  }

  function publishReading() {
    const [west, south, east, north] = mesh.bounds;
    const row = Math.floor(reading / mesh.size), col = reading % mesh.size;
    const latitude = north - (north - south) * row / (mesh.size - 1);
    const longitude = west + (east - west) * col / (mesh.size - 1);
    help.dataset.elevation = mesh.meters[reading];
    help.textContent = `采样海拔约 ${mesh.meters[reading].toLocaleString()} m · ${latitude.toFixed(3)}°, ${longitude.toFixed(3)}°`;
    onActivate?.(row);
    update();
  }

  canvas.addEventListener("contextmenu", e => e.preventDefault());
  canvas.addEventListener("pointerdown", e => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: pointers.size > 0, pan: e.shiftKey || e.button === 2 });
    if (pointers.size > 1) for (const pointer of pointers.values()) pointer.moved = true;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", e => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    if (!last.moved && Math.hypot(dx, dy) < 3) return;
    last.moved = true;
    if (pointers.size > 1) {
      const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)[1];
      const oldDistance = Math.hypot(last.x - other.x, last.y - other.y);
      const newDistance = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (oldDistance > 8 && newDistance > 8) zoom(newDistance / oldDistance);
      camera.x += dx / 2;
      camera.y += dy / 2;
    } else if (last.pan || e.shiftKey) {
      camera.x += dx;
      camera.y += dy;
    } else {
      camera.yaw -= dx * 0.012;
      camera.pitch = clamp(camera.pitch + dy * 0.009, 0.22, 1.53);
    }
    Object.assign(last, { x: e.clientX, y: e.clientY });
    update();
  });
  canvas.addEventListener("pointerup", e => {
    const previous = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (previous && !previous.moved && e.button === 0 && mesh) pick(e);
  });
  canvas.addEventListener("pointercancel", e => pointers.delete(e.pointerId));
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    zoom(Math.exp(clamp(-e.deltaY * 0.0018, -0.55, 0.55)));
  }, { passive: false });
  canvas.addEventListener("keydown", e => {
    const steps = { ArrowLeft: -0.18, ArrowRight: 0.18 };
    if (e.key in steps) camera.yaw += steps[e.key];
    else if (["w", "s", "ArrowUp", "ArrowDown"].includes(e.key)) camera.pitch = clamp(camera.pitch + (["s", "ArrowDown"].includes(e.key) ? -0.14 : 0.14), 0.22, 1.53);
    else if (e.key === "Enter" && mesh) {
      reading = Math.floor(mesh.meters.length / 2);
      publishReading();
    } else return;
    e.preventDefault();
    update();
  });
  new ResizeObserver(update).observe(canvas);
  return {
    load(data, region, callback) {
      mesh = data;
      title = region.name;
      marker = region;
      onActivate = callback;
      reset();
    },
    zoom,
    reset,
    relief(value) { relief = value; update(); },
    redraw: update,
  };
}
