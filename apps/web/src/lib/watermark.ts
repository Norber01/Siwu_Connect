/**
 * Downloads: photos get a small "Siwu Connect" stamp (logo + name) in the bottom-right corner, drawn on the
 * phone with a canvas. Videos are saved as they are (stamping a video would mean re-encoding it on the phone).
 */

const LOGO = '/icon-192.png';
const MAX_SIDE = 2560;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load the image'));
    img.src = url;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draws the stamp on a canvas that already holds the photo. */
export function drawStamp(ctx: CanvasRenderingContext2D, w: number, h: number, logo: CanvasImageSource | null) {
  const size = Math.round(Math.min(Math.max(Math.min(w, h) * 0.05, 26), 72)); // pill height
  const pad = Math.round(size * 0.18);
  const font = Math.round(size * 0.44);
  ctx.save();
  ctx.font = `700 ${font}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const label = 'Siwu Connect';
  const textW = ctx.measureText(label).width;
  const logoSize = logo ? size - pad * 2 : 0;
  const pillW = Math.round(pad + logoSize + (logo ? pad * 1.2 : pad) + textW + pad * 1.6);
  const margin = Math.round(size * 0.4);
  const x = w - pillW - margin;
  const y = h - size - margin;
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = size * 0.2;
  ctx.fillStyle = 'rgba(15, 47, 65, 0.62)';
  roundRect(ctx, x, y, pillW, size, size / 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  if (logo) {
    ctx.fillStyle = '#fff';
    roundRect(ctx, x + pad, y + pad, logoSize, logoSize, logoSize * 0.28);
    ctx.fill();
    ctx.save();
    roundRect(ctx, x + pad, y + pad, logoSize, logoSize, logoSize * 0.28);
    ctx.clip();
    ctx.drawImage(logo, x + pad, y + pad, logoSize, logoSize);
    ctx.restore();
  }
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + pad + logoSize + (logo ? pad * 1.2 : pad), y + size / 2 + font * 0.04);
  ctx.restore();
}

/** The photo at `url` with the stamp, as a JPEG. */
export async function stampedPhoto(url: string): Promise<Blob> {
  const [img, logo] = await Promise.all([loadImage(url), loadImage(LOGO).catch(() => null)]);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  drawStamp(ctx, w, h, logo);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the photo'))), 'image/jpeg', 0.92));
}
