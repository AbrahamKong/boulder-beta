// 顏色偵測：取樣色 → Lab 色差遮罩 → 形態學去雜訊 → 連通區域 → 候選岩點。
// 純函式，不碰 DOM，之後可搬進 Web Worker。

export function buildLab({ data, width, height }) {
  const n = width * height;
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    lut[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  for (let p = 0; p < n; p++) {
    const r = lut[data[4 * p]], g = lut[data[4 * p + 1]], b = lut[data[4 * p + 2]];
    const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
    const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    L[p] = 116 * fy - 16;
    A[p] = 500 * (fx - fy);
    B[p] = 200 * (fy - fz);
  }
  return { L, A, B, width, height };
}

const median = (arr) => { arr.sort((a, b) => a - b); return arr[arr.length >> 1]; };

const dE = (p, q, wL = 1) => Math.hypot((p.L - q.L) * wL, p.a - q.a, p.b - q.b);

function collect(lab, cx, cy, r0, r1) {
  const { L, A, B, width, height } = lab;
  const out = [];
  const R = Math.ceil(r1);
  for (let yy = cy - R; yy <= cy + R; yy++) {
    for (let xx = cx - R; xx <= cx + R; xx++) {
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
      const d = Math.hypot(xx - cx, yy - cy);
      if (d < r0 || d > r1) continue;
      const i = yy * width + xx;
      out.push({ L: L[i], a: A[i], b: B[i] });
    }
  }
  return out;
}

const medianColor = (px) => ({
  L: median(px.map((p) => p.L)), a: median(px.map((p) => p.a)), b: median(px.map((p) => p.b)),
});

/**
 * 取樣色（分析座標）。小岩點常比取樣範圍還小，直接取中位數會混進牆面顏色，
 * 所以比較「中心」與「外圈」：
 * - 兩者相近：點在大岩點／volume 內部，直接用中心的中位數。
 * - 兩者不同：只取中心裡跟外圈（牆面）差最多的一半像素，那才是岩點本身。
 * @param pxPerDisplay 分析像素 / 顯示像素，用來把半徑換算成固定的螢幕尺寸
 */
export function sampleSeed(lab, x, y, pxPerDisplay = 1) {
  const cx = Math.round(x), cy = Math.round(y);
  const rIn = Math.max(1.5, 6 * pxPerDisplay);
  const inner = collect(lab, cx, cy, 0, rIn);
  if (!inner.length) return null;
  const ring = collect(lab, cx, cy, Math.max(rIn + 2, 14 * pxPerDisplay), Math.max(rIn + 4, 22 * pxPerDisplay));
  const mi = medianColor(inner);
  if (!ring.length) return mi;
  const bg = medianColor(ring);
  if (dE(mi, bg, 0.5) < 10) {
    // 點在大岩點／volume 內部：擴大範圍，取彩度最高的 30%（排除鎂粉、反光造成的泛白）
    const all = collect(lab, cx, cy, 0, Math.max(rIn + 4, 22 * pxPerDisplay));
    return vivid(all, 0.3);
  }
  // 點在小岩點上：在稍大的範圍內排除「像牆面」的像素，剩下的就是岩點本身，
  // 再取彩度最高的 30%（岩點中央常有鎂粉泛白，真正的顏色在邊緣）
  const thr = 0.5 * dE(mi, bg, 0.5);
  const disk = collect(lab, cx, cy, 0, Math.max(rIn + 4, 22 * pxPerDisplay));
  const blob = disk.filter((p) => dE(p, bg, 0.5) > thr);
  return vivid(blob.length ? blob : inner, 0.3);
}

const chroma = (p) => Math.hypot(p.a, p.b);
// 取彩度最高的一部分像素的中位數；整體偏黑白灰（彩度 < 12）時直接取中位數
function vivid(px, frac) {
  const m = medianColor(px);
  if (chroma(m) < 12) return m;
  const top = [...px].sort((u, v) => chroma(v) - chroma(u)).slice(0, Math.max(1, Math.ceil(px.length * frac)));
  return medianColor(top);
}

/** Lab → sRGB（給介面顯示取樣色色塊用） */
export function labToRgb({ L, a, b }) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = inv(fx) * 0.95047, Y = inv(fy), Z = inv(fz) * 1.08883;
  const lin = [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z];
  return lin.map((c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))));
}

function erode(m, w, h) {
  const o = new Uint8Array(m.length);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      o[i] = m[i] & m[i - 1] & m[i + 1] & m[i - w] & m[i + w];
    }
  }
  return o;
}

function dilate(m, w, h) {
  const o = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      o[i] = m[i] | (x > 0 ? m[i - 1] : 0) | (x < w - 1 ? m[i + 1] : 0) | (y > 0 ? m[i - w] : 0) | (y < h - 1 ? m[i + w] : 0);
    }
  }
  return o;
}

const MAX_HOLDS = 250;

/**
 * @param an    image.analysis
 * @param seeds [{L,a,b}]（可以多個顏色，結果取聯集）
 * @param tol   ΔE 容差
 * @returns { holds, info: { count, large, tooMany } }（holds 為顯示座標）
 */
export function detectHolds(an, seeds, tol) {
  if (!Array.isArray(seeds)) seeds = [seeds];
  const { width: w, height: h, lab } = an;
  const { L, A, B } = lab;
  const n = w * h;
  const t2 = tol * tol;

  let mask = new Uint8Array(n);
  for (const seed of seeds) {
    const achromatic = Math.hypot(seed.a, seed.b) < 12; // 黑白灰岩點：靠亮度判斷
    const wL = achromatic ? 1.0 : 0.45;                  // 彩色岩點：降低亮度權重，容忍陰影與反光
    // 彩色岩點：候選像素的彩度至少要有取樣色的 45%，排除泛白的鎂粉、反光與灰牆
    const minC2 = achromatic ? 0 : (0.45 * Math.hypot(seed.a, seed.b)) ** 2;
    for (let i = 0; i < n; i++) {
      if (mask[i]) continue;
      const dL = (L[i] - seed.L) * wL, da = A[i] - seed.a, db = B[i] - seed.b;
      if (dL * dL + da * da + db * db <= t2 && A[i] * A[i] + B[i] * B[i] >= minC2) mask[i] = 1;
    }
  }
  mask = dilate(erode(mask, w, h), w, h); // open：去雜點
  mask = erode(dilate(mask, w, h), w, h); // close：補小洞

  // 連通區域（4-連通）
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  let comps = [];
  for (let i = 0; i < n; i++) {
    if (!mask[i] || label[i]) continue;
    const id = comps.length + 1;
    let sp = 0, area = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[sp++] = i; label[i] = id;
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p / w) | 0;
      area++; sx += x; sy += y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = id; stack[sp++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && mask[p - w] && !label[p - w]) { label[p - w] = id; stack[sp++] = p - w; }
      if (y < h - 1 && mask[p + w] && !label[p + w]) { label[p + w] = id; stack[sp++] = p + w; }
    }
    comps.push({ area, sx, sy, x0, x1, y0, y1 });
  }

  const minA = Math.max(10, n * 0.00004);
  const maxA = n * 0.04;
  const large = comps.filter((c) => c.area > maxA).length;
  // 形狀：岩點大致是實心的團塊；細長或空心的（色塊交界、陰影邊緣）不算
  const compact = (c) => {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    return c.area / (bw * bh) >= 0.25 && Math.max(bw, bh) / Math.min(bw, bh) <= 5;
  };
  comps = comps.filter((c) => c.area >= minA && c.area <= maxA && compact(c));

  // 合併幾乎相連的碎片（反光或陰影常把一顆岩點／volume 切成好幾塊）。
  // 容許間距依較大那塊的尺寸放寬，大 volume 的碎片會合併，相鄰的小岩點不會。
  const parent = comps.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const size = (c) => Math.max(c.x1 - c.x0 + 1, c.y1 - c.y0 + 1);
  for (let i = 0; i < comps.length; i++) {
    for (let j = i + 1; j < comps.length; j++) {
      const a = comps[i], b = comps[j];
      const pad = Math.max(2, 0.25 * Math.max(size(a), size(b)));
      if (a.x0 - pad <= b.x1 && b.x0 - pad <= a.x1 && a.y0 - pad <= b.y1 && b.y0 - pad <= a.y1) {
        parent[find(i)] = find(j);
      }
    }
  }
  const merged = new Map();
  comps.forEach((c, i) => {
    const r = find(i);
    const m = merged.get(r);
    if (!m) { merged.set(r, { ...c }); return; }
    m.area += c.area; m.sx += c.sx; m.sy += c.sy;
    m.x0 = Math.min(m.x0, c.x0); m.x1 = Math.max(m.x1, c.x1);
    m.y0 = Math.min(m.y0, c.y0); m.y1 = Math.max(m.y1, c.y1);
  });

  let list = [...merged.values()];
  const tooMany = list.length > MAX_HOLDS;
  if (tooMany) list = list.sort((a, b) => b.area - a.area).slice(0, MAX_HOLDS);

  const s = an.scale;
  const holds = list.map((c, i) => {
    const r = Math.max(Math.sqrt(c.area / Math.PI), 0.375 * Math.max(c.x1 - c.x0 + 1, c.y1 - c.y0 + 1));
    return {
      id: 'a' + i,
      x: (c.sx / c.area + 0.5) / s,
      y: (c.sy / c.area + 0.5) / s,
      r: Math.max(6, r / s),
      source: 'auto',
    };
  });
  return { holds, info: { count: holds.length, large, tooMany } };
}
