// 集中狀態、合併後的岩點清單、Undo 快照。
// 岩點座標一律是「顯示圖」的像素座標，與畫面縮放無關。

export const state = {
  image: null,        // { canvas, width, height, analysis }
  mode: 'pick',       // 'pick' | 'add' | 'edit' | 'view'
  detect: { seeds: [], tolerance: 28 }, // seeds：取樣色（可多個）
  detectInfo: null,   // { count, large, tooMany }
  autoHolds: [],      // 顏色偵測結果
  manualAdds: [],     // 手動補的點
  suppressed: [],     // 被手動刪掉的自動點位置 [{x,y}]
  roleOverrides: [],  // 手動指定角色 [{x,y,role}]
  body: { pct: null }, // 身高佔畫面高度的百分比；null = 依路線自動估計
  level: 'beginner',  // 'beginner' | 'intermediate'
  ground: { y: null }, // 地面高度（圖片座標）；null = 自動估計
  plan: null,         // { status, steps, message, gap, stuck, stale }
  currentStep: 0,
  showFigure: true,
};

let nextManualId = 1;
export const newManualId = () => 'm' + (nextManualId++);

export function bodyHeightPx() {
  if (!state.image) return 0;
  if (state.body.pct != null) return (state.image.height * state.body.pct) / 100;
  getHolds();
  return bodyCache;
}

/** 目前生效的身高百分比（自動時為估計值）。 */
export const bodyPct = () => (state.image ? (bodyHeightPx() / state.image.height) * 100 : 40);

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- 合併岩點 ----------
let cache = null;
let groundCache = 0;
let bodyCache = 0;

/** 目前生效的地面高度（圖片座標）。 */
export function getGroundY() {
  if (!state.image) return 0;
  getHolds();
  return groundCache;
}

/** 岩點或角色有變動時呼叫：清除快取，並把現有路線標記為過期。 */
export function holdsChanged() {
  cache = null;
  if (state.plan) state.plan.stale = true;
}

function matchHold(holds, p) {
  let best = null, bd = Infinity;
  for (const h of holds) {
    const d = dist(h, p);
    if (d <= Math.max(h.r, 10) && d < bd) { best = h; bd = d; }
  }
  return best;
}

/** 回傳目前生效的岩點清單（含角色與編號）。 */
export function getHolds() {
  if (cache) return cache;
  if (!state.image) return [];
  const auto = state.autoHolds.filter(
    (h) => !state.suppressed.some((p) => dist(p, h) <= Math.max(h.r, 6))
  );
  const all = [...auto, ...state.manualAdds].map((h) => ({ ...h, role: 'normal', roleAuto: false, roleSet: false }));

  // 身高：手動指定，或依路線自動估計。一般岩壁約 4～4.5 m、人約 1.6～1.7 m，
  // 所以身高 ≈ 最低到最高岩點距離的 50%（限制在畫面高度 12%～60%）
  const imgH = state.image.height;
  let H;
  if (state.body.pct != null) H = (imgH * state.body.pct) / 100;
  else if (all.length >= 3) {
    const ys = all.map((h) => h.y);
    H = Math.min(0.6 * imgH, Math.max(0.12 * imgH, 0.5 * (Math.max(...ys) - Math.min(...ys))));
  } else H = 0.4 * imgH;
  bodyCache = H;

  // 地面：手動指定，或自動估計為最低岩點再往下約 0.15 身高（照片底部常常是地墊或黑邊，不是牆底）
  groundCache = state.ground.y != null ? state.ground.y
    : all.length ? Math.min(state.image.height, Math.max(...all.map((h) => h.y)) + 0.15 * H)
      : state.image.height;

  for (const o of state.roleOverrides) {
    const h = matchHold(all, o);
    if (h) { h.role = o.role; h.roleSet = true; }
  }

  const free = (h) => h.role === 'normal' && !h.roleSet;
  if (all.length >= 2) {
    if (!all.some((h) => h.role === 'top')) {
      const c = all.filter(free).sort((a, b) => a.y - b.y)[0];
      if (c) { c.role = 'top'; c.roleAuto = true; }
    }
    if (!all.some((h) => h.role === 'start')) {
      const top = all.find((h) => h.role === 'top');
      const c = all.filter(free);
      if (c.length) {
        // 起攀手點：站在地上時約頭頂高度的位置（雙手抓好、雙腳再踩上低處的腳點），
        // 不是最低點（那通常是腳點）
        const groundY = groundCache;
        const topY = top ? top.y : Math.min(...all.map((h) => h.y));
        const target = Math.max(groundY - 0.8 * H, topY + (groundY - topY) * 0.4);
        // 越接近目標高度越好；偏離路線中心、或很小顆（多半是腳點）的扣分
        const cx = all.reduce((t, h) => t + h.x, 0) / all.length;
        const score = (h) => Math.abs(h.y - target) + 0.3 * Math.abs(h.x - cx) - h.r;
        c.sort((a, b) => score(a) - score(b));
        c[0].role = 'start'; c[0].roleAuto = true;
      }
    }
  }

  [...all].sort((a, b) => b.y - a.y).forEach((h, i) => { h.num = i + 1; });
  cache = all;
  return all;
}

// ---------- 編輯動作 ----------
export function addManualHold(p, r) {
  state.manualAdds.push({ id: newManualId(), x: p.x, y: p.y, r, source: 'manual' });
  holdsChanged();
}

function removeOverridesFor(hold) {
  state.roleOverrides = state.roleOverrides.filter((o) => dist(o, hold) > Math.max(hold.r, 10));
}

export function deleteHold(hold) {
  if (hold.source === 'manual') {
    state.manualAdds = state.manualAdds.filter((h) => h.id !== hold.id);
  } else {
    state.suppressed.push({ x: hold.x, y: hold.y });
  }
  removeOverridesFor(hold);
  holdsChanged();
}

export function setRole(hold, role) {
  removeOverridesFor(hold);
  if (role === 'top') {
    state.roleOverrides = state.roleOverrides.filter((o) => o.role !== 'top');
  } else if (role === 'start') {
    const starts = state.roleOverrides.filter((o) => o.role === 'start');
    if (starts.length >= 2) state.roleOverrides.splice(state.roleOverrides.indexOf(starts[0]), 1);
  }
  state.roleOverrides.push({ x: hold.x, y: hold.y, role });
  holdsChanged();
}

export function clearHolds() {
  state.autoHolds = [];
  state.manualAdds = [];
  state.suppressed = [];
  state.roleOverrides = [];
  state.detect.seeds = [];
  state.detectInfo = null;
  state.ground = { y: null };
  state.body = { pct: null };
  state.plan = null;
  state.currentStep = 0;
  holdsChanged();
}

// ---------- Undo ----------
const undoStack = [];
const UNDO_MAX = 50;

function snapshot() {
  const { autoHolds, manualAdds, suppressed, roleOverrides, detect, detectInfo, body, level, ground } = state;
  return JSON.stringify({ autoHolds, manualAdds, suppressed, roleOverrides, detect, detectInfo, body, level, ground });
}

/** 在修改前呼叫，保存目前狀態。 */
export function checkpoint() {
  undoStack.push(snapshot());
  if (undoStack.length > UNDO_MAX) undoStack.shift();
}

export function undo() {
  const s = undoStack.pop();
  if (!s) return false;
  Object.assign(state, JSON.parse(s));
  holdsChanged();
  return true;
}

export const canUndo = () => undoStack.length > 0;
export const clearUndo = () => { undoStack.length = 0; };
