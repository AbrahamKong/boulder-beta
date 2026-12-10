// 可達性檢查：兩顆岩點距離在雙手可及範圍內就相連，
// 檢查起攀能否連到完攀；連不到時找出最近的斷點，給使用者提示。
import { bodyDims } from './body.js';

export function checkConnectivity(holds, H, imageHeight, level) {
  const D = bodyDims(H, level);
  const n = holds.length;
  const top = holds.findIndex((h) => h.role === 'top');
  const starts = holds.map((h, i) => (h.role === 'start' ? i : -1)).filter((i) => i >= 0);
  if (top < 0 || !starts.length) {
    return { ok: false, message: '需要至少一顆起攀點與一顆完攀點。用 ✋ 編輯點選岩點來指定。' };
  }

  const seen = new Uint8Array(n);
  const queue = [...starts];
  starts.forEach((i) => { seen[i] = 1; });
  const d = (i, j) => Math.hypot(holds[i].x - holds[j].x, holds[i].y - holds[j].y);
  while (queue.length) {
    const i = queue.shift();
    for (let j = 0; j < n; j++) {
      if (!seen[j] && d(i, j) <= D.handSpan) { seen[j] = 1; queue.push(j); }
    }
  }
  if (seen[top]) return { ok: true };

  // 在「到得了」與「到不了」之間找最近的一對，這就是斷點
  let best = null;
  for (let i = 0; i < n; i++) {
    if (!seen[i]) continue;
    for (let j = 0; j < n; j++) {
      if (seen[j]) continue;
      const dd = d(i, j);
      if (!best || dd < best.dist) best = { a: holds[i], b: holds[j], dist: dd };
    }
  }
  const needPct = Math.ceil(((best.dist / (D.handSpan / H)) / imageHeight) * 100);
  return {
    ok: false,
    gap: { a: best.a, b: best.b },
    message: `#${best.a.num} 到 #${best.b.num} 距離超出可及範圍（身高約需 ${needPct}%）。可以在中間 ➕ 補點，或把身高調大${level === 'beginner' ? '／切到 🔥 中階' : ''}。`,
  };
}
