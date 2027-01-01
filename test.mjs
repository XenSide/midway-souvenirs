// node test.mjs: draws fake tooltips from made-up icons and checks the reader gets every one back
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const load = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const { readScreenshot, DATA } = new Function(load('reader.js') + load('data.js') + 'return { readScreenshot, DATA }')();

let seed = 7;
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const ids = DATA.souvenirs.map(s => s.id), names = DATA.souvenirs.map(s => s.name), T = 48, COLS = 16;
const blank = (width, height, rgb) => ({ width, height, data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => i % 4 === 3 ? 255 : rgb[i % 4]) });
const sheet = blank(COLS * T, Math.ceil(ids.length / COLS) * T, [0, 0, 0]);
ids.forEach((_, n) => {
  const blobs = Array.from({ length: 5 }, () => [rnd() * T, rnd() * T, 5 + rnd() * 12, rnd() * 255, rnd() * 255, rnd() * 255]);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) for (const [bx, by, r, ...rgb] of blobs) if (Math.hypot(x - bx, y - by) < r)
    rgb.forEach((v, c) => sheet.data[((Math.floor(n / COLS) * T + y) * sheet.width + n % COLS * T + x) * 4 + c] = v);
});

function tooltip(got, scale, cols, margin, keys = names) {
  const s = blank(Math.round((700 + margin * 2) * scale), Math.round((Math.ceil(ids.length / cols) * 52 + 16 + margin * 2) * scale), [90, 20, 60]);
  const put = (x, y, rgb) => rgb.forEach((v, c) => s.data[(y * s.width + x) * 4 + c] = v);
  const key = id => keys[ids.indexOf(id)].toUpperCase(), sorted = [...ids].sort((a, b) => key(a) < key(b) ? -1 : 1), order = [...sorted.filter(i => got.has(i)), ...sorted.filter(i => !got.has(i))];
  for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
    const u = x / scale - margin, v = y / scale - margin;
    if (u < 0 || v < 0 || u >= 700 || v >= s.height / scale - margin * 2) continue;
    put(x, y, [25, 30, 33]);
    const cx = Math.floor((u - 12) / 52), cy = Math.floor((v - 8) / 52), id = order[cy * cols + cx];
    if (cx < 0 || cx >= cols || cy < 0 || !id) continue;
    const dx = u - 12 - cx * 52 - 26, dy = v - 8 - cy * 52 - 26, r = Math.hypot(dx, dy);
    if (r > 21.5 || (r > 18 && r < 19.5)) continue; // wide gaps and a dark line in the frame, like the game: many wrong pitches nearly fit
    if (r > 16) { put(x, y, [50, 44, 40]); continue; }
    const n = ids.indexOf(id), at = ((Math.floor(n / COLS) * T + Math.floor((dy + 18) / 36 * T)) * sheet.width + n % COLS * T + Math.floor((dx + 18) / 36 * T)) * 4;
    const rgb = [...sheet.data.subarray(at, at + 3)], grey = 0.4 * (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]);
    put(x, y, got.has(id) ? rgb : [grey, grey, grey]);
  }
  return s;
}

for (const keys of [names, ids]) for (const [share, scale, cols, margin] of [[0.6, 1, 13, 0], [0.6, 1.333, 12, 40], [0, 1, 12, 10], [1, 2, 13, 10], [0.05, 0.7, 12, 0], [0.05, 1.2, 13, 0], [0.67, 1.2, 13, 15]]) {
  const got = new Set(ids.filter(() => rnd() < share)), r = readScreenshot(tooltip(got, scale, cols, margin, keys), sheet, ids, names, T, COLS);
  assert.equal(r.found, ids.length, `icons found at scale ${scale} cols ${cols}`);
  assert(r.match > 0.9, `match ${r.match} at scale ${scale} cols ${cols}`);
  assert.deepEqual(new Set(r.got), got, `share ${share} scale ${scale} cols ${cols}`);
}
const cut = tooltip(new Set(), 1, 12, 0);
cut.height = 400;
assert(!readScreenshot(cut, sheet, ids, names, T, COLS).got, 'a cut-off tooltip must be refused');
assert.equal(readScreenshot(blank(300, 300, [200, 200, 200]), sheet, ids, names, T, COLS), null);
console.log('reader ok');
assert(DATA.souvenirs.every(s => Number.isInteger(s.price) && s.price > 0), 'every souvenir needs a price');
