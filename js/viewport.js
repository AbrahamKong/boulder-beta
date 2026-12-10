// 平移／縮放與指標手勢。screen = image * s + t

export class Viewport {
  constructor() {
    this.s = 1; this.tx = 0; this.ty = 0;
    this.cw = 0; this.ch = 0;
    this.minS = 0.01; this.maxS = 40;
    this.userMoved = false;
  }
  setSize(w, h) { this.cw = w; this.ch = h; }
  fit(iw, ih, pad = 12) {
    const s = Math.min((this.cw - 2 * pad) / iw, (this.ch - 2 * pad) / ih);
    this.s = s > 0 ? s : 1;
    this.tx = (this.cw - iw * this.s) / 2;
    this.ty = (this.ch - ih * this.s) / 2;
    this.minS = this.s * 0.5;
    this.maxS = Math.max(this.s * 16, 4);
    this.userMoved = false;
  }
  toImage(p) { return { x: (p.x - this.tx) / this.s, y: (p.y - this.ty) / this.s }; }
  toScreen(p) { return { x: p.x * this.s + this.tx, y: p.y * this.s + this.ty }; }
  zoomAt(x, y, f) {
    const ns = Math.min(this.maxS, Math.max(this.minS, this.s * f));
    const k = ns / this.s;
    this.tx = x - (x - this.tx) * k;
    this.ty = y - (y - this.ty) * k;
    this.s = ns;
    this.userMoved = true;
  }
  panBy(dx, dy) { this.tx += dx; this.ty += dy; this.userMoved = true; }
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * 綁定手勢：
 * - 單指／滑鼠拖曳：平移；短按：點擊
 * - 觸控長按（canLoupe 為真時）：顯示放大鏡，放開時在該點點擊
 * - 雙指：縮放＋平移；滾輪：以游標為中心縮放
 */
export function attachGestures(el, view, h) {
  const pointers = new Map();
  let g = null;
  const local = (e) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const endLoupe = () => { if (g && g.type === 'loupe') h.onLoupe(null); };

  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture?.(e.pointerId);
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) {
      g = { type: 'pending', start: p, last: p, pointerType: e.pointerType };
      if (e.pointerType === 'mouse' && e.button !== 0) g.type = 'pan';
      else if (e.pointerType !== 'mouse' && h.canLoupe()) {
        g.timer = setTimeout(() => {
          if (g && g.type === 'pending') { g.type = 'loupe'; h.onLoupe(g.last); }
        }, 280);
      }
    } else if (pointers.size === 2) {
      if (g) { clearTimeout(g.timer); endLoupe(); }
      const [a, b] = [...pointers.values()];
      g = { type: 'pinch', d: Math.max(dist(a, b), 1), m: mid(a, b) };
    }
  });

  el.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !g) return;
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (g.type === 'pinch') {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      const d = Math.max(dist(a, b), 1), m = mid(a, b);
      view.zoomAt(m.x, m.y, d / g.d);
      view.panBy(m.x - g.m.x, m.y - g.m.y);
      g.d = d; g.m = m;
      h.onChange();
    } else if (g.type === 'pending') {
      if (dist(p, g.start) > (g.pointerType === 'mouse' ? 4 : 10)) {
        clearTimeout(g.timer);
        g.type = 'pan';
        view.panBy(p.x - g.start.x, p.y - g.start.y);
        h.onChange();
      }
      g.last = p;
    } else if (g.type === 'pan') {
      view.panBy(p.x - g.last.x, p.y - g.last.y);
      g.last = p;
      h.onChange();
    } else if (g.type === 'loupe') {
      g.last = p;
      h.onLoupe(p);
    }
  });

  const up = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (!g) return;
    const ok = e.type === 'pointerup';
    if (g.type === 'pinch') {
      // 兩指變一指：繼續平移，不跳動
      g = pointers.size === 1 ? { type: 'pan', last: [...pointers.values()][0] } : null;
      return;
    }
    clearTimeout(g.timer);
    if (g.type === 'pending' && ok) h.onTap(g.start);
    else if (g.type === 'loupe') { h.onLoupe(null); if (ok) h.onTap(g.last); }
    if (pointers.size === 0) g = null;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);

  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e);
    const k = e.ctrlKey ? 0.01 : 0.0015; // 觸控板雙指縮放會帶 ctrlKey
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    view.zoomAt(p.x, p.y, Math.exp(-dy * k));
    h.onChange();
  }, { passive: false });

  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
