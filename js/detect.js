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

/** 以 (x, y)（分析座標）為中心取 7×7 區域的中位數色值。 */
export function sampleSeed(lab, x, y, rad = 3) {
  const { L, A, B, width, height } = lab;
  const ls = [], as = [], bs = [];
  const cx = Math.round(x), cy = Math.round(y);
  for (let yy = cy - rad; yy <= cy + rad; yy++) {
    for (let xx = cx - rad; xx <= cx + rad; xx++) {
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
      const i = yy * width + xx;
      ls.push(L[i]); as.push(A[i]); bs.push(B[i]);
    }
  }
  if (!ls.length) return null;
  return { L: median(ls), a: median(as), b: median(bs) };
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
 * @param an   image.analysis
 * @param seed {L,a,b}
 * @param tol  ΔE 容差
 * @returns { holds, info: { count, large, tooMany } }（holds 為顯示座標）
 */
export function detectHolds(an, seed, tol) {
  const { width: w, height: h, lab } = an;
  const { L, A, B } = lab;
  const n = w * h;
  const achromatic = Math.hypot(seed.a, seed.b) < 12; // 黑白灰岩點：靠亮度判斷
  const wL = achromatic ? 1.0 : 0.45;                  // 彩色岩點：降低亮度權重，容忍陰影與反光
  const t2 = tol * tol;

  let mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const dL = (L[i] - seed.L) * wL, da = A[i] - seed.a, db = B[i] - seed.b;
    if (dL * dL + da * da + db * db <= t2) mask[i] = 1;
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
  comps = comps.filter((c) => c.area >= minA && c.area <= maxA);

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
