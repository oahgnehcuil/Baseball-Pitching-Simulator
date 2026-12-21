import { REFERENCE_EXTENSION, RUBBER_TO_APEX, PLATE_HALF_WIDTH } from './constants';
import { simulate, spinlessParams } from './engine';
import type { PitchParams, Sample, Settings, Trajectory } from './types';
import { DEG, FT, IN, MPH } from './units';
import { Vec3, norm } from './vec3';

/** 以 Hermite（位置）/線性（其餘）插值取得任意時間的狀態 */
export function sampleAt(tr: Trajectory, t: number): Sample {
  const s = tr.samples;
  if (t <= s[0].t) return s[0];
  if (t >= s[s.length - 1].t) return s[s.length - 1];
  let lo = 0;
  let hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid].t <= t) lo = mid; else hi = mid;
  }
  const a = s[lo];
  const b = s[hi];
  const h = b.t - a.t;
  const u = (t - a.t) / h;
  const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
  const h10 = u ** 3 - 2 * u ** 2 + u;
  const h01 = -2 * u ** 3 + 3 * u ** 2;
  const h11 = u ** 3 - u ** 2;
  const lerp3 = (x: Vec3, y: Vec3): Vec3 => [x[0] + (y[0] - x[0]) * u, x[1] + (y[1] - x[1]) * u, x[2] + (y[2] - x[2]) * u];
  const p: Vec3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) p[i] = h00 * a.p[i] + h10 * h * a.v[i] + h01 * b.p[i] + h11 * h * b.v[i];
  return {
    t, p, v: lerp3(a.v, b.v), a: lerp3(a.a, b.a), aG: lerp3(a.aG, b.aG), aD: lerp3(a.aD, b.aD),
    aM: lerp3(a.aM, b.aM), aS: lerp3(a.aS, b.aS), aK: lerp3(a.aK, b.aK),
    w: a.w + (b.w - a.w) * u, phase: a.phase + (b.phase - a.phase) * u,
  };
}

/** 球心抵達 y = yq 時的時間（取樣區間內；超出則回傳 null）。y 隨時間單調遞減。 */
export function timeAtY(tr: Trajectory, yq: number): number | null {
  const s = tr.samples;
  if (yq > s[0].p[1] || yq < s[s.length - 1].p[1] - 1e-9) return null;
  let lo = 0;
  let hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid].p[1] >= yq) lo = mid; else hi = mid;
  }
  let t0 = s[lo].t;
  let t1 = s[hi].t;
  for (let i = 0; i < 40; i++) {
    const tm = 0.5 * (t0 + t1);
    if (sampleAt(tr, tm).p[1] >= yq) t0 = tm; else t1 = tm;
  }
  return 0.5 * (t0 + t1);
}

export const stateAtY = (tr: Trajectory, yq: number): Sample | null => {
  const t = timeAtY(tr, yq);
  return t == null ? null : sampleAt(tr, t);
};

export interface ZoneInfo {
  inZone: boolean; // 球任一部分觸及好球帶（Statcast 判定）
  centerInside: boolean; // 球心在好球帶內
  zone: number; // 1–9 好球帶九宮格（捕手視角由左上起）；11–14 為帶外（11 左上、12 右上、13 左下、14 右下）
  label: string;
}

export function classifyZone(x: number, z: number, set: Pick<Settings, 'szTop' | 'szBot'>, ballRadius: number): ZoneInfo {
  const hw = PLATE_HALF_WIDTH;
  const centerInside = Math.abs(x) <= hw && z >= set.szBot && z <= set.szTop;
  const inZone = Math.abs(x) <= hw + ballRadius && z >= set.szBot - ballRadius && z <= set.szTop + ballRadius;
  let zone: number;
  if (centerInside) {
    const col = Math.min(2, Math.floor(((x + hw) / (2 * hw)) * 3));
    const row = Math.min(2, Math.floor(((set.szTop - z) / (set.szTop - set.szBot)) * 3));
    zone = row * 3 + col + 1;
  } else {
    const midZ = (set.szTop + set.szBot) / 2;
    zone = z >= midZ ? (x < 0 ? 11 : 12) : x < 0 ? 13 : 14;
  }
  const where = centerInside ? '好球帶內' : inZone ? '邊緣（球擦邊，判好球）' : '好球帶外';
  return { inZone, centerInside, zone, label: `區域 ${zone} · ${where}` };
}

export interface PitchMetrics {
  releaseSpeed: number; // m/s
  plateSpeed: number;
  velocityLoss: number;
  effectiveSpeed: number;
  flightTime: number;
  reactionTime: number;
  hb: number; // m；捕手視角，+x（一壘側）為正；有旋轉 − 無旋轉，於同一平面比較
  ivb: number; // m；有旋轉 − 無旋轉（排除重力與阻力）
  hbArmSide: number; // m；朝投球手側為正
  totalDrop: number; // m；自初速直線路徑下墜（含重力）
  heightDrop: number; // m；出手高度 − 進壘高度
  vaa: number; // 度（負 = 向下）
  haa: number; // 度（正 = 朝 +x）
  plateX: number;
  plateZ: number;
  zone: ZoneInfo;
  rotations: number;
  releasePos: Vec3;
  distance: number; // 出手點到平面的 y 距離 m
  spinless: { x: number; z: number };
  straight: { x: number; z: number };
  plateVel: Vec3;
  spinInfo: { efficiency: number; gyroAngle: number };
}

/**
 * 由已積分完成的軌跡計算分析指標。
 * 所有位移（plateX/Z、HB、IVB）都使用同一個本壘參考平面 y = tr.yPlane。
 */
export function analyze(p: PitchParams, tr: Trajectory, set: Settings, spinless?: Trajectory): PitchMetrics {
  const first = tr.samples[0];
  const last = tr.samples[tr.samples.length - 1];
  const sl = spinless ?? simulate(spinlessParams(p), { dt: set.dt, yPlane: tr.yPlane });
  const slEnd = sl.samples[sl.samples.length - 1];
  const releaseSpeed = norm(first.v);
  const plateSpeed = norm(last.v);
  const tl = (tr.yPlane - first.p[1]) / first.v[1];
  const sx: Vec3 = [first.p[0] + first.v[0] * tl, tr.yPlane, first.p[2] + first.v[2] * tl];
  const dy = first.p[1] - tr.yPlane;
  const refExt = REFERENCE_EXTENSION;
  const dRef = RUBBER_TO_APEX - refExt - tr.yPlane;
  const effectiveSpeed = releaseSpeed * (dRef / dy);
  const out = p.hand === 'R' ? -1 : 1; // 投球手側的 x 方向
  const hb = last.p[0] - slEnd.p[0];
  const ivb = last.p[2] - slEnd.p[2];
  const ballR = p.adv.diameter / 2;
  return {
    releaseSpeed, plateSpeed,
    velocityLoss: releaseSpeed - plateSpeed,
    effectiveSpeed,
    flightTime: tr.tFlight,
    reactionTime: Math.max(0, tr.tFlight - set.swingDuration),
    hb, ivb, hbArmSide: hb * out,
    totalDrop: sx[2] - last.p[2],
    heightDrop: first.p[2] - last.p[2],
    vaa: Math.atan2(last.v[2], -last.v[1]) / DEG,
    haa: Math.atan2(last.v[0], -last.v[1]) / DEG,
    plateX: last.p[0], plateZ: last.p[2],
    zone: classifyZone(last.p[0], last.p[2], set, ballR),
    rotations: last.phase / (2 * Math.PI),
    releasePos: first.p,
    distance: dy,
    spinless: { x: slEnd.p[0], z: slEnd.p[2] },
    straight: { x: sx[0], z: sx[2] },
    plateVel: last.v,
    spinInfo: { efficiency: Math.cos(p.gyroAngle * DEG), gyroAngle: p.gyroAngle },
  };
}

export const fmt = {
  mph: (v: number, d = 1) => (v / MPH).toFixed(d),
  ft: (v: number, d = 2) => (v / FT).toFixed(d),
  inch: (v: number, d = 1) => (v / IN).toFixed(d),
};
