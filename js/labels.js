// LH / RH / LF / RF 標籤防重疊排版（螢幕座標）。
// 同一點的多個肢體合併成一個標籤；其餘依偏好方向貪婪地找不重疊的位置。

const DIRS = [];
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2;
  DIRS.push({ x: Math.cos(a), y: Math.sin(a) });
}

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * @param items [{ key, x, y, text, color, pref:{x,y} }]
 * @param measure (text) => 寬度
 * @returns [{ ...item, lx, ly, w, h, rect }]
 */
export function layoutLabels(items, measure) {
  // 合併同點
  const groups = [];
  for (const it of items) {
    const g = groups.find((g) => Math.hypot(g.x - it.x, g.y - it.y) < 8);
    if (g) { g.keys.push(it.key); g.texts.push(it.text); g.colors.push(it.color); }
    else groups.push({ ...it, keys: [it.key], texts: [it.text], colors: [it.color] });
  }

  const H = 18;
  const placed = [];
  const anchors = groups.map((g) => ({ x: g.x - 7, y: g.y - 7, w: 14, h: 14 }));
  const out = [];

  for (const g of groups) {
    const text = g.texts.join('+');
    const w = measure(text) + 10;
    const pref = g.pref || { x: 0, y: -1 };
    const dirs = [...DIRS].sort((a, b) => (b.x * pref.x + b.y * pref.y) - (a.x * pref.x + a.y * pref.y));
    let chosen = null;
    for (const r of [22, 36, 54]) {
      for (const dir of dirs) {
        const cx = g.x + dir.x * (r + w / 2 - 8), cy = g.y + dir.y * r;
        const rect = { x: cx - w / 2, y: cy - H / 2, w, h: H };
        if (placed.some((p) => overlap(p, rect)) || anchors.some((a) => overlap(a, rect))) continue;
        chosen = rect; break;
      }
      if (chosen) break;
    }
    if (!chosen) {
      const cx = g.x + dirs[0].x * 22, cy = g.y + dirs[0].y * 22;
      chosen = { x: cx - w / 2, y: cy - H / 2, w, h: H };
    }
    placed.push(chosen);
    out.push({ ...g, text, rect: chosen });
  }
  return out;
}
