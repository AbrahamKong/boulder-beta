// 由「身高（圖片像素）」推算各部位長度與可及範圍。
// 所有比例都是經驗值，方便日後微調。
export function bodyDims(H) {
  return {
    H,
    armLen: 0.42 * H,          // 肩膀到手
    legLen: 0.48 * H,          // 髖部到腳
    torso: 0.30 * H,           // 髖部到肩膀中心
    shoulderW: 0.20 * H,
    hipW: 0.12 * H,
    headR: 0.065 * H,
    handSpan: 0.95 * H,        // 兩手之間最大距離
    handMove: 0.80 * H,        // 一隻手單次移動的最大距離
    footMove: 0.60 * H,        // 一隻腳單次移動的最大距離
    maxStretch: 1.15 * H,      // 最高的手到腳的最大距離
    footMinBelowHigh: 0.35 * H, // 腳至少要在最高的手下方這麼多
    footSpan: 0.85 * H,        // 兩腳之間最大距離
  };
}

export const LIMBS = ['LH', 'RH', 'LF', 'RF'];
export const LIMB_NAMES = { LH: '左手', RH: '右手', LF: '左腳', RF: '右腳' };
export const LIMB_COLORS = { LH: '#3b82f6', RH: '#ef4444', LF: '#a855f7', RF: '#f97316' };
