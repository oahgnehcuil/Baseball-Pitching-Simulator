import { sampleAt, timeAtY } from './analysis';
import type { Trajectory } from './types';
import { FT } from './units';
import { Vec3, dist, norm, sub } from './vec3';

export interface SeparationSeries {
  t: number[];
  d: number[]; // 球心距離 m（同一時間）
}

/** 兩球同時出手、同一時間的球心間距（三維） */
export function separationVsTime(a: Trajectory, b: Trajectory, step = 0.005): SeparationSeries {
  const T = Math.min(a.tFlight, b.tFlight);
  const t: number[] = [];
  const d: number[] = [];
  for (let x = 0; x <= T + 1e-9; x += step) {
    t.push(x);
    d.push(dist(sampleAt(a, x).p, sampleAt(b, x).p));
  }
  return { t, d };
}

export interface SeparationByY {
  /** 距平面的 y 距離（m）：y − yPlane */
  dist: number[];
  /** 在同一 y 平面上，兩球球心於 (x,z) 的間距 m */
  d: number[];
  dx: number[];
  dz: number[];
  tA: number[];
  tB: number[];
}

/** 在相同「距離」（y 平面）上比較兩條路徑：打者看到的是球在空間中的位置，而非同一時間 */
export function separationVsDistance(a: Trajectory, b: Trajectory, step = 0.25 * FT): SeparationByY {
  const yTop = Math.min(a.samples[0].p[1], b.samples[0].p[1]);
  const yBot = Math.max(a.yPlane, b.yPlane);
  const out: SeparationByY = { dist: [], d: [], dx: [], dz: [], tA: [], tB: [] };
  for (let y = yTop; y >= yBot - 1e-9; y -= step) {
    const ta = timeAtY(a, y);
    const tb = timeAtY(b, y);
    if (ta == null || tb == null) continue;
    const pa = sampleAt(a, ta).p;
    const pb = sampleAt(b, tb).p;
    out.dist.push(y - yBot);
    out.dx.push(pb[0] - pa[0]);
    out.dz.push(pb[2] - pa[2]);
    out.d.push(Math.hypot(pb[0] - pa[0], pb[2] - pa[2]));
    out.tA.push(ta);
    out.tB.push(tb);
  }
  return out;
}

export interface TunnelResult {
  /** 兩球路徑最後一次仍在門檻內的位置，距平面的距離（m）；若出手點就已分開則為 null */
  tunnelDistance: number | null;
  tunnelTimeA: number | null;
  tunnelTimeB: number | null;
  /** 進壘時（同一平面）間距 m */
  plateSeparation: number;
  /** 決策點（距平面 decisionDist）的間距 m 與各自剩餘時間 */
  decisionSeparation: number | null;
  decisionTimeLeftA: number | null;
  decisionTimeLeftB: number | null;
  releaseSeparation: number; // 出手點三維距離 m
  releaseDx: number;
  releaseDz: number;
  releaseDy: number;
  series: SeparationByY;
}

export function analyzeTunnel(a: Trajectory, b: Trajectory, thresholdM: number, decisionDistM: number): TunnelResult {
  const s = separationVsDistance(a, b, 0.1 * FT);
  let idx = -1; // 從出手向本壘掃描，最後一個仍在門檻內的連續點
  for (let i = 0; i < s.d.length; i++) {
    if (s.d[i] <= thresholdM) idx = i; else break;
  }
  const pa0 = a.samples[0].p;
  const pb0 = b.samples[0].p;
  const decision = (() => {
    let best = -1;
    let bd = Infinity;
    s.dist.forEach((dd, i) => { const e = Math.abs(dd - decisionDistM); if (e < bd) { bd = e; best = i; } });
    return best;
  })();
  const aEnd = a.tFlight;
  const bEnd = b.tFlight;
  return {
    tunnelDistance: idx >= 0 ? s.dist[idx] : null,
    tunnelTimeA: idx >= 0 ? s.tA[idx] : null,
    tunnelTimeB: idx >= 0 ? s.tB[idx] : null,
    plateSeparation: s.d.length ? s.d[s.d.length - 1] : NaN,
    decisionSeparation: decision >= 0 ? s.d[decision] : null,
    decisionTimeLeftA: decision >= 0 ? aEnd - s.tA[decision] : null,
    decisionTimeLeftB: decision >= 0 ? bEnd - s.tB[decision] : null,
    releaseSeparation: dist(pa0, pb0),
    releaseDx: pb0[0] - pa0[0],
    releaseDy: pb0[1] - pa0[1],
    releaseDz: pb0[2] - pa0[2],
    series: s,
  };
}

export { norm, sub };
export type { Vec3 };
