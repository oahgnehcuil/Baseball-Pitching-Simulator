import { sampleAt, timeAtY } from './analysis';
import { releaseY } from './release';
import { syncRelease } from './params';
import type { Hand, PitchParams, Trajectory } from './types';
import { FT, IN } from './units';
import { Vec3, cross, dot, norm, sub } from './vec3';

/**
 * Pitch Tunneling Analysis（投球共軌效應分析）。
 *
 * 所有數值都由物理引擎實際積分出的軌跡（Trajectory）計算：本檔不產生、不修改任何球路曲線，
 * 只負責「共用出手點」的參數套用，以及在兩種同步方式下比較兩條已積分的軌跡：
 *
 *  - 時間基準（time）：兩球同時出手，比較出手後「相同時間 t」的球心位置。
 *  - 距離基準（distance）：比較兩球「抵達相同縱向位置 y」時的球心位置（此時 Δy = 0，
 *    間距只剩 (x, z) 分量）。因球速不同，兩球通過同一 y 平面的時間不同（tA ≠ tB）。
 *
 * 座標系與引擎相同（Statcast）：x 向捕手右手邊、y 朝投手丘、z 向上；SI 單位。
 */

// ---------------------------------------------------------------------------
// 共用出手點
// ---------------------------------------------------------------------------

export interface SharedRelease {
  hand: Hand;
  height: number; // m
  side: number; // m（捕手視角 x；右側為正）
  extension: number; // m
}

export const releasePoint = (s: SharedRelease): Vec3 => [s.side, releaseY(s.extension), s.height];

export function sharedFromParams(p: PitchParams): SharedRelease {
  return { hand: p.hand, height: p.releaseHeight, side: p.releaseSide, extension: p.extension };
}

/**
 * 把共用出手點套用到單顆球。出手點改為「手動」模式（不再由 Arm Angle 推算），
 * Arm Angle 由幾何反推（僅供顯示）。球速、轉速、旋轉軸、陀螺角、出手角度等其餘參數完全不動：
 * 相同出手點不代表相同初始投射角度。
 */
export function applyShared(p: PitchParams, s: SharedRelease): PitchParams {
  return syncRelease({
    ...p, hand: s.hand, releaseHeight: s.height, releaseSide: s.side, extension: s.extension, armMode: 'manual',
  });
}

// ---------------------------------------------------------------------------
// 打者視角
// ---------------------------------------------------------------------------

export interface EyeSpec {
  /** 眼睛離本壘板中線的側向距離（m），打者站位一側 */
  offset: number;
  /** 眼睛高度 m */
  height: number;
  /** 眼睛的 y 座標 m（本壘板附近） */
  y: number;
}

export const DEFAULT_EYE: EyeSpec = { offset: 0.7, height: 1.65, y: 0.22 };

/** 右打者站在捕手視角的左側（x < 0，三壘側），左打者在右側 */
export function eyePosition(batterHand: Hand, eye: EyeSpec = DEFAULT_EYE): Vec3 {
  return [(batterHand === 'R' ? -1 : 1) * eye.offset, eye.y, eye.height];
}

/** 眼睛看兩個點之間的夾角（rad）。用 atan2(|a×b|, a·b)，小角度也穩定。 */
export function visualAngle(eye: Vec3, a: Vec3, b: Vec3): number {
  const u = sub(a, eye);
  const v = sub(b, eye);
  return Math.atan2(norm(cross(u, v)), dot(u, v));
}

/**
 * 球心相對眼睛的方位角／仰角（rad）。以「由眼睛指向投手丘 (−… +y)」為 0。
 * 方位角向 +x 為正；仰角向上為正。供打者視角圖使用。
 */
export function eyeAngles(eye: Vec3, p: Vec3): { az: number; el: number } {
  const d = sub(p, eye);
  return { az: Math.atan2(d[0], d[1]), el: Math.atan2(d[2], Math.hypot(d[0], d[1])) };
}

// ---------------------------------------------------------------------------
// 同步點與時間序列
// ---------------------------------------------------------------------------

export type CompareMode = 'time' | 'distance';

/** 兩球在某個「同步事件」下的狀態 */
export interface SyncPoint {
  mode: CompareMode;
  /** 時間基準：t（s）；距離基準：距本壘參考面的縱向距離（m） */
  coord: number;
  tA: number;
  tB: number;
  pA: Vec3;
  pB: Vec3;
  /** 球 A / B 此刻距本壘參考面的縱向距離 m（距離基準時兩者相等） */
  distA: number;
  distB: number;
  /** 球心三維間距 m（距離基準時 Δy = 0，故等於 (x,z) 間距） */
  sep: number;
  dx: number; // B − A
  dy: number;
  dz: number;
  /** 僅 (x, z) 平面上的間距 m */
  lateral: number;
  /** 眼睛看兩球的視角差 rad */
  ang: number;
}

/** 球在距離 dist（距參考面的縱向距離）處的時間；超出範圍時夾在端點 */
export function timeAtDistance(tr: Trajectory, dist: number): number {
  const y = tr.yPlane + dist;
  if (y >= tr.samples[0].p[1]) return 0;
  if (dist <= 0) return tr.tFlight;
  return timeAtY(tr, y) ?? tr.tFlight;
}

export function syncPoint(a: Trajectory, b: Trajectory, mode: CompareMode, coord: number, eye: Vec3): SyncPoint {
  let tA: number;
  let tB: number;
  if (mode === 'time') {
    tA = Math.min(coord, a.tFlight);
    tB = Math.min(coord, b.tFlight);
  } else {
    tA = timeAtDistance(a, coord);
    tB = timeAtDistance(b, coord);
  }
  const pA = sampleAt(a, tA).p;
  const pB = sampleAt(b, tB).p;
  const dx = pB[0] - pA[0];
  const dy = pB[1] - pA[1];
  const dz = pB[2] - pA[2];
  return {
    mode, coord, tA, tB, pA, pB,
    distA: pA[1] - a.yPlane, distB: pB[1] - b.yPlane,
    sep: Math.hypot(dx, dy, dz), dx, dy, dz, lateral: Math.hypot(dx, dz),
    ang: visualAngle(eye, pA, pB),
  };
}

export interface PairSeries {
  mode: CompareMode;
  /** 序列座標：時間基準 = 時間 s；距離基準 = 距本壘的距離 m（由出手點遞減到 0） */
  x: number[];
  tA: number[];
  tB: number[];
  sep: number[];
  dx: number[];
  dy: number[];
  dz: number[];
  lateral: number[];
  ang: number[];
}

/** 兩軌跡可比較的座標範圍 */
export function coordRange(a: Trajectory, b: Trajectory, mode: CompareMode): { start: number; end: number } {
  if (mode === 'time') return { start: 0, end: Math.min(a.tFlight, b.tFlight) };
  const y0 = Math.min(a.samples[0].p[1], b.samples[0].p[1]);
  return { start: y0 - a.yPlane, end: 0 };
}

export function pairSeries(a: Trajectory, b: Trajectory, mode: CompareMode, eye: Vec3, step?: number): PairSeries {
  const { start, end } = coordRange(a, b, mode);
  const h = step ?? (mode === 'time' ? 0.002 : 0.05 * FT);
  const n = Math.max(2, Math.ceil(Math.abs(end - start) / h));
  const out: PairSeries = { mode, x: [], tA: [], tB: [], sep: [], dx: [], dy: [], dz: [], lateral: [], ang: [] };
  for (let i = 0; i <= n; i++) {
    const c = start + ((end - start) * i) / n;
    const s = syncPoint(a, b, mode, c, eye);
    out.x.push(c); out.tA.push(s.tA); out.tB.push(s.tB);
    out.sep.push(s.sep); out.dx.push(s.dx); out.dy.push(s.dy); out.dz.push(s.dz); out.lateral.push(s.lateral); out.ang.push(s.ang);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 指標
// ---------------------------------------------------------------------------

export interface RatioResult {
  value: number | null;
  /** ok：正常；inf：分母 ≈ 0 但分子不為 0；undef：分子分母皆 ≈ 0 */
  status: 'ok' | 'inf' | 'undef';
}

/** Tunneling Ratio = 本壘間距 ÷ 共軌分析平面間距；分母小於 eps（預設 0.01 in）時不做除法 */
export function tunnelingRatio(plateSep: number, tunnelSep: number, eps = 0.01 * IN): RatioResult {
  if (tunnelSep < eps) return plateSep < eps ? { value: null, status: 'undef' } : { value: null, status: 'inf' };
  return { value: plateSep / tunnelSep, status: 'ok' };
}

export interface Crossing {
  threshold: number; // m
  found: boolean;
  coord: number | null;
  tA: number | null;
  tB: number | null;
  /** 發生當下，A 球距本壘的縱向距離 m */
  distA: number | null;
  distB: number | null;
}

export interface ModeMetrics {
  mode: CompareMode;
  tunnel: SyncPoint;
  plate: SyncPoint;
  tunnelSep: number;
  plateSep: number;
  postTunnelSep: number;
  /**
   * 間距成長率（平均）：(本壘間距 − 共軌平面間距) ÷ 兩個同步事件之間的跨度。
   * 時間基準：m/s；距離基準：m/m（無因次，亦即 in/in；顯示時可換成 in/ft）。
   */
  growthRate: number;
  ratio: RatioResult;
  angTunnel: number;
  angPlate: number;
  angMax: number;
  crossings: Crossing[];
}

export interface PairMetrics {
  releaseSep: number; // m：三維出手點間距（共用出手點時為 0）
  tunnelDist: number; // m：共軌分析平面距本壘參考面的縱向距離（可能已夾到合理範圍）
  flightTimeDiff: number; // s：tB − tA（有號）
  releaseSpeedDiff: number; // m/s：B − A（有號）
  plateSpeedDiff: number;
  time: ModeMetrics;
  distance: ModeMetrics;
}

export interface TunnelConfig {
  /** 共軌分析平面距本壘參考面的縱向距離 m（預設 23.8 ft，可調） */
  tunnelDist: number;
  /** 分離門檻 m（例如 1、2、3 in） */
  thresholds: number[];
  eye: Vec3;
}

export const DEFAULT_TUNNEL_DIST = 23.8 * FT;
export const DEFAULT_THRESHOLDS = [1 * IN, 2 * IN, 3 * IN];

function firstCrossing(a: Trajectory, b: Trajectory, mode: CompareMode, series: PairSeries, thr: number, eye: Vec3): Crossing {
  const none: Crossing = { threshold: thr, found: false, coord: null, tA: null, tB: null, distA: null, distB: null };
  const n = series.x.length;
  for (let i = 0; i < n; i++) {
    if (series.sep[i] <= thr) continue;
    let c = series.x[i];
    if (i > 0) {
      // 二分法在 (x[i-1], x[i]) 內精修；sep(coord) 連續
      let lo = series.x[i - 1];
      let hi = series.x[i];
      for (let k = 0; k < 40; k++) {
        const mid = 0.5 * (lo + hi);
        if (syncPoint(a, b, mode, mid, eye).sep > thr) hi = mid; else lo = mid;
      }
      c = hi;
    }
    const s = syncPoint(a, b, mode, c, eye);
    return { threshold: thr, found: true, coord: c, tA: s.tA, tB: s.tB, distA: s.distA, distB: s.distB };
  }
  return none;
}

function modeMetrics(a: Trajectory, b: Trajectory, mode: CompareMode, cfg: TunnelConfig, tunnelDist: number, series: PairSeries): ModeMetrics {
  let tunnel: SyncPoint;
  let plate: SyncPoint;
  let span: number;
  if (mode === 'distance') {
    tunnel = syncPoint(a, b, 'distance', tunnelDist, cfg.eye);
    plate = syncPoint(a, b, 'distance', 0, cfg.eye);
    span = tunnelDist;
  } else {
    // 較快的球抵達共軌平面的時刻（對稱，與球路順序無關）；本壘 = 較快的球抵達本壘的時刻
    const tt = Math.min(timeAtDistance(a, tunnelDist), timeAtDistance(b, tunnelDist));
    const tp = Math.min(a.tFlight, b.tFlight);
    tunnel = syncPoint(a, b, 'time', tt, cfg.eye);
    plate = syncPoint(a, b, 'time', tp, cfg.eye);
    span = tp - tt;
  }
  const tunnelSep = tunnel.sep;
  const plateSep = plate.sep;
  return {
    mode, tunnel, plate, tunnelSep, plateSep, postTunnelSep: plateSep - tunnelSep,
    growthRate: span > 1e-9 ? (plateSep - tunnelSep) / span : 0,
    ratio: tunnelingRatio(plateSep, tunnelSep),
    angTunnel: tunnel.ang, angPlate: plate.ang, angMax: Math.max(...series.ang),
    crossings: cfg.thresholds.map((thr) => firstCrossing(a, b, mode, series, thr, cfg.eye)),
  };
}

export interface PairAnalysis {
  metrics: PairMetrics;
  series: { time: PairSeries; distance: PairSeries };
}

/** 完整分析一對球路（兩種同步方式分別計算） */
export function analyzePair(a: Trajectory, b: Trajectory, cfg: TunnelConfig): PairAnalysis {
  const y0 = Math.min(a.samples[0].p[1], b.samples[0].p[1]);
  const tunnelDist = Math.max(0, Math.min(cfg.tunnelDist, y0 - a.yPlane));
  const series = { time: pairSeries(a, b, 'time', cfg.eye), distance: pairSeries(a, b, 'distance', cfg.eye) };
  const fa = a.samples[a.samples.length - 1];
  const fb = b.samples[b.samples.length - 1];
  const metrics: PairMetrics = {
    releaseSep: norm(sub(b.samples[0].p, a.samples[0].p)),
    tunnelDist,
    flightTimeDiff: b.tFlight - a.tFlight,
    releaseSpeedDiff: norm(b.samples[0].v) - norm(a.samples[0].v),
    plateSpeedDiff: norm(fb.v) - norm(fa.v),
    time: modeMetrics(a, b, 'time', cfg, tunnelDist, series.time),
    distance: modeMetrics(a, b, 'distance', cfg, tunnelDist, series.distance),
  };
  return { metrics, series };
}

export interface MatrixCell {
  i: number;
  j: number;
  metrics: PairMetrics;
}

/** 所有配對（i < j）的指標；矩陣對稱（視角、間距、比值與順序無關） */
export function pairMatrix(trajs: Trajectory[], cfg: TunnelConfig): MatrixCell[] {
  const cells: MatrixCell[] = [];
  for (let i = 0; i < trajs.length; i++) {
    for (let j = i + 1; j < trajs.length; j++) cells.push({ i, j, metrics: analyzePair(trajs[i], trajs[j], cfg).metrics });
  }
  return cells;
}

// ---------------------------------------------------------------------------
// 供三維場景與圖表使用
// ---------------------------------------------------------------------------

/** 依同步方式，在「參考球」時間 tRef 時各球的取樣時間 */
export function syncedTimes(trajs: Trajectory[], refIdx: number, mode: CompareMode, tRef: number): number[] {
  const ref = trajs[refIdx];
  const tr = Math.min(Math.max(0, tRef), ref.tFlight);
  if (mode === 'time') return trajs.map((t) => Math.min(tr, t.tFlight));
  const dist = sampleAt(ref, tr).p[1] - ref.yPlane;
  return trajs.map((t) => timeAtDistance(t, dist));
}

/** 球在共軌平面（距本壘 dist）上的位置 */
export function positionAtDistance(tr: Trajectory, dist: number): Vec3 {
  return sampleAt(tr, timeAtDistance(tr, dist)).p;
}

export interface PlanePoint { x: number; z: number; t: number }

export function planePoints(trajs: Trajectory[], dist: number): PlanePoint[] {
  return trajs.map((tr) => {
    const t = timeAtDistance(tr, dist);
    const p = sampleAt(tr, t).p;
    return { x: p[0], z: p[2], t };
  });
}
