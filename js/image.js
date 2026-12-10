// 讀取照片：校正方向、縮圖、產生分析用的小圖與 Lab 色彩資料。
import { buildLab } from './detect.js';

const DISPLAY_MAX = 2048;   // 顯示圖最長邊（避免 iOS canvas 記憶體上限）
const ANALYSIS_PIXELS = 1.2e6; // 顏色分析用小圖的像素上限（小岩點才不會只剩 2～3 像素）

export class UserError extends Error {}

const OK_TYPES = /^image\/(jpeg|png|webp)$/;
const OK_EXT = /\.(jpe?g|png|webp)$/i;

function decode(file) {
  // <img> 解碼在現代瀏覽器會自動套用 EXIF 方向
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new UserError('無法讀取這張圖片，請改用 JPG、PNG 或 WebP。')); };
    img.src = url;
  });
}

function scaled(src, sw, sh, max) {
  const k = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k));
  c.height = Math.max(1, Math.round(sh * k));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export async function loadImageFile(file) {
  if (!file) throw new UserError('沒有選到檔案。');
  if (!OK_TYPES.test(file.type) && !OK_EXT.test(file.name)) {
    throw new UserError(`不支援的格式（${file.type || file.name}），請用 JPG、PNG 或 WebP。`);
  }
  const img = await decode(file);
  if (!img.naturalWidth || !img.naturalHeight) throw new UserError('圖片尺寸是 0，可能檔案已損毀。');

  const canvas = scaled(img, img.naturalWidth, img.naturalHeight, DISPLAY_MAX);
  const k = Math.min(1, Math.sqrt(ANALYSIS_PIXELS / (canvas.width * canvas.height)));
  const small = scaled(canvas, canvas.width, canvas.height, Math.max(canvas.width, canvas.height) * k);
  const data = small.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, small.width, small.height);

  return {
    canvas,
    width: canvas.width,
    height: canvas.height,
    name: file.name,
    analysis: {
      width: small.width,
      height: small.height,
      scale: small.width / canvas.width, // 顯示座標 × scale = 分析座標
      lab: buildLab(data),
    },
  };
}
