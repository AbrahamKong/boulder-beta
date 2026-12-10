// 畫布繪製：照片 → 岩點 → 斷點/卡關提示 → 火柴人 → 標籤 → 身高參考 → 放大鏡。
// 疊加圖層都在螢幕座標繪製，線寬不會隨縮放改變。
import { LIMBS, LIMB_COLORS } from './body.js';
import { solvePose } from './pose.js';
import { layoutLabels } from './labels.js';

const ROLE_COLORS = { start: '#22c55e', top: '#facc15', normal: '#ffffff' };
const PREF = { LH: { x: -0.7, y: -0.7 }, RH: { x: 0.7, y: -0.7 }, LF: { x: -0.7, y: 0.7 }, RF: { x: 0.7, y: 0.7 } };

function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }

function outlinedText(ctx, text, x, y, color = '#fff') {
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
}

function drawHolds(ctx, holds, view, dim) {
  ctx.save();
  ctx.globalAlpha = dim ? 0.55 : 1;
  ctx.font = '600 11px -apple-system, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const h of holds) {
    const p = view.toScreen(h);
    const r = Math.max(h.r * view.s, 7);
    const color = ROLE_COLORS[h.role];
    circle(ctx, p.x, p.y, r);
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.setLineDash([]); ctx.stroke();
    ctx.lineWidth = h.role === 'normal' ? 1.8 : 2.6;
    ctx.strokeStyle = color;
    ctx.setLineDash(h.roleAuto ? [5, 4] : h.source === 'manual' ? [2, 3] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    const tag = h.role === 'start' ? `START ${h.num}` : h.role === 'top' ? `TOP ${h.num}` : String(h.num);
    outlinedText(ctx, tag, p.x, p.y - r - 8, h.role === 'normal' ? '#fff' : color);
  }
  ctx.restore();
}

function dashedLine(ctx, a, b, color, width = 2, dash = [6, 5]) {
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
  ctx.setLineDash(dash); ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke(); ctx.setLineDash([]);
}

function arrowHead(ctx, a, b, color, size) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(b.x - size * Math.cos(ang - 0.45), b.y - size * Math.sin(ang - 0.45));
  ctx.lineTo(b.x - size * Math.cos(ang + 0.45), b.y - size * Math.sin(ang + 0.45));
  ctx.closePath(); ctx.fillStyle = color; ctx.fill();
}

function drawProblems(ctx, plan, view) {
  ctx.save();
  if (plan.gap) {
    const a = view.toScreen(plan.gap.a), b = view.toScreen(plan.gap.b);
    dashedLine(ctx, a, b, '#ef4444', 3, [8, 6]);
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    ctx.font = '700 13px -apple-system, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    outlinedText(ctx, '斷點：太遠', m.x, m.y, '#fca5a5');
  }
  if (plan.stuck) {
    const c = view.toScreen(plan.stuck);
    circle(ctx, c.x, c.y, plan.stuck.r * view.s);
    ctx.setLineDash([8, 6]); ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(239,68,68,.9)'; ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(239,68,68,.08)'; ctx.fill();
  }
  ctx.restore();
}

function drawFigure(ctx, step, H, level, view, alpha) {
  const pose = solvePose(step, H, level);
  const S = (p) => view.toScreen(p);
  const lw = Math.min(7, Math.max(2.5, H * view.s * 0.018));

  const seg = (pts, color, width = lw, dash = null) => {
    const sp = pts.map(S);
    ctx.beginPath(); ctx.moveTo(sp[0].x, sp[0].y);
    for (const p of sp.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.setLineDash(dash || []);
    ctx.lineWidth = width + 3; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.stroke();
    ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke();
    ctx.setLineDash([]);
  };

  ctx.save();
  ctx.globalAlpha = alpha;

  // 移動中肢體：上一個位置的殘影與箭頭
  if (step.mover) {
    const color = LIMB_COLORS[step.mover];
    const to = step.limbs[step.mover].pos || pose.limbs[step.mover].end;
    if (step.prev) {
      const a = S(step.prev), b = S(to);
      circle(ctx, a.x, a.y, lw * 2); ctx.setLineDash([3, 3]); ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.stroke(); ctx.setLineDash([]);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len > lw * 5) {
        const k = (len - lw * 2.2) / len;
        const tip = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
        dashedLine(ctx, a, tip, color, 2.5, [7, 5]);
        arrowHead(ctx, a, tip, color, 10);
      }
    }
  }

  // 軀幹與頭
  seg([pose.Lh, pose.Rh], '#f3f4f6');
  seg([pose.P, pose.S], '#f3f4f6');
  seg([pose.Ls, pose.Rs], '#f3f4f6');
  seg([pose.S, pose.neck], '#f3f4f6');
  const hc = S(pose.head), hr = Math.max(6, pose.head.r * view.s);
  circle(ctx, hc.x, hc.y, hr);
  ctx.lineWidth = lw + 3; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.stroke();
  ctx.lineWidth = lw; ctx.strokeStyle = '#f3f4f6'; ctx.stroke();

  // 四肢
  for (const K of LIMBS) {
    const L = pose.limbs[K];
    const color = LIMB_COLORS[K];
    seg([L.root, L.joint, L.end], color);
    if (L.over) dashedLine(ctx, S(L.end), S(L.target), color, 2, [4, 4]);
    const e = S(L.free ? L.end : L.target);
    circle(ctx, e.x, e.y, lw * 1.4);
    if (L.free) { ctx.lineWidth = 2.5; ctx.strokeStyle = color; ctx.stroke(); }
    else { ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#000'; ctx.stroke(); }
  }
  // 重心（髖部）
  const pc = S(pose.P);
  circle(ctx, pc.x, pc.y, lw * 0.9); ctx.fillStyle = '#fff'; ctx.fill();

  // 標籤
  ctx.font = '700 12px -apple-system, sans-serif';
  const items = LIMBS.map((K) => {
    const L = pose.limbs[K];
    const limb = step.limbs[K];
    const p = S(L.free ? L.end : L.target);
    let text = K;
    if (limb.moving) text += '➜';
    if (limb.state === 'flag') text += ' 懸空';
    if (limb.state === 'smear') text += ' 抹牆';
    if (limb.state === 'ground') text += ' 地面';
    return { key: K, x: p.x, y: p.y, text, color: LIMB_COLORS[K], pref: PREF[K] };
  });
  const labels = layoutLabels(items, (t) => ctx.measureText(t).width);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const lb of labels) {
    const r = lb.rect;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    dashedLine(ctx, { x: lb.x, y: lb.y }, { x: cx, y: cy }, 'rgba(255,255,255,.7)', 1, []);
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(r.x, r.y, r.w, r.h, 4) : ctx.rect(r.x, r.y, r.w, r.h);
    if (lb.colors.length > 1) {
      const grad = ctx.createLinearGradient(r.x, 0, r.x + r.w, 0);
      lb.colors.forEach((c, i) => {
        grad.addColorStop(i / lb.colors.length, c);
        grad.addColorStop((i + 1) / lb.colors.length, c);
      });
      ctx.fillStyle = grad;
    } else ctx.fillStyle = lb.colors[0];
    ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillText(lb.text, cx, cy + 0.5);
  }
  ctx.restore();
}

function drawGround(ctx, image, G, view, strong) {
  const a = view.toScreen({ x: 0, y: G }), b = view.toScreen({ x: image.width, y: G });
  ctx.save();
  dashedLine(ctx, a, b, strong ? 'rgba(251,191,36,.95)' : 'rgba(180,120,60,.85)', strong ? 3 : 2, [10, 6]);
  ctx.font = '700 12px -apple-system, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
  outlinedText(ctx, '地面', a.x + 6, a.y - 3, strong ? '#fde68a' : '#e7c9a3');
  ctx.restore();
}

function drawScale(ctx, image, H, G, view) {
  const base = view.toScreen({ x: image.width * 0.08, y: G });
  const h = H * view.s;
  const k = h / 1.0;
  ctx.save();
  ctx.strokeStyle = 'rgba(250,204,21,.95)'; ctx.fillStyle = 'rgba(250,204,21,.95)';
  ctx.lineWidth = Math.max(2, h * 0.02); ctx.lineCap = 'round';
  const x = base.x, y0 = base.y;
  // 站姿人形：頭、軀幹、手、腳
  const hipY = y0 - 0.5 * k, shY = y0 - 0.8 * k, headR = 0.065 * k;
  ctx.beginPath();
  ctx.moveTo(x - 0.1 * k, y0); ctx.lineTo(x, hipY); ctx.lineTo(x + 0.1 * k, y0);
  ctx.moveTo(x, hipY); ctx.lineTo(x, shY);
  ctx.moveTo(x - 0.2 * k, shY + 0.35 * k); ctx.lineTo(x, shY); ctx.lineTo(x + 0.2 * k, shY + 0.35 * k);
  ctx.stroke();
  circle(ctx, x, shY - 0.03 * k - headR, headR); ctx.stroke();
  // 比例尺
  const bx = x + 0.3 * k;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(bx, y0); ctx.lineTo(bx, y0 - h);
  ctx.moveTo(bx - 5, y0); ctx.lineTo(bx + 5, y0); ctx.moveTo(bx - 5, y0 - h); ctx.lineTo(bx + 5, y0 - h);
  ctx.stroke();
  ctx.font = '700 12px -apple-system, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  outlinedText(ctx, '身高參考', bx + 8, y0 - h / 2, '#fde68a');
  ctx.restore();
}

function drawLoupe(ctx, image, holds, view, f, dpr) {
  const R = 58, zoom = 3;
  let c = { x: f.x, y: f.y - 100 };
  if (c.y - R < 4) c = { x: f.x, y: f.y + 100 };
  const ip = view.toImage(f);
  const s2 = view.s * zoom;
  ctx.save();
  circle(ctx, c.x, c.y, R); ctx.clip();
  ctx.fillStyle = '#000'; ctx.fillRect(c.x - R, c.y - R, R * 2, R * 2);
  ctx.setTransform(dpr * s2, 0, 0, dpr * s2, dpr * (c.x - ip.x * s2), dpr * (c.y - ip.y * s2));
  ctx.drawImage(image.canvas, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const h of holds) {
    const p = { x: c.x + (h.x - ip.x) * s2, y: c.y + (h.y - ip.y) * s2 };
    if (Math.hypot(p.x - c.x, p.y - c.y) > R + h.r * s2) continue;
    circle(ctx, p.x, p.y, Math.max(h.r * s2, 7));
    ctx.lineWidth = 2; ctx.strokeStyle = ROLE_COLORS[h.role]; ctx.stroke();
  }
  ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(c.x - 12, c.y); ctx.lineTo(c.x + 12, c.y); ctx.moveTo(c.x, c.y - 12); ctx.lineTo(c.x, c.y + 12); ctx.stroke();
  ctx.restore();
  circle(ctx, c.x, c.y, R); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
}

/**
 * @param ui { dpr, holds, H, loupe, showScale }
 */
export function draw(ctx, st, view, ui) {
  const { dpr } = ui;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, view.cw, view.ch);
  if (!st.image) return;

  ctx.save();
  ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.tx, dpr * view.ty);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(st.image.canvas, 0, 0);
  ctx.restore();

  const plan = st.plan;
  const step = plan && plan.steps.length ? plan.steps[Math.min(st.currentStep, plan.steps.length - 1)] : null;
  const figure = st.showFigure && step;

  drawHolds(ctx, ui.holds, view, figure && st.mode === 'view');
  if (plan && !plan.stale) drawProblems(ctx, plan, view);
  if (figure) drawFigure(ctx, step, plan.H || ui.H, plan.level, view, plan.stale ? 0.4 : 1);
  drawGround(ctx, st.image, ui.G, view, ui.showScale || ui.showGround);
  if (ui.showScale) drawScale(ctx, st.image, ui.H, ui.G, view);
  if (ui.loupe) drawLoupe(ctx, st.image, ui.holds, view, ui.loupe, dpr);
}
