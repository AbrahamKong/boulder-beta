// 分步路線搜尋（加權 A*）。
// 狀態 = 四肢各在哪顆岩點 [LH, RH, LF, RF]；腳可以是 -1（抹牆／懸空）。
// 每一步只移動一隻肢體（三點不動），終點是雙手 Match 在完攀點。
import { bodyDims, LIMBS, LIMB_NAMES } from './body.js';

class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(x) {
    const a = this.a; a.push(x);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]]; i = p;
    }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

export function planRoute(holds, H) {
  const D = bodyDims(H);
  const n = holds.length;
  const X = holds.map((h) => h.x), Y = holds.map((h) => h.y);
  const d = (i, j) => Math.hypot(X[i] - X[j], Y[i] - Y[j]);
  const top = holds.findIndex((h) => h.role === 'top');
  const starts = holds.map((h, i) => (h.role === 'start' ? i : -1)).filter((i) => i >= 0);
  const fail = (message) => ({ status: 'failed', steps: [], message });

  if (top < 0 || !starts.length) return fail('需要至少一顆起攀點與一顆完攀點。');

  let lh0, rh0;
  if (starts.length >= 2) {
    let [a, b] = starts.slice(0, 2);
    if (X[a] > X[b]) [a, b] = [b, a];
    lh0 = a; rh0 = b;
  } else {
    lh0 = rh0 = starts[0];
  }
  if (d(lh0, rh0) > D.handSpan) return fail('兩顆起攀點距離超過雙手可及範圍，請改起攀點或把身高調大。');

  // ---- 姿勢是否成立 ----
  function valid(lh, rh, lf, rf) {
    if (d(lh, rh) > D.handSpan) return false;
    const hiY = Math.min(Y[lh], Y[rh]), loY = Math.max(Y[lh], Y[rh]);
    for (const f of [lf, rf]) {
      if (f < 0) continue;
      if (f === lh || f === rh) return false;
      if (Y[f] < hiY + D.footMinBelowHigh) return false;
      if (Y[f] < loY - 0.05 * H) return false;
      if (Y[f] - hiY > D.maxStretch) return false;
      if (d(f, lh) > D.maxStretch || d(f, rh) > D.maxStretch) return false;
    }
    if (lf >= 0 && rf >= 0 && d(lf, rf) > D.footSpan) return false;
    return true;
  }

  // ---- 姿勢本身的成本：交叉、抹牆、重心偏移 ----
  function stateCost(lh, rh, lf, rf) {
    let c = 0;
    if (lh !== rh && X[lh] > X[rh] + 0.03 * H) c += 1.2;
    if (lf >= 0 && rf >= 0 && lf !== rf && X[lf] > X[rf] + 0.03 * H) c += 0.8;
    if (lf >= 0 && lf === rf) c += 0.6; // 雙腳擠同一點
    const smear = (lf < 0) + (rf < 0);
    c += smear === 1 ? 1.0 : smear === 2 ? 2.5 : 0;
    if (smear < 2) {
      const fx = lf < 0 ? X[rf] : rf < 0 ? X[lf] : (X[lf] + X[rf]) / 2;
      const off = Math.abs(fx - (X[lh] + X[rh]) / 2) / H;
      if (off > 0.3) c += (off - 0.3) * 2;
    }
    return c;
  }

  function moveCost(k, from, to, s) {
    let c = 1 + stateCost(s[0], s[1], s[2], s[3]);
    if (from >= 0 && to >= 0) {
      const dy = Y[to] - Y[from];
      const dist = d(from, to);
      if (k < 2) { c += 0.5 * dist / H; if (dy > 0.05 * H) c += 1.5; }
      else { c += 0.3 * dist / H; if (dy > 0.05 * H) c += 0.8; }
    }
    if (k < 2 && to === s[1 - k] && to !== top) c += 0.3;
    return c;
  }

  const hFn = (lh, rh) => ((d(lh, top) + d(rh, top)) / D.handMove) * 2;

  // ---- 起攀腳點：找最自然的一組 ----
  function startFeet(lh, rh) {
    const cands = [-1];
    for (let i = 0; i < n; i++) if (i !== lh && i !== rh && i !== top) cands.push(i);
    const hiY = Math.min(Y[lh], Y[rh]);
    const ideal = hiY + 0.8 * H;
    let best = [-1, -1], bs = Infinity;
    for (const lf of cands) {
      for (const rf of cands) {
        if (!valid(lh, rh, lf, rf)) continue;
        let s = stateCost(lh, rh, lf, rf);
        if (lf >= 0) s += Math.abs(Y[lf] - ideal) / H;
        if (rf >= 0) s += Math.abs(Y[rf] - ideal) / H;
        if (lf >= 0 && lf === rf) s += 0.3;
        if (s < bs) { bs = s; best = [lf, rf]; }
      }
    }
    return best;
  }

  const s0 = [lh0, rh0, ...startFeet(lh0, rh0)];
  const M = n + 1;
  const key = (s) => ((s[0] * M + s[1]) * M + (s[2] + 1)) * M + (s[3] + 1);

  function search(W, cap) {
    const open = new Heap();
    const g = new Map();
    const info = new Map();
    const k0 = key(s0);
    g.set(k0, 0);
    info.set(k0, { s: s0, mover: null, prev: null });
    open.push({ f: W * hFn(s0[0], s0[1]), g: 0, k: k0 });
    let expanded = 0;
    let best = { h: Infinity, k: k0 };

    while (open.size && expanded < cap) {
      const cur = open.pop();
      if (cur.g > g.get(cur.k)) continue;
      expanded++;
      const s = info.get(cur.k).s;
      const hv = hFn(s[0], s[1]);
      if (hv < best.h) best = { h: hv, k: cur.k };
      if (s[0] === top && s[1] === top) return { found: true, k: cur.k, info, best };

      for (let k = 0; k < 4; k++) {
        const from = s[k];
        for (let j = k < 2 ? 0 : -1; j < n; j++) {
          if (j === from) continue;
          if (k < 2) {
            if (j === s[2] || j === s[3]) continue;
            if (d(from, j) > D.handMove) continue;
            if (Y[j] - Y[from] > 0.2 * H) continue;
          } else if (j >= 0) {
            if (j === s[0] || j === s[1] || j === top) continue;
            if (from >= 0 && (d(from, j) > D.footMove || Y[j] - Y[from] > 0.3 * H)) continue;
          }
          const ns = s.slice(); ns[k] = j;
          if (!valid(ns[0], ns[1], ns[2], ns[3])) continue;
          const ng = cur.g + moveCost(k, from, j, ns);
          const nk = key(ns);
          if (ng < (g.get(nk) ?? Infinity)) {
            g.set(nk, ng);
            info.set(nk, { s: ns, mover: k, prev: cur.k });
            open.push({ f: ng + W * hFn(ns[0], ns[1]), g: ng, k: nk });
          }
        }
      }
    }
    return { found: false, k: best.k, info, best };
  }

  let res = search(1.5, 40000);
  if (!res.found) {
    const r2 = search(4, 60000); // 備案：更貪婪地往上找
    if (r2.found || r2.best.h < res.best.h) res = r2;
  }

  const path = [];
  for (let k = res.k; k != null; k = res.info.get(k).prev) path.unshift(res.info.get(k));
  const steps = buildSteps(path, holds, top, H);

  if (res.found) {
    return { status: 'ok', steps, message: `共 ${steps.length - 1} 步完攀 🎉` };
  }
  const last = path[path.length - 1].s;
  const hi = Y[last[0]] < Y[last[1]] ? last[0] : last[1];
  return {
    status: 'partial',
    steps,
    stuck: { x: X[hi], y: Y[hi], r: D.handMove },
    message: `路線串不起來：卡在 Step ${steps.length - 1}（#${holds[hi].num} 附近）。紅色虛線圈是手的可及範圍，可以在圈內 ➕ 補點（手點或腳點），或把身高調大。`,
  };
}

function buildSteps(path, holds, top, H) {
  const num = (i) => holds[i].num;
  const Y = (i) => holds[i].y;
  return path.map((p, idx) => {
    const s = p.s;
    const limbs = {};
    LIMBS.forEach((K, k) => {
      const hi = s[k];
      let st;
      if (k < 2) st = s[0] === s[1] ? 'match' : 'hold';
      else st = hi >= 0 ? 'hold' : (s[k === 2 ? 3 : 2] < 0 ? 'smear' : 'flag');
      limbs[K] = {
        holdId: hi >= 0 ? holds[hi].id : null,
        num: hi >= 0 ? num(hi) : null,
        pos: hi >= 0 ? { x: holds[hi].x, y: holds[hi].y } : null,
        state: st,
        moving: false,
      };
    });

    let mover = null, prev = null, note;
    if (p.mover == null) {
      const hands = s[0] === s[1] ? `雙手 Match #${num(s[0])}` : `左手 #${num(s[0])}、右手 #${num(s[1])}`;
      const foot = (k) => (s[k] >= 0 ? `${LIMB_NAMES[LIMBS[k]]} #${num(s[k])}` : `${LIMB_NAMES[LIMBS[k]]}抹牆`);
      note = `起攀：${hands}；${foot(2)}、${foot(3)}`;
    } else {
      const k = p.mover;
      mover = LIMBS[k];
      limbs[mover].moving = true;
      const from = path[idx - 1].s[k], to = s[k];
      prev = from >= 0 ? { x: holds[from].x, y: holds[from].y } : null;
      const name = LIMB_NAMES[mover];
      if (k < 2) {
        if (to === top && s[0] === s[1]) note = `${name} Match 完攀點 #${num(to)}，完攀！🎉`;
        else if (to === top) note = `${name}上抓完攀點 #${num(to)}`;
        else if (to === s[1 - k]) note = `${name} Match #${num(to)}`;
        else note = Y(to) < Y(from) - 0.05 * H ? `${name}上抓 #${num(to)}` : `${name}換到 #${num(to)}`;
      } else if (to < 0) {
        note = `${name}離開岩點（${s[k === 2 ? 3 : 2] < 0 ? '抹牆' : '懸空 flag'}）`;
      } else if (from < 0) {
        note = `${name}踩上 #${num(to)}`;
      } else {
        note = Y(to) < Y(from) - 0.05 * H ? `${name}上踩 #${num(to)}` : `${name}換踩 #${num(to)}`;
      }
    }
    return { index: idx, mover, prev, limbs, note };
  });
}
