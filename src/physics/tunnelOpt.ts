import { simulate } from './engine';
import { setParam } from './params';
import { gyroFromEfficiency, efficiencyFromGyro } from './spin';
import { solveAim } from './solver';
import { syncPoint, DEFAULT_TUNNEL_DIST } from './tunnelLab';
import type { PitchParams, Trajectory } from './types';
import { DEG, FT, IN, MPH, RPM, clamp } from './units';
import type { Vec3 } from './vec3';

/**
 * Pitch Tunneling Optimization。
 *
 * 固定參考球 A（第一顆球）；調整球 B 的「允許修改」參數，使
 *   1. 與 A 共用相同出手點（出手位置不是變數，由呼叫端的共用出手點決定）；
 *   2. 共軌分析平面附近（±window）的球路間距盡可能小；
 *   3. 本壘的球路間距盡可能大；
 *   4. B 通過使用者指定的目標進壘區域（矩形）；
 *   5. 所有參數落在使用者／物理限制內。
 *
 * 每一次候選解都用現有的物理引擎（RK4）重新積分：先由 `solveAim`（牛頓法）求出能命中
 * 目標點的出手角度，再積分完整軌跡計算間距。絕不直接修改球路曲線。
 *
 * 外層最佳化：Nelder–Mead（單純形法），在正規化的 [0,1]ⁿ 空間搜尋，多起點（固定種子，可重現）。
 */

export type OptVarKey = 'speed' | 'spinRate' | 'spinAxis' | 'efficiency' | 'targetX' | 'targetZ';

export interface OptBound { min: number; max: number; free: boolean }

export interface OptSettings {
  /** 參考球 A（已套用共用出手點；其軌跡固定不變） */
  ref: PitchParams;
  /** 球 B 的起始參數（已套用共用出手點與球種預設） */
  start: PitchParams;
  yPlane: number;
  /** 共軌分析平面距本壘的縱向距離 m */
  tunnelDist: number;
  /** 共軌「附近」的窗口半寬 m：以窗口內 5 個等距位置的間距均方根作為 Tunnel 間距 */
  window: number;
  eye: Vec3;
  /** 球 B 的目標進壘區域（矩形，捕手視角；x 向右、z 向上）。halfW = halfH = 0 表示單一點。 */
  region: { x: number; z: number; halfW: number; halfH: number };
  /** 變數界線（SI：speed m/s、spinRate rad/s、spinAxis°、efficiency 0–1、target m） */
  bounds: Record<OptVarKey, OptBound>;
  /** 出手角度的物理限制（°）：超出會被懲罰 */
  vAngleRange: [number, number];
  hAngleRange: [number, number];
  weights: { tunnel: number; plate: number };
  /** 本壘間距報酬的上限（m）；避免只靠把目標推到區域邊緣；Infinity = 不設限 */
  plateCap: number;
  /** 可選：共軌間距的硬性上限（m），超過會以二次函數懲罰；0 = 不設限 */
  maxTunnelSep: number;
  dt: number; // 最佳化期間的積分步長 s（最終結果以同一步長回報）
  starts: number;
  maxEvals: number; // 每個起點的最大評估次數
  seed: number;
}

export interface OptEvaluation {
  params: PitchParams;
  aimConverged: boolean;
  aimError: number; // m
  target: { x: number; z: number };
  tunnelSep: number; // m（窗口 RMS）
  tunnelSepAtPlane: number; // m（正好在共軌平面）
  plateSep: number; // m
  cost: number;
  penalty: number;
}

export interface OptResult {
  best: OptEvaluation;
  initial: OptEvaluation;
  evals: number;
  starts: number;
  /** 觸及界線的變數（最佳解貼在邊界上，代表可能受限制所限） */
  atBound: OptVarKey[];
  history: { eval: number; cost: number }[];
  cancelled: boolean;
}

export const OPT_KEYS: OptVarKey[] = ['speed', 'spinRate', 'spinAxis', 'efficiency', 'targetX', 'targetZ'];

/** 預設界線：以球 B 的起始參數為中心取合理範圍，再套上物理上限 */
export function defaultBounds(p: PitchParams, region: OptSettings['region']): Record<OptVarKey, OptBound> {
  const eff = efficiencyFromGyro(p.gyroAngle);
  return {
    speed: { min: Math.max(50 * MPH, p.speed - 6 * MPH), max: Math.min(105 * MPH, p.speed + 6 * MPH), free: true },
    spinRate: { min: Math.max(0, p.spinRate - 500 * RPM), max: Math.min(3500 * RPM, p.spinRate + 500 * RPM), free: true },
    spinAxis: { min: Math.max(0, p.spinAxis - 30), max: Math.min(360, p.spinAxis + 30), free: true },
    efficiency: { min: Math.max(0, eff - 0.25), max: Math.min(1, eff + 0.25), free: true },
    targetX: { min: region.x - region.halfW, max: region.x + region.halfW, free: region.halfW > 0 },
    targetZ: { min: region.z - region.halfH, max: region.z + region.halfH, free: region.halfH > 0 },
  };
}

export function defaultOptSettings(ref: PitchParams, start: PitchParams, yPlane: number, region: OptSettings['region']): OptSettings {
  return {
    ref, start, yPlane, tunnelDist: DEFAULT_TUNNEL_DIST, window: 2 * FT, eye: [-0.7, 0.22, 1.65], region,
    bounds: defaultBounds(start, region), vAngleRange: [-12, 6], hAngleRange: [-6, 6],
    weights: { tunnel: 1, plate: 1 }, plateCap: Infinity, maxTunnelSep: 0, dt: 0.002, starts: 3, maxEvals: 220, seed: 12345,
  };
}

// 簡單可重現的亂數（mulberry32）
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Ctx {
  cfg: OptSettings;
  refTraj: Trajectory;
  freeKeys: OptVarKey[];
  base: Record<OptVarKey, number>;
}

function baseValues(cfg: OptSettings): Record<OptVarKey, number> {
  const p = cfg.start;
  return {
    speed: p.speed, spinRate: p.spinRate, spinAxis: p.spinAxis, efficiency: efficiencyFromGyro(p.gyroAngle),
    targetX: clamp(p.target.x, cfg.bounds.targetX.min, cfg.bounds.targetX.max),
    targetZ: clamp(p.target.z, cfg.bounds.targetZ.min, cfg.bounds.targetZ.max),
  };
}

function valuesFromU(ctx: Ctx, u: number[]): Record<OptVarKey, number> {
  const v = { ...ctx.base };
  ctx.freeKeys.forEach((k, i) => {
    const b = ctx.cfg.bounds[k];
    v[k] = b.min + clamp(u[i], 0, 1) * (b.max - b.min);
  });
  return v;
}

/** 以變數值建立球 B 的參數並評估（含牛頓法求解出手角度） */
export function evaluateCandidate(cfg: OptSettings, refTraj: Trajectory, v: Record<OptVarKey, number>): OptEvaluation {
  let p: PitchParams = { ...cfg.start, adv: { ...cfg.start.adv } };
  p = { ...p, speed: v.speed, spinRate: v.spinRate, spinAxis: v.spinAxis, gyroAngle: gyroFromEfficiency(v.efficiency, p.gyroAngle) };
  const target = { x: v.targetX, z: v.targetZ };
  const aim = solveAim(p, target, cfg.yPlane, cfg.dt);
  p = { ...p, vAngle: aim.vAngle, hAngle: aim.hAngle, aimMode: 'target', target };
  const tr = simulate(p, { dt: cfg.dt, yPlane: cfg.yPlane });

  const plate = syncPoint(refTraj, tr, 'distance', 0, cfg.eye);
  const atPlane = syncPoint(refTraj, tr, 'distance', cfg.tunnelDist, cfg.eye);
  let acc = 0;
  const N = 5;
  for (let i = 0; i < N; i++) {
    const d = Math.max(0, cfg.tunnelDist + cfg.window * (-1 + (2 * i) / (N - 1)));
    const s = syncPoint(refTraj, tr, 'distance', d, cfg.eye).sep;
    acc += s * s;
  }
  const tunnelSep = Math.sqrt(acc / N);

  let penalty = 0;
  if (!aim.converged) penalty += 200 + 2000 * aim.error;
  const excess = (x: number, lo: number, hi: number) => Math.max(0, lo - x, x - hi);
  penalty += 20 * (excess(aim.vAngle, cfg.vAngleRange[0], cfg.vAngleRange[1]) + excess(aim.hAngle, cfg.hAngleRange[0], cfg.hAngleRange[1]));
  if (cfg.maxTunnelSep > 0 && tunnelSep > cfg.maxTunnelSep) penalty += 4 * ((tunnelSep - cfg.maxTunnelSep) / IN) ** 2;
  const cost = cfg.weights.tunnel * (tunnelSep / IN) - cfg.weights.plate * (Math.min(plate.sep, cfg.plateCap) / IN) + penalty;
  return { params: p, aimConverged: aim.converged, aimError: aim.error, target, tunnelSep, tunnelSepAtPlane: atPlane.sep, plateSep: plate.sep, cost, penalty };
}

async function nelderMead(f: (u: number[]) => number, u0: number[], maxEvals: number, step: number, cancelled: () => boolean, onEval: () => Promise<void> | void) {
  const n = u0.length;
  const clip = (u: number[]) => u.map((x) => clamp(x, 0, 1));
  const ev = async (u: number[]) => { const c = clip(u); const r = { u: c, f: f(c) }; await onEval(); return r; };
  const simplex: { u: number[]; f: number }[] = [await ev(u0)];
  for (let i = 0; i < n; i++) {
    const u = u0.slice();
    u[i] = u[i] + step > 1 ? u[i] - step : u[i] + step;
    simplex.push(await ev(u));
  }
  let evals = n + 1;
  while (evals < maxEvals && !cancelled()) {
    simplex.sort((a, b) => a.f - b.f);
    const best = simplex[0];
    const worst = simplex[n];
    if (Math.abs(worst.f - best.f) < 1e-7 && simplex.every((s) => s.u.every((x, i) => Math.abs(x - best.u[i]) < 1e-6))) break;
    const cen = new Array<number>(n).fill(0);
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) cen[i] += simplex[k].u[i] / n;
    const along = (t: number) => cen.map((c, i) => c + t * (worst.u[i] - c));
    const xr = await ev(along(-1)); evals++;
    if (xr.f < best.f) {
      const xe = await ev(along(-2)); evals++;
      simplex[n] = xe.f < xr.f ? xe : xr;
    } else if (xr.f < simplex[n - 1].f) {
      simplex[n] = xr;
    } else {
      const outside = xr.f < worst.f;
      const xc = await ev(along(outside ? -0.5 : 0.5)); evals++;
      if (xc.f < (outside ? xr.f : worst.f)) simplex[n] = xc;
      else {
        for (let k = 1; k <= n; k++) {
          simplex[k] = await ev(simplex[0].u.map((b, i) => b + 0.5 * (simplex[k].u[i] - b))); evals++;
        }
      }
    }
  }
  simplex.sort((a, b) => a.f - b.f);
  return { u: simplex[0].u, f: simplex[0].f, evals };
}

export interface OptHooks {
  onProgress?: (p: { evals: number; best: number; start: number }) => void;
  isCancelled?: () => boolean;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export async function optimizeTunnel(cfg: OptSettings, hooks: OptHooks = {}): Promise<OptResult> {
  const refTraj = simulate(cfg.ref, { dt: cfg.dt, yPlane: cfg.yPlane });
  const freeKeys = OPT_KEYS.filter((k) => cfg.bounds[k].free && cfg.bounds[k].max > cfg.bounds[k].min);
  const ctx: Ctx = { cfg, refTraj, freeKeys, base: baseValues(cfg) };
  const initial = evaluateCandidate(cfg, refTraj, ctx.base);
  const cancelled = () => hooks.isCancelled?.() ?? false;

  let evals = 0;
  let bestEval = initial;
  let bestU: number[] | null = null;
  const history: OptResult['history'] = [];
  const random = rng(cfg.seed);
  const f = (u: number[]) => {
    const e = evaluateCandidate(cfg, refTraj, valuesFromU(ctx, u));
    evals++;
    if (e.cost < bestEval.cost) { bestEval = e; bestU = u.slice(); history.push({ eval: evals, cost: e.cost }); }
    return e.cost;
  };
  const toU = (v: Record<OptVarKey, number>) => freeKeys.map((k) => {
    const b = cfg.bounds[k];
    return (v[k] - b.min) / (b.max - b.min);
  });

  if (freeKeys.length === 0) {
    return { best: initial, initial, evals: 1, starts: 0, atBound: [], history: [], cancelled: false };
  }
  for (let s = 0; s < cfg.starts && !cancelled(); s++) {
    const u0 = s === 0 ? toU(ctx.base).map((x) => clamp(x, 0, 1)) : freeKeys.map(() => 0.1 + 0.8 * random());
    await nelderMead(f, u0, cfg.maxEvals, s === 0 ? 0.2 : 0.25, cancelled, async () => {
      if (evals % 8 === 0) {
        hooks.onProgress?.({ evals, best: bestEval.cost, start: s + 1 });
        await tick();
      }
    });
  }
  const atBound: OptVarKey[] = [];
  if (bestU) {
    (bestU as number[]).forEach((x, i) => { if (x < 1e-3 || x > 1 - 1e-3) atBound.push(freeKeys[i]); });
  }
  hooks.onProgress?.({ evals, best: bestEval.cost, start: cfg.starts });
  return { best: bestEval, initial, evals, starts: cfg.starts, atBound, history, cancelled: cancelled() };
}

/** 方便把最佳化結果轉成人類可讀的參數摘要（UI 單位） */
export function summarizeParams(p: PitchParams) {
  return {
    speedMph: p.speed / MPH, spinRpm: p.spinRate / RPM, axis: p.spinAxis, efficiency: efficiencyFromGyro(p.gyroAngle) * 100,
    vAngle: p.vAngle, hAngle: p.hAngle, targetX: p.target.x / FT, targetZ: p.target.z / FT,
  };
}

void DEG; void setParam;
