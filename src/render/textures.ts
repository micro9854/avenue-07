import { CanvasTexture, ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, SRGBColorSpace, UnsignedByteType } from 'three';

function tileNoise(size: number, cells: number, seed: number): Float32Array {
  const g = new Float32Array(cells * cells);
  let s = seed;
  for (let i = 0; i < g.length; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    g[i] = s / 4294967296;
  }
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
      const x1 = (x0 + 1) % cells, y1 = (y0 + 1) % cells;
      const a = g[y0 * cells + x0], b = g[y0 * cells + x1], c = g[y1 * cells + x0], d = g[y1 * cells + x1];
      out[y * size + x] = (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
    }
  }
  return out;
}

/** Tiling asphalt data: RG = normal xz, B = puddle field, A = grain. */
export function asphaltTexture(): DataTexture {
  const n = 256;
  const a = tileNoise(n, 32, 11), b = tileNoise(n, 64, 23), c = tileNoise(n, 128, 37);
  const p1 = tileNoise(n, 5, 51), p2 = tileNoise(n, 13, 67);
  const h = new Float32Array(n * n);
  for (let i = 0; i < h.length; i++) h[i] = a[i] * 0.5 + b[i] * 0.32 + c[i] * 0.18;
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)];
    const dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x];
    d[i * 4] = Math.max(0, Math.min(255, 127.5 + dx * 620));
    d[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 + dy * 620));
    d[i * 4 + 2] = (p1[i] * 0.68 + p2[i] * 0.32) * 255;
    d[i * 4 + 3] = (b[i] * 0.45 + c[i] * 0.55) * 255;
  }
  const t = new DataTexture(d, n, n, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const FONT = '"Space Grotesk Variable", "Yu Gothic", "Meiryo", "Segoe UI", sans-serif';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finish(c: HTMLCanvasElement, aniso = 4): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = aniso;
  return t;
}

/** 8 x 2 atlas of vertical signs, all drawn at startup. */
export const SIGN_CELLS = 16;
export function signAtlas(): CanvasTexture {
  const cw = 128, ch = 512;
  const [c, g] = canvas(cw * 8, ch * 2);
  const signs: [string, string, string][] = [
    ['#fff1d8', '#2a1c10', 'ホテル'], ['#ffb347', '#3a1500', '酒場'], ['#f6f3ea', '#b3201a', 'NOVA'], ['#ff3b2e', '#fff0e6', '薬局'],
    ['#0c2a30', '#7ff0ff', '電脳街'], ['#ffe2b0', '#1d2a33', 'KOBA'], ['#1b0f0a', '#ffb04a', 'ラーメン'], ['#f2fbff', '#0c4a5c', 'CLINIC'],
    ['#ff8a3c', '#2b0d00', '麺'], ['#fdf6e8', '#3b3b3b', '24H'], ['#2b0806', '#ff5a48', '映画館'], ['#c9f4ff', '#0a2d3a', '海'],
    ['#ffd27a', '#402000', 'BAR'], ['#101418', '#f8e6c4', '本屋'], ['#fff7ea', '#d4551c', '駅前'], ['#ffc16b', '#1c1208', 'ORBIT'],
  ];
  signs.forEach(([bg, fg, text], i) => {
    const x = (i % 8) * cw, y = Math.floor(i / 8) * ch;
    const grad = g.createLinearGradient(0, y, 0, y + ch);
    grad.addColorStop(0, bg);
    grad.addColorStop(1, bg);
    g.fillStyle = grad;
    g.fillRect(x, y, cw, ch);
    g.strokeStyle = fg;
    g.globalAlpha = 0.55;
    g.lineWidth = 4;
    g.strokeRect(x + 9, y + 9, cw - 18, ch - 18);
    g.globalAlpha = 1;
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const chars = [...text];
    const size = Math.min(92, (ch - 110) / chars.length);
    g.font = `700 ${size}px ${FONT}`;
    const top = y + (ch - size * chars.length) / 2 - 14;
    chars.forEach((q, k) => g.fillText(q, x + cw / 2, top + size * (k + 0.5), cw - 30));
    g.globalAlpha = 0.7;
    for (let k = 0; k < 3; k++) g.fillRect(x + 34, y + ch - 48 + k * 9, 60 - k * 14, 4);
    g.globalAlpha = 1;
  });
  return finish(c);
}

/** Livery sheet. Left half: "07" haunch panel. Right half: door roundel + plate. */
export function liveryTexture(): CanvasTexture {
  const [c, g] = canvas(512, 256);
  g.clearRect(0, 0, 512, 256);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#14161a';
  g.font = `800 190px ${FONT}`;
  g.fillText('07', 122, 120, 226);
  g.fillRect(18, 222, 208, 8);
  g.fillStyle = '#14161a';
  g.beginPath();
  g.arc(346, 90, 84, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f4f1e6';
  g.font = `800 112px ${FONT}`;
  g.fillText('07', 346, 96);
  g.fillStyle = '#c9ced2';
  g.fillRect(266, 192, 180, 56);
  g.fillStyle = '#15181b';
  g.font = `700 42px ${FONT}`;
  g.fillText('AV·07', 356, 222);
  return finish(c, 8);
}
