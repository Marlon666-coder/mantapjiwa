export type QualityLevel = 'low' | 'medium' | 'high';
export type QualitySetting = QualityLevel | 'auto';

export interface QualityPreset {
  level: QualityLevel;
  maxPixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  antialias: boolean;
  bloom: boolean;
  /** Fraction of seats filled with instanced spectators. */
  crowd: number;
  playerDetail: 0 | 1 | 2;
  playerTexture: 256 | 512;
  particles: boolean;
  anisotropy: number;
  /** Update far players' animation every N frames. */
  farAnimEvery: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: {
    level: 'low',
    maxPixelRatio: 1,
    shadows: false,
    shadowMapSize: 512,
    antialias: false,
    bloom: false,
    crowd: 0.16,
    playerDetail: 0,
    playerTexture: 256,
    particles: false,
    anisotropy: 1,
    farAnimEvery: 2,
  },
  medium: {
    level: 'medium',
    maxPixelRatio: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    antialias: true,
    bloom: false,
    crowd: 0.38,
    playerDetail: 1,
    playerTexture: 256,
    particles: true,
    anisotropy: 4,
    farAnimEvery: 1,
  },
  high: {
    level: 'high',
    maxPixelRatio: 2,
    shadows: true,
    shadowMapSize: 2048,
    antialias: true,
    bloom: true,
    crowd: 0.72,
    playerDetail: 2,
    playerTexture: 512,
    particles: true,
    anisotropy: 8,
    farAnimEvery: 1,
  },
};

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (coarse && Math.min(screen.width, screen.height) < 900);
}

/** Heuristic starting quality. The runtime FPS monitor adjusts further. */
export function detectQuality(gl?: WebGL2RenderingContext | null): QualityLevel {
  const mobile = isMobileDevice();
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const cores = navigator.hardwareConcurrency ?? 4;
  let gpu = '';
  if (gl) {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) gpu = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
  }
  const weakGpu = /Mali-4|Mali-T|Adreno \(TM\) [3-5]\d\d|PowerVR|SwiftShader|llvmpipe|Intel\(R\) HD Graphics [2-5]/i.test(gpu);
  if (weakGpu || mem <= 2 || cores <= 2) return 'low';
  if (mobile) return mem >= 6 && cores >= 8 ? 'medium' : 'low';
  if (/Intel/i.test(gpu) && !/Iris|Arc/i.test(gpu)) return 'medium';
  return 'high';
}
