// 由「身高（圖片像素）」與攀爬程度推算各部位長度與可及範圍。
// 所有比例都是經驗值，方便日後微調。

// 程度：決定一步能伸多遠、腳能抬多高、允不允許交叉手腳
export const LEVELS = {
  beginner: {
    label: '初學',
    handSpan: 0.80,        // 兩手之間最大距離
    handMove: 0.65,        // 一隻手單次移動的最大距離（靜態伸手，不跳）
    footMove: 0.45,        // 一隻腳單次移動的最大距離
    footUp: 0.40,          // 一隻腳單次最多往上抬多少
    footMinBelowHigh: 0.65, // 腳至少要在最高的手下方這麼多（約髖部高度，不做高抬腿）
    footMinBelowLow: 0.25,  // 腳至少要在較低的手下方這麼多
    maxStretch: 1.05,      // 最高的手到最低的腳的最大垂直距離
    footSpan: 0.70,        // 兩腳之間最大距離
    footSpanY: 0.35,       // 兩腳之間最大高低差（一腳彎、一腳伸直）
    footSide: 0.55,        // 腳與雙手中心的最大水平偏移
    allowCross: false,     // 不交叉手、不交叉腳
    flagCost: 2.0,
    allowDoubleSmear: false, // 不做雙腳懸空（只靠手臂）
    maxTilt: 15,           // 軀幹最大傾斜角（度）
  },
  intermediate: {
    label: '中階',
    handSpan: 0.90,
    handMove: 0.75,
    footMove: 0.55,
    footUp: 0.50,
    footMinBelowHigh: 0.58,
    footMinBelowLow: 0.25,
    maxStretch: 1.05,
    footSpan: 0.80,
    footSpanY: 0.40,
    footSide: 0.65,
    allowCross: true,      // 允許交叉，但成本高
    flagCost: 1.0,
    allowDoubleSmear: true,
    maxTilt: 22,
  },
};

export function bodyDims(H, level = 'beginner') {
  const L = LEVELS[level] || LEVELS.beginner;
  return {
    H,
    level,
    armLen: 0.42 * H,          // 肩膀到手
    legLen: 0.48 * H,          // 髖部到腳
    torso: 0.30 * H,           // 髖部到肩膀中心
    shoulderW: 0.20 * H,
    hipW: 0.12 * H,
    headR: 0.065 * H,
    maxTilt: L.maxTilt,
    handSpan: L.handSpan * H,
    handMove: L.handMove * H,
    footMove: L.footMove * H,
    footUp: L.footUp * H,
    footMinBelowHigh: L.footMinBelowHigh * H,
    footMinBelowLow: L.footMinBelowLow * H,
    maxStretch: L.maxStretch * H,
    footSpan: L.footSpan * H,
    footSide: L.footSide * H,
    allowCross: L.allowCross,
    flagCost: L.flagCost,
    allowDoubleSmear: L.allowDoubleSmear,
    standReach: 1.20 * H,      // 站在地上時，手最高能搆到的高度
    groundStep: L.footSpanY * H, // 從地面最高能踩上多高的點
    groundMinHand: 0.75 * H,   // 站地面時，兩手都要至少在地面上方這麼高（否則手肘折太緊）
    footSpanY: L.footSpanY * H,
  };
}

export const LIMBS = ['LH', 'RH', 'LF', 'RF'];
export const LIMB_NAMES = { LH: '左手', RH: '右手', LF: '左腳', RF: '右腳' };
export const LIMB_COLORS = { LH: '#3b82f6', RH: '#ef4444', LF: '#a855f7', RF: '#f97316' };
