// 進入點：組裝各模組、綁定 UI 事件、狀態引導。
import {
  state, getHolds, getGroundY, holdsChanged, bodyHeightPx, bodyPct, addManualHold, deleteHold, setRole,
  clearHolds, checkpoint, undo, canUndo, clearUndo,
} from './state.js';
import { loadImageFile, UserError } from './image.js';
import { sampleSeed, detectHolds, labToRgb } from './detect.js';
import { checkConnectivity } from './graph.js';
import { planRoute } from './planner.js';
import { Viewport, attachGestures } from './viewport.js';
import { draw } from './render.js';
import { LIMBS } from './body.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const view = new Viewport();
const ui = { loupe: null, showScale: false };
let dpr = window.devicePixelRatio || 1;

// ---------- 繪製排程 ----------
let raf = 0;
function requestRender() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    draw(ctx, state, view, { ...ui, dpr, holds: state.image ? getHolds() : [], H: bodyHeightPx(), G: getGroundY() });
  });
}

function refresh() {
  updatePanel();
  requestRender();
}

// ---------- 提示 ----------
let toastTimer = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function guideText() {
  if (!state.image) return ['', false];
  const holds = getHolds();
  const plan = state.plan;
  if (state.mode === 'pick' && ui.addColor) return ['🎨 點一下要加入的顏色（例如漏抓的岩點）', false];
  if (state.mode === 'pick' && !state.detect.seeds.length && !holds.length) return ['🎨 點一下你要爬的路線顏色的任一顆岩點', false];
  if (holds.length < 2) return [`目前只有 ${holds.length} 顆岩點：調整容差，或用 ➕ 補點`, true];
  if (state.mode === 'add') return ['➕ 點擊新增岩點（觸控可長按開放大鏡）', false];
  if (state.mode === 'edit') return ['✋ 點岩點：刪除／設為起攀／設為完攀', false];
  if (!plan) return ['確認岩點後，按「▶ 計算路線」', false];
  if (plan.stale) return ['岩點或身形已變更，請按「↻ 重新計算」', true];
  if (plan.status !== 'ok') return ['⚠️ ' + plan.message, true];
  const step = plan.steps[state.currentStep];
  return [`Step ${state.currentStep} / ${plan.steps.length - 1}：${step.note}`, false];
}

// ---------- 面板 ----------
const chipText = { hold: '', match: ' Match', smear: ' 抹牆', flag: ' 懸空', ground: ' 地面' };

function updatePanel() {
  const has = !!state.image;
  $('emptyState').hidden = has;
  stage.dataset.mode = state.mode;
  document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.mode));
  $('undoBtn').disabled = !canUndo();
  $('tolRange').value = state.detect.tolerance;
  $('tolOut').textContent = state.detect.tolerance;
  const bp = bodyPct();
  $('bodyRange').value = bp;
  $('bodyOut').textContent = state.body.pct == null ? `自動（${Math.round(bp)}%）` : `${Math.round(bp)}%`;
  $('figureChk').checked = state.showFigure;
  if (has) {
    const gp = (getGroundY() / state.image.height) * 100;
    $('groundRange').value = gp;
    $('groundOut').textContent = state.ground.y == null ? `自動（${Math.round(gp)}%）` : `${Math.round(gp)}%`;
  }
  document.querySelectorAll('#levelSeg button').forEach((b) => b.classList.toggle('active', b.dataset.level === state.level));

  const holds = has ? getHolds() : [];
  const info = state.detectInfo;
  let countText = '尚未取色';
  if (has && (state.detect.seeds.length || holds.length)) {
    const manual = holds.filter((h) => h.source === 'manual').length;
    countText = `目前 ${holds.length} 顆岩點（手動補 ${manual} 顆）`;
    if (info?.large) countText += `｜⚠️ ${info.large} 塊大面積區域被略過（可能是牆面或 volume）`;
    if (info?.tooMany) countText += '｜⚠️ 候選太多，建議調低容差';
  }
  $('holdCount').textContent = countText;
  const sw = $('swatches');
  const swSig = has ? JSON.stringify(state.detect.seeds) : '';
  if (sw.dataset.sig !== swSig) {
    sw.dataset.sig = swSig;
    sw.innerHTML = '';
    for (const sd of has ? state.detect.seeds : []) {
      const [r, g, b] = labToRgb(sd);
      const el = document.createElement('span');
      el.className = 'swatch';
      el.title = '取到的顏色';
      el.style.background = `rgb(${r},${g},${b})`;
      sw.append(el);
    }
  }
  $('addColorBtn').disabled = !has || !state.detect.seeds.length;
  $('addColorBtn').classList.toggle('on', !!ui.addColor);

  const [g, warn] = guideText();
  $('guide').textContent = g;
  $('guide').classList.toggle('warn', warn);

  // 路線區
  const plan = state.plan;
  const status = $('planStatus');
  const btn = $('computeBtn');
  btn.disabled = !has;
  btn.textContent = plan ? '↻ 重新計算' : '▶ 計算路線';
  status.className = 'status';
  if (!plan) status.textContent = has ? '' : '先上傳照片';
  else {
    status.textContent = (plan.stale ? '（已過期）' : '') + plan.message;
    status.classList.add(plan.stale ? 'warn' : plan.status === 'ok' ? 'ok' : plan.status === 'partial' ? 'warn' : 'err');
  }
  const n = plan ? plan.steps.length : 0;
  $('stepCounter').textContent = n ? `${state.currentStep} / ${n - 1}` : '– / –';
  $('prevBtn').disabled = !n || state.currentStep <= 0;
  $('nextBtn').disabled = !n || state.currentStep >= n - 1;
  $('stepBar').hidden = !n || !state.image;
  $('counter2').textContent = $('stepCounter').textContent;
  $('prev2').disabled = $('prevBtn').disabled;
  $('next2').disabled = $('nextBtn').disabled;

  const list = $('stepList');
  const sig = plan ? plan.id + ':' + state.currentStep : '';
  if (list.dataset.sig !== sig) {
    list.dataset.sig = sig;
    list.innerHTML = '';
    if (plan) {
      plan.steps.forEach((s, i) => {
        const li = document.createElement('li');
        if (i === state.currentStep) li.className = 'current';
        const b = document.createElement('button');
        const head = document.createElement('span');
        head.innerHTML = `<span class="num">Step ${i}</span> `;
        head.append(s.note);
        const chips = document.createElement('span');
        chips.className = 'chips';
        for (const K of LIMBS) {
          const L = s.limbs[K];
          const c = document.createElement('span');
          c.className = `chip ${K.toLowerCase()}${L.moving ? ' mv' : ''}`;
          c.textContent = `${K} ${L.num != null ? '#' + L.num : '—'}${chipText[L.state]}${L.moving ? ' ➜' : ''}`;
          chips.append(c);
        }
        b.append(head, chips);
        b.addEventListener('click', () => goStep(i));
        li.append(b);
        list.append(li);
      });
      // 只捲動清單本身（手機版清單不可捲動，不能把整頁捲離畫布）
      const cur = list.querySelector('.current');
      if (cur && list.scrollHeight > list.clientHeight + 1) {
        const top = cur.offsetTop;
        if (top < list.scrollTop || top + cur.offsetHeight > list.scrollTop + list.clientHeight) {
          list.scrollTop = top - list.clientHeight / 2;
        }
      }
    }
  }
}

function goStep(i) {
  if (!state.plan) return;
  state.currentStep = Math.max(0, Math.min(state.plan.steps.length - 1, i));
  refresh();
}

// ---------- 照片 ----------
async function handleFile(file) {
  if (!file) return;
  if (state.image && getHolds().length && !confirm('換照片會清除目前所有岩點與路線，確定嗎？')) return;
  try {
    const img = await loadImageFile(file);
    clearHolds();
    clearUndo();
    state.image = img;
    state.mode = 'pick';
    holdsChanged();
    view.fit(img.width, img.height);
    toast('照片已載入，接著點一下路線顏色的岩點');
  } catch (e) {
    toast(e instanceof UserError ? e.message : '讀取照片失敗：' + e.message);
    console.error(e);
  }
  refresh();
}

['fileInput', 'fileInput2'].forEach((id) => {
  $(id).addEventListener('change', (e) => { handleFile(e.target.files[0]); e.target.value = ''; });
});
stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('dragover'); });
stage.addEventListener('dragleave', () => stage.classList.remove('dragover'));
stage.addEventListener('drop', (e) => {
  e.preventDefault();
  stage.classList.remove('dragover');
  handleFile(e.dataTransfer.files[0]);
});

// ---------- 偵測 ----------
function redetect() {
  if (!state.image || !state.detect.seeds.length) return;
  const res = detectHolds(state.image.analysis, state.detect.seeds, state.detect.tolerance);
  state.autoHolds = res.holds;
  state.detectInfo = res.info;
  holdsChanged();
}

function pickColor(p) {
  const an = state.image.analysis;
  const seed = sampleSeed(an.lab, p.x * an.scale, p.y * an.scale, an.scale);
  if (!seed) return;
  checkpoint();
  const adding = ui.addColor && state.detect.seeds.length;
  state.detect.seeds = adding ? [...state.detect.seeds, seed] : [seed];
  ui.addColor = false;
  redetect();
  const n = getHolds().length;
  if (adding) toast(`已加入顏色（共 ${state.detect.seeds.length} 色），目前 ${n} 顆岩點`);
  else toast(n ? `找到 ${n} 顆候選岩點，可用容差微調` : '沒找到相近顏色，試著調大容差或點岩點中央');
}

$('addColorBtn').addEventListener('click', () => {
  if (!state.image || !state.detect.seeds.length) return;
  ui.addColor = !ui.addColor;
  if (ui.addColor) state.mode = 'pick';
  refresh();
});

let tolTimer = 0, tolDirty = false;
$('tolRange').addEventListener('input', (e) => {
  if (!tolDirty) { checkpoint(); tolDirty = true; }
  state.detect.tolerance = +e.target.value;
  $('tolOut').textContent = e.target.value;
  clearTimeout(tolTimer);
  tolTimer = setTimeout(() => { redetect(); refresh(); }, 120);
});
$('tolRange').addEventListener('change', () => { tolDirty = false; });

let bodyDirty = false, scaleTimer = 0;
$('bodyRange').addEventListener('input', (e) => {
  if (!bodyDirty) { checkpoint(); bodyDirty = true; }
  state.body.pct = +e.target.value;
  holdsChanged(); // 預設起攀點與路線都依賴身高
  ui.showScale = true;
  clearTimeout(scaleTimer);
  scaleTimer = setTimeout(() => { ui.showScale = false; requestRender(); }, 1500);
  refresh();
});
$('bodyRange').addEventListener('change', () => { bodyDirty = false; });
$('bodyAutoBtn').addEventListener('click', () => {
  if (state.body.pct == null) return;
  checkpoint();
  state.body.pct = null;
  holdsChanged();
  ui.showScale = true;
  clearTimeout(scaleTimer);
  scaleTimer = setTimeout(() => { ui.showScale = false; requestRender(); }, 1500);
  toast('身高改回依路線自動估計');
  refresh();
});

let groundDirty = false, groundTimer = 0;
const flashGround = () => {
  ui.showGround = true;
  clearTimeout(groundTimer);
  groundTimer = setTimeout(() => { ui.showGround = false; requestRender(); }, 1500);
};
$('groundRange').addEventListener('input', (e) => {
  if (!state.image) return;
  if (!groundDirty) { checkpoint(); groundDirty = true; }
  state.ground.y = (+e.target.value / 100) * state.image.height;
  holdsChanged();
  flashGround();
  refresh();
});
$('groundRange').addEventListener('change', () => { groundDirty = false; });
$('groundAutoBtn').addEventListener('click', () => {
  if (!state.image || state.ground.y == null) return;
  checkpoint();
  state.ground.y = null;
  holdsChanged();
  flashGround();
  toast('地面改回自動估計');
  refresh();
});

$('levelSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-level]');
  if (!b || b.dataset.level === state.level) return;
  checkpoint();
  state.level = b.dataset.level;
  holdsChanged();
  toast(state.level === 'beginner' ? '初學：不跳、不交叉、腳不抬過髖部' : '中階：伸得更遠，可高抬腿與交叉');
  refresh();
});

// ---------- 點擊互動 ----------
function holdAt(screenPt) {
  let best = null, bd = Infinity;
  for (const h of getHolds()) {
    const p = view.toScreen(h);
    const d = Math.hypot(p.x - screenPt.x, p.y - screenPt.y);
    if (d <= Math.max(h.r * view.s, 8) + 10 && d < bd) { best = h; bd = d; }
  }
  return best;
}

function defaultRadius() {
  const rs = getHolds().map((h) => h.r).sort((a, b) => a - b);
  return rs.length ? rs[rs.length >> 1] : state.image.width * 0.012;
}

const menu = $('holdMenu');
let menuHold = null;
function openMenu(hold, sp) {
  menuHold = hold;
  $('holdMenuTitle').textContent = `岩點 #${hold.num}${hold.source === 'manual' ? '（手動）' : ''}`;
  menu.hidden = false;
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = Math.min(Math.max(4, sp.x + 14), view.cw - w - 4) + 'px';
  menu.style.top = Math.min(Math.max(4, sp.y - h / 2), view.ch - h - 4) + 'px';
}
function closeMenu() { menu.hidden = true; menuHold = null; }

menu.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !menuHold) return;
  checkpoint();
  if (b.dataset.act === 'delete') { deleteHold(menuHold); toast(`已刪除 #${menuHold.num}`); }
  else {
    setRole(menuHold, b.dataset.role);
    toast({ start: '已設為起攀（最多兩顆）', top: '已設為完攀', normal: '已設為一般點' }[b.dataset.role]);
  }
  closeMenu();
  refresh();
});

function onTap(sp) {
  if (!state.image) return;
  const p = view.toImage(sp);
  const inside = p.x >= 0 && p.y >= 0 && p.x < state.image.width && p.y < state.image.height;
  if (!menu.hidden) { closeMenu(); if (state.mode !== 'edit') return; }
  if (state.mode === 'pick') {
    if (inside) pickColor(p);
  } else if (state.mode === 'add') {
    if (!inside) return;
    const hit = holdAt(sp);
    if (hit) toast(`這裡已有岩點 #${hit.num}；要刪除請切到 ✋ 編輯`);
    else { checkpoint(); addManualHold(p, defaultRadius()); }
  } else if (state.mode === 'edit') {
    const hit = holdAt(sp);
    if (hit) openMenu(hit, sp);
  }
  refresh();
}

attachGestures(canvas, view, {
  onTap,
  onChange: () => { if (!menu.hidden) closeMenu(); requestRender(); },
  canLoupe: () => !!state.image && (state.mode === 'add' || state.mode === 'pick'),
  onLoupe: (p) => { ui.loupe = p; requestRender(); },
});

// ---------- 工具列 ----------
$('modeSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]');
  if (!b) return;
  state.mode = b.dataset.mode;
  closeMenu();
  refresh();
});

function doUndo() {
  if (undo()) { closeMenu(); toast('已復原'); }
  refresh();
}
$('undoBtn').addEventListener('click', doUndo);
$('fitBtn').addEventListener('click', () => { if (state.image) view.fit(state.image.width, state.image.height); requestRender(); });

$('computeBtn').addEventListener('click', () => {
  if (!state.image) return;
  const holds = getHolds();
  const H = bodyHeightPx();
  const id = Date.now();
  if (holds.length < 2) {
    state.plan = { id, status: 'failed', steps: [], message: '至少需要 2 顆岩點（起攀與完攀）。先 🎨 取色或 ➕ 補點。' };
    refresh();
    return;
  }
  const btn = $('computeBtn');
  btn.disabled = true;
  btn.textContent = '計算中…';
  setTimeout(() => {
    const conn = checkConnectivity(holds, H, state.image.height, state.level);
    const res = conn.ok ? planRoute(holds, H, state.level, getGroundY()) : { status: 'failed', steps: [], message: conn.message, gap: conn.gap };
    state.plan = { ...res, id, H, level: state.level, stale: false };
    state.currentStep = 0;
    if (res.status === 'ok') {
      state.mode = 'view';
      toast(res.message);
    }
    refresh();
  }, 20);
});

$('prevBtn').addEventListener('click', () => goStep(state.currentStep - 1));
$('nextBtn').addEventListener('click', () => goStep(state.currentStep + 1));
$('prev2').addEventListener('click', () => goStep(state.currentStep - 1));
$('next2').addEventListener('click', () => goStep(state.currentStep + 1));
$('figureChk').addEventListener('change', (e) => { state.showFigure = e.target.checked; requestRender(); });

$('clearHoldsBtn').addEventListener('click', () => {
  if (!state.image) return;
  checkpoint();
  clearHolds();
  state.mode = 'pick';
  toast('已清除岩點（可復原）');
  refresh();
});
$('resetBtn').addEventListener('click', () => {
  if (state.image && !confirm('清除照片、岩點與路線，全部重來？')) return;
  clearHolds();
  clearUndo();
  state.image = null;
  state.mode = 'pick';
  refresh();
});

document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea')) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
  else if (e.key === 'ArrowRight') goStep(state.currentStep + 1);
  else if (e.key === 'ArrowLeft') goStep(state.currentStep - 1);
  else if (e.key === 'Escape') closeMenu();
});

// ---------- 尺寸 ----------
function resize() {
  const r = stage.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  view.setSize(r.width, r.height);
  if (state.image && !view.userMoved) view.fit(state.image.width, state.image.height);
  requestRender();
}
new ResizeObserver(resize).observe(stage);

refresh();
