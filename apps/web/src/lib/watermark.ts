/**
 * Downloads: photos get a small "Siwu Connect" stamp (logo + name) in the bottom-right corner, drawn on the
 * phone with a canvas. The copy shown in the app stays clean. Videos are saved as they are (stamping a video would mean re-encoding it on the phone).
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

/** The photo at `url` (a same-origin or blob: URL) with the stamp, as a JPEG. */
export async function stampedPhoto(url: string): Promise<Blob> {
  const [img, logo] = await Promise.all([loadImage(url), loadImage(LOGO).catch(() => null)]);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // transparent parts of a photo come out white, not black
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  drawStamp(ctx, w, h, logo);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the photo'))), 'image/jpeg', 0.92));
}

/** Reads a photo or video from the server. A separate address, so the phone's cached copy (read without permission
 * for the app to look inside it) is not reused. */
async function fetchMedia(url: string): Promise<Blob> {
  const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}dl=1`, { mode: 'cors', cache: 'no-store' });
  if (!res.ok) throw new Error('Could not download it. Please try again.');
  return res.blob();
}

/** Saves a file to the phone (Downloads), or offers to share it where downloads are not possible. */
export async function saveBlob(blob: Blob, name: string): Promise<void> {
  const href = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  }
}

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');

/** Downloads a photo with the Siwu Connect stamp. */
export async function downloadPhoto(url: string, fallback?: string): Promise<void> {
  const blob = await fetchMedia(url).catch((e) => (fallback ? fetchMedia(fallback) : Promise.reject(e)));
  const src = URL.createObjectURL(blob);
  try {
    await saveBlob(await stampedPhoto(src), `siwu-connect-${stamp()}.jpg`);
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** Downloads a video as it is. */
export async function downloadVideo(url: string): Promise<void> {
  const blob = await fetchMedia(url);
  const ext = /\.(mp4|mov|webm)(\?|$)/.exec(url)?.[1] ?? (blob.type.includes('webm') ? 'webm' : 'mp4');
  await saveBlob(blob, `siwu-connect-${stamp()}.${ext}`);
}
