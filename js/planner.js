// 分步路線搜尋（加權 A*）。
// 狀態 = 四肢各在哪顆岩點 [LH, RH, LF, RF]；
// 腳可以是 SMEAR（-1，抹牆／懸空）或 GROUND（-2，站在地面，只在離地前可用）。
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

export const SMEAR = -1;
export const GROUND = -2;

/**
 * @param holds   getHolds() 結果
 * @param H       身高（圖片像素）
 * @param level   'beginner' | 'intermediate'
 * @param groundY 地面高度（圖片座標），通常是照片底部
 */
export function planRoute(holds, H, level = 'beginner', groundY = Infinity) {
  const D = bodyDims(H, level);
  const n = holds.length;
  const X = holds.map((h) => h.x), Y = holds.map((h) => h.y);
  const G = groundY;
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
    const hx = (X[lh] + X[rh]) / 2;
    for (const f of [lf, rf]) {
      if (f === SMEAR) continue;
      if (f === GROUND) {
        if (G - hiY > D.standReach) return false; // 站在地上搆不到（手點太低時改成蹲著起攀）
        continue;
      }
      if (f === lh || f === rh) return false;
      if (Y[f] < hiY + D.footMinBelowHigh) return false; // 腳不高過髖部
      if (Y[f] < loY + D.footMinBelowLow) return false;
      if (Y[f] - hiY > D.maxStretch) return false;
      if (Math.abs(X[f] - hx) > D.footSide) return false;
    }
    if (lf >= 0 && rf >= 0 && d(lf, rf) > D.footSpan) return false;
    if (lf !== SMEAR && rf !== SMEAR) {
      const yl = lf === GROUND ? G : Y[lf], yr = rf === GROUND ? G : Y[rf];
      if (Math.abs(yl - yr) > D.footSpanY) return false;
    }
    if (lf === SMEAR && rf === SMEAR && !D.allowDoubleSmear) return false;
    if (!D.allowCross) {
      if (lh !== rh && X[lh] > X[rh] + 0.03 * H) return false;
      if (lf >= 0 && rf >= 0 && lf !== rf && X[lf] > X[rf] + 0.03 * H) return false;
    }
    return true;
  }

  // ---- 姿勢本身的成本：交叉、抹牆、重心偏移 ----
  function stateCost(lh, rh, lf, rf) {
    let c = 0;
    if (lh !== rh && X[lh] > X[rh] + 0.03 * H) c += 2.5;
    if (lf >= 0 && rf >= 0 && lf !== rf && X[lf] > X[rf] + 0.03 * H) c += 2.0;
    if (lf >= 0 && lf === rf) c += 0.6; // 雙腳擠同一點
    const smear = (lf === SMEAR) + (rf === SMEAR);
    c += smear === 1 ? D.flagCost : smear === 2 ? 4 : 0;
    const onGround = (lf === GROUND) + (rf === GROUND);
    c += onGround * 0.3; // 鼓勵離地上牆
    if (onGround && G - Math.max(Y[lh], Y[rh]) < D.groundMinHand) c += 0.5; // 蹲著起攀
    const fxs = [lf, rf].filter((f) => f >= 0).map((f) => X[f]);
    if (fxs.length) {
      const fx = fxs.reduce((a, b) => a + b, 0) / fxs.length;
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

  // ---- 起攀腳點：找最自然的一組（可以站地面） ----
  function startFeet(lh, rh) {
    const cands = Number.isFinite(G) ? [GROUND, SMEAR] : [SMEAR];
    for (let i = 0; i < n; i++) if (i !== lh && i !== rh && i !== top) cands.push(i);
    const hiY = Math.min(Y[lh], Y[rh]);
    const ideal = hiY + 0.8 * H;
    const fy = (f) => (f === GROUND ? G : Y[f]);
    let best = null, bs = Infinity;
    for (const lf of cands) {
      for (const rf of cands) {
        if (!valid(lh, rh, lf, rf)) continue;
        let s = stateCost(lh, rh, lf, rf);
        if (lf !== SMEAR) s += Math.abs(fy(lf) - ideal) / H;
        if (rf !== SMEAR) s += Math.abs(fy(rf) - ideal) / H;
        if (lf >= 0 && lf === rf) s += 0.3;
        if (s < bs) { bs = s; best = [lf, rf]; }
      }
    }
    return best;
  }

  const feet0 = startFeet(lh0, rh0);
  if (!feet0) {
    return fail(`起攀點太高：以目前的身高設定，站在地上搆不到，附近也沒有可以踩的腳點。`
      + `如果照片裡的人看起來搆得到，代表身高或地面位置設錯了，請對照參考人形調整；或 ➕ 補腳點、改起攀點。`);
  }
  const s0 = [lh0, rh0, ...feet0];
  const M = n + 2;
  const key = (s) => ((s[0] * M + s[1]) * M + (s[2] + 2)) * M + (s[3] + 2);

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
        // 手只能抓岩點；腳可以抓岩點或抹牆，但離地後不能回到地面
        for (let j = k < 2 ? 0 : SMEAR; j < n; j++) {
          if (j === from) continue;
          if (k < 2) {
            if (j === s[2] || j === s[3]) continue;
            if (d(from, j) > D.handMove) continue;
            if (Y[j] - Y[from] > 0.2 * H) continue;
          } else if (j >= 0) {
            if (j === s[0] || j === s[1] || j === top) continue;
            if (from >= 0 && (d(from, j) > D.footMove || Y[from] - Y[j] > D.footUp || Y[j] - Y[from] > 0.3 * H)) continue;
            if (from === GROUND && G - Y[j] > D.groundStep) continue;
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
  const steps = buildSteps(path, holds, top, H, G);

  if (res.found) {
    return { status: 'ok', steps, message: `共 ${steps.length - 1} 步完攀 🎉` };
  }
  const last = path[path.length - 1].s;
  const hi = Y[last[0]] < Y[last[1]] ? last[0] : last[1];
  return {
    status: 'partial',
    steps,
    stuck: { x: X[hi], y: Y[hi], r: D.handMove },
    message: `路線串不起來：卡在 Step ${steps.length - 1}（#${holds[hi].num} 附近）。紅色虛線圈是手的可及範圍，可以在圈內 ➕ 補點（手點或腳點），或把身高調大${level === 'beginner' ? '，或切到 🔥 中階' : ''}。`,
  };
}

function buildSteps(path, holds, top, H, G) {
  const num = (i) => holds[i].num;
  const Y = (i) => holds[i].y;
  const other = (k) => (k === 2 ? 3 : 2);
  return path.map((p, idx) => {
    const s = p.s;
    const hx = (holds[s[0]].x + holds[s[1]].x) / 2;
    const limbs = {};
    LIMBS.forEach((K, k) => {
      const hi = s[k];
      let st, pos = null;
      if (k < 2) st = s[0] === s[1] ? 'match' : 'hold';
      else if (hi === GROUND) { st = 'ground'; pos = { x: hx + (k === 2 ? -0.1 : 0.1) * H, y: G }; }
      else if (hi === SMEAR) st = s[other(k)] === SMEAR ? 'smear' : 'flag';
      else st = 'hold';
      if (hi >= 0) pos = { x: holds[hi].x, y: holds[hi].y };
      limbs[K] = { holdId: hi >= 0 ? holds[hi].id : null, num: hi >= 0 ? num(hi) : null, pos, state: st, moving: false };
    });

    let mover = null, prev = null, note;
    const footText = (k) => {
      const nm = LIMB_NAMES[LIMBS[k]];
      return s[k] >= 0 ? `${nm} #${num(s[k])}` : s[k] === GROUND ? `${nm}站地面` : `${nm}抹牆`;
    };
    if (p.mover == null) {
      const hands = s[0] === s[1] ? `雙手 Match #${num(s[0])}` : `左手 #${num(s[0])}、右手 #${num(s[1])}`;
      note = `起攀：${hands}；${footText(2)}、${footText(3)}`;
    } else {
      const k = p.mover;
      mover = LIMBS[k];
      limbs[mover].moving = true;
      const prevS = path[idx - 1].s;
      const from = prevS[k], to = s[k];
      prev = from >= 0 ? { x: holds[from].x, y: holds[from].y }
        : from === GROUND ? { x: (holds[prevS[0]].x + holds[prevS[1]].x) / 2 + (k === 2 ? -0.1 : 0.1) * H, y: G } : null;
      const name = LIMB_NAMES[mover];
      if (k < 2) {
        if (to === top && s[0] === s[1]) note = `${name} Match 完攀點 #${num(to)}，完攀！🎉`;
        else if (to === top) note = `${name}上抓完攀點 #${num(to)}`;
        else if (to === s[1 - k]) note = `${name} Match #${num(to)}`;
        else note = Y(to) < Y(from) - 0.05 * H ? `${name}上抓 #${num(to)}` : `${name}換到 #${num(to)}`;
      } else if (to === SMEAR) {
        note = `${name}${from === GROUND ? '離地，' : '離開岩點，'}${s[other(k)] === SMEAR ? '抹牆' : '踩牆面（懸空 flag）'}`;
      } else if (from === GROUND) {
        note = `${name}離地踩上 #${num(to)}`;
      } else if (from === SMEAR) {
        note = `${name}踩上 #${num(to)}`;
      } else {
        note = Y(to) < Y(from) - 0.05 * H ? `${name}上踩 #${num(to)}` : `${name}換踩 #${num(to)}`;
      }
    }
    return { index: idx, mover, prev, limbs, note };
  });
}
