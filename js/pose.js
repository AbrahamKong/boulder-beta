// 火柴人姿態：先用幾次鬆弛疊代決定肩膀與髖部位置，
// 再用兩段式 IK（餘弦定理）算出手肘與膝蓋。
import { bodyDims } from './body.js';

const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
const len = (a) => Math.hypot(a.x, a.y);
const norm = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };

// 軀幹方向（髖 → 肩），保證肩膀在髖部上方
function upright(v) {
  let u = norm(v);
  if (u.y > -0.3) u = norm({ x: u.x, y: -0.3 });
  return u;
}

function ik(root, target, L1, L2, pick) {
  let v = sub(target, root);
  let d = len(v);
  const maxL = (L1 + L2) * 0.999;
  let end = target, over = false;
  if (d > maxL) {
    over = d - maxL > 2;
    end = add(root, mul(v, maxL / d));
    v = sub(end, root);
    d = maxL;
  }
  if (d < 1e-3) return { root, joint: add(root, { x: 0, y: L1 }), end, target, over };
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const u = { x: v.x / d, y: v.y / d };
  const base = add(root, mul(u, a));
  const perp = { x: -u.y, y: u.x };
  const j1 = add(base, mul(perp, h)), j2 = add(base, mul(perp, -h));
  return { root, joint: pick(j1) >= pick(j2) ? j1 : j2, end, target, over };
}

export function solvePose(step, H) {
  const D = bodyDims(H);
  const HL = step.limbs.LH.pos, HR = step.limbs.RH.pos;
  const FL = step.limbs.LF.pos, FR = step.limbs.RF.pos;
  const feet = [FL, FR].filter(Boolean);
  const feetX = feet.length ? feet.reduce((s, f) => s + f.x, 0) / feet.length : null;

  let S = { x: (HL.x + HR.x) / 2, y: Math.max(HL.y, HR.y) + D.armLen * 0.6 };
  let P;
  if (feet.length) {
    const fy = feet.reduce((s, f) => s + f.y, 0) / feet.length;
    P = { x: (feetX + S.x) / 2, y: Math.min(fy - D.legLen * 0.75, S.y + D.torso) };
  } else {
    P = { x: S.x, y: S.y + D.torso };
  }

  let u, left, Ls, Rs, Lh, Rh;
  const frame = () => {
    u = upright(sub(S, P));
    left = { x: u.y, y: -u.x }; // 畫面左方
    Ls = add(S, mul(left, D.shoulderW / 2)); Rs = add(S, mul(left, -D.shoulderW / 2));
    Lh = add(P, mul(left, D.hipW / 2)); Rh = add(P, mul(left, -D.hipW / 2));
  };

  for (let it = 0; it < 40; it++) {
    frame();
    let dS = { x: 0, y: 0 }, dP = { x: 0, y: 0 };
    for (const [sh, hd] of [[Ls, HL], [Rs, HR]]) {
      const v = sub(hd, sh), l = len(v), lim = D.armLen * 0.98;
      if (l > lim) dS = add(dS, mul(v, ((l - lim) / l) * 0.5));
    }
    for (const [hp, ft] of [[Lh, FL], [Rh, FR]]) {
      if (!ft) continue;
      const v = sub(ft, hp), l = len(v), lim = D.legLen * 0.98, minL = D.legLen * 0.5;
      if (l > lim) dP = add(dP, mul(v, ((l - lim) / l) * 0.5));
      else if (l < minL) dP = sub(dP, mul(v, ((minL - l) / Math.max(l, 1)) * 0.3));
    }
    dP.y += D.H * 0.004;                          // 重力：身體下沉
    if (feetX != null) dP.x += (feetX - P.x) * 0.05; // 重心往腳的支撐範圍靠
    S = add(S, dS); P = add(P, dP);
    // 軀幹是剛體：維持長度
    const mid = mul(add(S, P), 0.5);
    const uu = upright(sub(S, P));
    S = add(mid, mul(uu, D.torso / 2));
    P = add(mid, mul(uu, -D.torso / 2));
  }
  frame();

  // 沒有踩點的腳：抹牆時垂在髖部下方；單腳懸空時往另一側伸出平衡
  const freeFoot = (key, hip) => {
    const other = key === 'LF' ? FR : FL;
    if (!other) return add(hip, { x: (key === 'LF' ? -1 : 1) * 0.06 * H, y: D.legLen * 0.9 });
    const side = Math.sign(P.x - other.x) || (key === 'LF' ? -1 : 1);
    return add(P, { x: side * D.legLen * 0.75, y: D.legLen * 0.55 });
  };

  const arm = (side, root, target) => ik(root, target, D.armLen / 2, D.armLen / 2,
    (j) => j.y + 0.6 * side * (j.x - S.x));          // 手肘往下、往外
  const leg = (side, root, target) => ik(root, target, D.legLen / 2, D.legLen / 2,
    (j) => side * (j.x - P.x) - 0.2 * j.y);           // 膝蓋往外

  const limbs = {
    LH: arm(-1, Ls, HL),
    RH: arm(1, Rs, HR),
    LF: leg(-1, Lh, FL || freeFoot('LF', Lh)),
    RF: leg(1, Rh, FR || freeFoot('RF', Rh)),
  };
  limbs.LF.free = !FL;
  limbs.RF.free = !FR;

  const neck = add(S, mul(u, D.H * 0.03));
  const head = { ...add(neck, mul(u, D.headR)), r: D.headR };
  return { S, P, Ls, Rs, Lh, Rh, neck, head, limbs, lineScale: D.H };
}
