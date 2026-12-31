// Reads the game's "Collect every souvenir" tooltip out of a screenshot.
// The tooltip is a grid with a 52/700 pitch on a flat background; collected icons are in colour, missing ones are
// grey at 40% brightness. Any size works: the pitch is measured, and each cell is matched against the real icons.
const PITCH = 52 / 700, PANEL = [25, 30, 33], SIDE = 18;

// Largest connected area of the tooltip's background colour, as [x0, y0, x1, y1]
function findPanel({ data, width, height }) {
  const step = Math.max(1, Math.round(width / 900)), w = Math.floor(width / step), h = Math.floor(height / step);
  const open = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) open[y * w + x] = isPanel(data, (y * step * width + x * step) * 4);
  let best = null;
  const stack = new Int32Array(w * h);
  for (let start = 0; start < open.length; start++) {
    if (!open[start]) continue;
    let top = 0, size = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = start; open[start] = 0;
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w;
      size++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x && open[i - 1]) open[stack[top++] = i - 1] = 0;
      if (x < w - 1 && open[i + 1]) open[stack[top++] = i + 1] = 0;
      if (y && open[i - w]) open[stack[top++] = i - w] = 0;
      if (y < h - 1 && open[i + w]) open[stack[top++] = i + w] = 0;
    }
    if (!best || size > best.size) best = { size, box: [x0 * step, y0 * step, (x1 + 1) * step, (y1 + 1) * step] };
  }
  return best?.box;
}

const isPanel = (d, i) => +(Math.abs(d[i] - PANEL[0]) < 10 && Math.abs(d[i + 1] - PANEL[1]) < 10 && Math.abs(d[i + 2] - PANEL[2]) < 10);

// Best pitch and start for one axis: gaps between icons are background, middles are not
function fitAxis(share, lo, hi) {
  const at = v => share[Math.round(v)] ?? 1;
  let best = { score: -1 };
  for (let p = lo; p <= hi; p += 0.1) for (let o = 0; o < p; o += 0.5) {
    let sum = 0, n = 0;
    for (let g = o; g + p <= share.length; g += p, n++) sum += at(g) + at(g + p) - at(g + p * 0.35) - at(g + p * 0.65);
    if (n && sum / n > best.score) best = { score: sum / n, pitch: p, start: o };
  }
  return best;
}

// Average colour of SIDE x SIDE patches across a square, keeping those inside the round icon
const spots = [];
for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
  const u = (x + 0.5) / SIDE - 0.5, v = (y + 0.5) / SIDE - 0.5;
  if (Math.hypot(u, v) < 0.42) spots.push([u, v]);
}
function sample({ data, width, height }, cx, cy, size) {
  const rgb = new Float32Array(spots.length * 3), n = Math.max(1, Math.round(size / SIDE));
  spots.forEach(([u, v], k) => {
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const x = Math.min(width - 1, Math.max(0, Math.floor(cx + (u + ((a + 0.5) / n - 0.5) / SIDE) * size)));
      const y = Math.min(height - 1, Math.max(0, Math.floor(cy + (v + ((b + 0.5) / n - 0.5) / SIDE) * size)));
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) rgb[k * 3 + c] += data[i + c] / (n * n);
    }
  });
  const grey = new Float32Array(spots.length);
  let mean = 0, norm = 0, chroma = 0;
  for (let k = 0; k < grey.length; k++) {
    const [r, g, b] = rgb.subarray(k * 3, k * 3 + 3);
    mean += grey[k] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    chroma += Math.max(r, g, b) - Math.min(r, g, b);
  }
  mean /= grey.length;
  for (let k = 0; k < grey.length; k++) norm += (grey[k] -= mean) ** 2;
  norm = Math.sqrt(norm) || 1;
  for (let k = 0; k < grey.length; k++) grey[k] /= norm;
  return { grey, mean, chroma: chroma / spots.length };
}

/** `ids` and `names` are in sheet order. Returns null without a tooltip, {found} when icons are cut off, else {found, got: ids, match: 0..1} */
function readScreenshot(shot, sheet, ids, names, tile, cols) {
  const count = ids.length;
  const box = findPanel(shot);
  if (!box) return null;
  const [x0, y0, x1, y1] = box, w = x1 - x0, h = y1 - y0, down = new Float32Array(w), across = new Float32Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = isPanel(shot.data, ((y0 + y) * shot.width + x0 + x) * 4);
    down[x] += p / h; across[y] += p / w;
  }
  if (w < 150) return null;
  // Cells are square, so the rows take the columns' pitch: fitted alone they came out 0.5% off, 5 px by the last row
  const col = fitAxis(down, w * PITCH * 0.95, w / 11.5), row = fitAxis(across, col.pitch, col.pitch);

  const icons = Array.from({ length: count }, (_, i) => sample(sheet, (i % cols + 0.5) * tile, (Math.floor(i / cols) + 0.5) * tile, tile));
  // Cell centres, counted from the middle of the grid, where an error in the pitch moves them least
  const midX = x0 + col.start + (Math.floor(w / col.pitch / 2) + 0.5) * col.pitch, midY = y0 + row.start + (Math.floor(h / col.pitch / 2) + 0.5) * col.pitch;
  const grid = pitch => {
    const spots = [];
    for (let y = midY - Math.ceil((midY - y0) / pitch - 1) * pitch; y < y1; y += pitch) for (let x = midX - Math.ceil((midX - x0) / pitch - 1) * pitch; x < x1; x += pitch) spots.push([x, y]);
    return spots;
  };
  const scoresOf = s => icons.map(({ grey }) => { let dot = 0; for (let k = 0; k < grey.length; k++) dot += s.grey[k] * grey[k]; return dot; });

  // The gaps give the pitch and centre only roughly, so tune offset and icon size on the middle cells, then the pitch on
  // cells from the whole grid
  const filled = pitch => grid(pitch).filter(([x, y]) => !isPanel(shot.data, (Math.round(y) * shot.width + Math.round(x)) * 4));
  const rate = (spots, dx, dy, size, unit) => spots.reduce((sum, [x, y]) => sum + Math.max(...scoresOf(sample(shot, x + dx * unit, y + dy * unit, size * unit))), 0);
  const far = ([x, y]) => Math.hypot(x - midX, y - midY), probe = filled(col.pitch).sort((a, b) => far(a) - far(b)).slice(0, 10);
  let fit = { score: -1, dx: 0, dy: 0, size: 35 }, pitch = col.pitch;
  const tryFit = (dx, dy, size) => { const score = rate(probe, dx, dy, size, col.pitch / 52); if (score > fit.score) fit = { score, dx, dy, size }; };
  for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) tryFit(dx, dy, 35);
  for (let size = 31; size <= 39; size++) tryFit(fit.dx, fit.dy, size);
  const { dx: fx, dy: fy, size: fs } = fit;
  for (const dx of [-0.5, 0, 0.5]) for (const dy of [-0.5, 0, 0.5]) tryFit(fx + dx, fy + dy, fs);
  for (let k = -6, top = -1; k <= 6; k++) {
    const p = col.pitch * (1 + k / 400), spots = filled(p).filter((_, i) => i % 9 === 0), score = rate(spots, fit.dx, fit.dy, fit.size, p / 52) / spots.length;
    if (score > top) { top = score; pitch = p; }
  }
  const unit = pitch / 52;

  const cells = [];
  for (const [cx, cy] of grid(pitch)) {
    const x = cx + fit.dx * unit, y = cy + fit.dy * unit, size = fit.size * unit;
    // look at the ring, not the icon: a dim icon can be the same dark grey as the background
    let ring = 0;
    for (let t = 0; t < 32; t++) for (const r of [17, 20]) {
      ring += 1 - isPanel(shot.data, (Math.round(y + Math.sin(t * Math.PI / 16) * r * unit) * shot.width + Math.round(x + Math.cos(t * Math.PI / 16) * r * unit)) * 4);
    }
    if (ring < 32) continue; // empty cell
    let best = { top: -1 };
    for (const dx of [-0.7, 0, 0.7]) for (const dy of [-0.7, 0, 0.7]) {
      const s = sample(shot, x + dx * unit, y + dy * unit, size), scores = scoresOf(s), top = Math.max(...scores);
      if (top > best.top) best = { top, s, scores };
    }
    // missing = no colour and 40% as bright; compare with both looks of the icon it resembles most
    const { s, scores, top } = best, t = icons[scores.indexOf(top)];
    const got = Math.abs(s.mean - t.mean) + Math.abs(s.chroma - t.chroma) < Math.abs(s.mean - t.mean * 0.4) + s.chroma;
    cells.push({ scores, got });
  }
  if (cells.length !== count) return { found: cells.length };

  // The game lists collected icons first, then missing ones, each run sorted by name (by id
  // until the end of December 2026, so try both and keep the better). So take the split that agrees with
  // most cells, then walk the icons in that order, sending each to the next free cell of either run for the best total.
  // That is what tells look-alike icons apart.
  let split = 0;
  for (let n = 0, agree = cells.filter(c => !c.got).length, best = agree; n < count; n++) {
    agree += cells[n].got ? 1 : -1;
    if (agree > best) { best = agree; split = n + 1; }
  }
  const inOrderOf = keys => {
    const order = keys.map((key, i) => [key.toUpperCase(), i]).sort((a, b) => a[0] < b[0] ? -1 : 1).map(x => x[1]), took = [];
    let totals = new Float64Array(split + 1).fill(-Infinity);
    totals[0] = 0;
    order.forEach((icon, j) => {
      const next = new Float64Array(split + 1).fill(-Infinity), pick = new Uint8Array(split + 1);
      for (let a = Math.max(0, j + 1 - (count - split)); a <= Math.min(split, j + 1); a++) {
        const asGot = a ? totals[a - 1] + cells[a - 1].scores[icon] : -Infinity;
        const asMissing = j - a >= 0 ? totals[a] + cells[split + j - a].scores[icon] : -Infinity;
        pick[a] = asGot > asMissing; next[a] = Math.max(asGot, asMissing);
      }
      took.push(pick); totals = next;
    });
    const got = [];
    for (let j = count - 1, a = split; j >= 0; j--) if (took[j][a]) { got.push(ids[order[j]]); a--; }
    return { found: count, got: got.reverse(), match: totals[split] / count };
  };
  const byName = inOrderOf(names), byId = inOrderOf(ids);
  return byName.match > byId.match ? byName : byId;
}
