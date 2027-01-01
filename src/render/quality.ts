import type { WebGLRenderer } from 'three';

export type Tier = 'low' | 'medium' | 'high';
export type TierChoice = Tier | 'auto';

export interface QualitySpec {
  tier: Tier;
  /** Upper bound on device pixel ratio. */
  dpr: number;
  /** Mirror render size relative to the frame. 0 = analytic box projection. */
  reflScale: number;
  /** Mirror samples per road pixel. */
  taps: number;
  ripples: boolean;
  /** Bloom mip levels. 0 renders straight to the canvas with no post chain. */
  bloom: number;
  msaa: number;
  rain: number;
  splashes: number;
  mist: number;
  /** Strength of the cheap light streak decals. */
  streaks: number;
}

export const QUALITY: Record<Tier, QualitySpec> = {
  low: { tier: 'low', dpr: 1, reflScale: 0, taps: 0, ripples: false, bloom: 0, msaa: 0, rain: 500, splashes: 0, mist: 0, streaks: 1 },
  medium: { tier: 'medium', dpr: 1.25, reflScale: 0.4, taps: 6, ripples: false, bloom: 3, msaa: 2, rain: 1300, splashes: 160, mist: 5, streaks: 0.45 },
  high: { tier: 'high', dpr: 1.5, reflScale: 0.5, taps: 9, ripples: true, bloom: 4, msaa: 4, rain: 2600, splashes: 420, mist: 9, streaks: 0.4 },
};

export interface Hardware { gpu: string; webgpu: boolean; tier: Tier }

/** Startup guess from the GPU name, core count and form factor. */
export function detectHardware(renderer: WebGLRenderer): Hardware {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const cores = navigator.hardwareConcurrency || 4;
  const mobile = matchMedia('(pointer: coarse)').matches;
  let tier: Tier = 'medium';
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) tier = 'low';
  else if (/RTX|RX\s?[5-9]\d{3}|GTX\s?(16|10[678])|Arc.*[AB]\d{3}|Apple M\d/i.test(gpu)) tier = 'high';
  else if (/HD Graphics|UHD|GT\s?\d{3}\b|Mali|Adreno [1-5]|PowerVR|Radeon\(TM\) Graphics|Vega [3-8]\b/i.test(gpu)) tier = 'low';
  if (cores <= 2) tier = 'low';
  else if (mobile && tier === 'high') tier = 'medium';
  return { gpu, webgpu: 'gpu' in navigator, tier };
}
