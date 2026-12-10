// 火柴人姿態：先用幾次鬆弛疊代決定肩膀與髖部位置，
// 再用兩段式 IK（餘弦定理）算出手肘與膝蓋。
import { bodyDims } from './body.js';

const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
const len = (a) => Math.hypot(a.x, a.y);
const norm = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };

// 軀幹方向（髖 → 肩）：肩膀在髖部上方，且傾斜不超過 maxTilt 度
function upright(v, maxTilt) {
  const lim = (maxTilt * Math.PI) / 180;
  const a = Math.max(-lim, Math.min(lim, Math.atan2(v.x, -v.y)));
  return { x: Math.sin(a), y: -Math.cos(a) };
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
  return { root, joint: pick(j1, j2, root, end), end, target, over };
}

export function solvePose(step, H, level) {
  const D = bodyDims(H, level);
  const HL = step.limbs.LH.pos, HR = step.limbs.RH.pos;
  const FL = step.limbs.LF.pos, FR = step.limbs.RF.pos;
  const feet = [FL, FR].filter(Boolean);
  const groundL = step.limbs.LF.state === 'ground', groundR = step.limbs.RF.state === 'ground';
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
    u = upright(sub(S, P), D.maxTilt);
    left = { x: u.y, y: -u.x }; // 畫面左方
    Ls = add(S, mul(left, D.shoulderW / 2)); Rs = add(S, mul(left, -D.shoulderW / 2));
    Lh = add(P, mul(left, D.hipW / 2)); Rh = add(P, mul(left, -D.hipW / 2));
  };

  // 雙腳都站在地面、手點夠高：就是站姿，直接站直，身體稍微朝手的方向傾。
  // 手點太低（腰部以下）時是蹲著起攀，交給下面的鬆弛疊代。
  const handsHigh = groundL && groundR && Math.max(FL.y, FR.y) - Math.max(HL.y, HR.y) >= D.groundMinHand;
  const standing = handsHigh;
  if (standing) {
    const fy = Math.max(FL.y, FR.y);
    P = { x: feetX, y: fy - D.legLen * 0.95 };
    const hx = (HL.x + HR.x) / 2;
    S = add(P, mul(upright({ x: hx - P.x, y: -D.torso * 3 }, D.maxTilt), D.torso));
  }

  for (let it = 0; it < (standing ? 0 : 40); it++) {
    frame();
    let dS = { x: 0, y: 0 }, dP = { x: 0, y: 0 };
    // 手臂：太遠就把肩膀拉近；太近（手肘折太尖）就把肩膀推開
    for (const [sh, hd] of [[Ls, HL], [Rs, HR]]) {
      const v = sub(hd, sh), l = len(v), lim = D.armLen * 0.98, minL = D.armLen * 0.55;
      if (l > lim) dS = add(dS, mul(v, ((l - lim) / l) * 0.5));
      else if (l < minL) dS = sub(dS, mul(v, ((minL - l) / Math.max(l, 1)) * 0.3));
    }
    // 腿：同理，最短 0.55 腿長（膝蓋角度約 ≥ 65°）；站在地面時腿幾乎伸直
    for (const [hp, ft, onGround] of [[Lh, FL, groundL], [Rh, FR, groundR]]) {
      if (!ft) continue;
      const v = sub(ft, hp), l = len(v), lim = D.legLen * 0.98, minL = D.legLen * (onGround && standing ? 0.9 : 0.55);
      if (l > lim) dP = add(dP, mul(v, ((l - lim) / l) * 0.5));
      else if (l < minL) dP = sub(dP, mul(v, ((minL - l) / Math.max(l, 1)) * 0.3));
      // 髖部要在踩點上方
      const maxY = ft.y - D.legLen * 0.3;
      if (P.y + dP.y > maxY) dP.y = maxY - P.y;
    }
    dP.y += D.H * 0.004;                          // 重力：身體下沉
    // 重心：落在雙腳與雙手之間（不被單一腳點拉歪）
    if (feetX != null) dP.x += ((feetX + (HL.x + HR.x) / 2) / 2 - P.x) * 0.05;
    S = add(S, dS); P = add(P, dP);
    // 軀幹是剛體：維持長度
    const mid = mul(add(S, P), 0.5);
    const uu = upright(sub(S, P), D.maxTilt);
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

  // 手肘：自然下垂（取較低的解）。不合格的解：越過身體中線（手沒伸到另一側時），
  // 或手肘高過手（雞翅膀）。兩個解都不合格、或手臂折很緊時，改畫成收肘。
  const elbowBad = (side, root, hand, j) => {
    const handAcross = side * (hand.x - S.x) < -0.1 * H;
    if (!handAcross && side * (j.x - S.x) < -0.02 * H) return true;
    return j.y < Math.min(root.y, hand.y) - 0.02 * H;
  };
  const elbowPick = (side) => (j1, j2, root, end) => {
    const good = [j1, j2].filter((j) => !elbowBad(side, root, end, j));
    if (!good.length) {
      // 都不合格：取偏外側的解，但手肘不高過肩膀與手
      const j = side * (j1.x - S.x) >= side * (j2.x - S.x) ? j1 : j2;
      return { x: j.x, y: Math.max(j.y, Math.min(root.y, end.y)) };
    }
    return good.length === 2 ? (j1.y >= j2.y ? j1 : j2) : good[0];
  };
  // 膝蓋：朝外（青蛙腿），不往身體內側折
  // 腿接近水平（腳在側邊、只比髖部低一點），或腳跨到另一側時，膝蓋往上抬，不往下垂或往反方向外張
  const kneePick = (side) => (j1, j2, root, end) => {
    const dx = Math.abs(end.x - root.x), dy = end.y - root.y;
    const crossing = side * (end.x - P.x) < -0.03 * H; // 腳跨到身體另一側
    if (dy < 0.7 * dx || crossing) return j1.y <= j2.y ? j1 : j2;
    return side * (j1.x - P.x) >= side * (j2.x - P.x) ? j1 : j2;
  };
  const arm = (side, root, target) => {
    const r = ik(root, target, D.armLen / 2, D.armLen / 2, elbowPick(side));
    // 收肘：手肘在肩與手中點的下方、略偏外側（前臂其實是朝牆面伸出去）
    if (len(sub(target, root)) < D.armLen * 0.4) {
      const m = mul(add(root, r.end), 0.5);
      r.joint = add(m, { x: side * 0.1 * H, y: 0.08 * H });
    }
    return r;
  };
  const leg = (side, root, target) => {
    const r = ik(root, target, D.legLen / 2, D.legLen / 2, kneePick(side));
    // 腿彎很深（蹲姿）：2D 下膝蓋會水平外張，改畫成膝蓋朝前（往牆）略偏外側
    if (len(sub(target, root)) < D.legLen * 0.75) {
      const m = mul(add(root, r.end), 0.5);
      const dx = Math.abs(r.end.x - root.x), dy = r.end.y - root.y;
      const raise = dy < 0.7 * dx || side * (r.end.x - P.x) < -0.03 * H; // 腿平或跨到另一側：膝蓋往上
      r.joint = add(m, raise ? { x: 0, y: -0.08 * H } : { x: side * 0.09 * H, y: -0.02 * H });
    }
    return r;
  };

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
