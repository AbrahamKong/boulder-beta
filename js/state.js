// 集中狀態、合併後的岩點清單、Undo 快照。
// 岩點座標一律是「顯示圖」的像素座標，與畫面縮放無關。

export const state = {
  image: null,        // { canvas, width, height, analysis }
  mode: 'pick',       // 'pick' | 'add' | 'edit' | 'view'
  detect: { seed: null, seedPt: null, tolerance: 28 },
  detectInfo: null,   // { count, large, tooMany }
  autoHolds: [],      // 顏色偵測結果
  manualAdds: [],     // 手動補的點
  suppressed: [],     // 被手動刪掉的自動點位置 [{x,y}]
  roleOverrides: [],  // 手動指定角色 [{x,y,role}]
  body: { pct: 40 },  // 身高佔畫面高度的百分比
  level: 'beginner',  // 'beginner' | 'intermediate'
  ground: { y: null }, // 地面高度（圖片座標）；null = 自動估計
  plan: null,         // { status, steps, message, gap, stuck, stale }
  currentStep: 0,
  showFigure: true,
};

let nextManualId = 1;
export const newManualId = () => 'm' + (nextManualId++);

export function bodyHeightPx() {
  return state.image ? (state.image.height * state.body.pct) / 100 : 0;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- 合併岩點 ----------
let cache = null;
let groundCache = 0;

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
  const H = bodyHeightPx();
  const auto = state.autoHolds.filter(
    (h) => !state.suppressed.some((p) => dist(p, h) <= Math.max(h.r, 6))
  );
  const all = [...auto, ...state.manualAdds].map((h) => ({ ...h, role: 'normal', roleAuto: false, roleSet: false }));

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
        // 起攀手點：站在地上（照片底部）伸手約頭頂高度的位置，
        // 不是最低點（那通常是腳點）
        const groundY = groundCache;
        const topY = top ? top.y : Math.min(...all.map((h) => h.y));
        const target = Math.max(groundY - 0.9 * H, topY + (groundY - topY) * 0.4);
        c.sort((a, b) => Math.abs(a.y - target) - Math.abs(b.y - target));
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
  state.detect.seed = null;
  state.detect.seedPt = null;
  state.detectInfo = null;
  state.ground = { y: null };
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
