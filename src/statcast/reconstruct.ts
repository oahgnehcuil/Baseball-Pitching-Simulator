import { PLATE_FRONT_Y, PLATE_MIDDLE_Y, RUBBER_TO_APEX, STATCAST_REF_Y, G } from '../physics/constants';
import { DEG, FT, MPH, RPM } from '../physics/units';
import { Vec3, dot, norm, scale, sub, unit, cross } from '../physics/vec3';
import { transverseBasis } from '../physics/spin';
import { nathanCL, nathanSFromCL } from '../physics/aero';
import { airDensity } from '../physics/atmosphere';
import { defaultPitch, syncRelease } from '../physics/params';
import { armFromRelease } from '../physics/release';
import type { PitchParams, Sample, Trajectory } from '../physics/types';
import type { StatcastPitch } from './parse';

export type Anchor = 'release' | 'plate';

/** 該球當年 plate_x/plate_z 的參考面（y，m）：2026 起為本壘板中線，之前為前緣 */
export function recordedPlateY(year: number | null, override?: 'auto' | 'front' | 'middle'): number {
  if (override === 'front') return PLATE_FRONT_Y;
  if (override === 'middle') return PLATE_MIDDLE_Y;
  return year !== null && year >= 2026 ? PLATE_MIDDLE_Y : PLATE_FRONT_Y;
}

export interface Quadratic {
  /** 以 y = 50 ft 時刻為 t = 0 的二次軌跡（SI） */
  r0: Vec3;
  v0: Vec3;
  a: Vec3;
}

const ft3 = (x: number, y: number, z: number): Vec3 => [x * FT, y * FT, z * FT];

/** 解 y(t) = yq 的較小根（飛行方向 vy < 0、ay > 0）。回傳 t（可為負：在 y=50 ft 之前） */
function timeAtYQuad(y0: number, vy: number, ay: number, yq: number): number {
  const A = 0.5 * ay;
  const B = vy;
  const C = y0 - yq;
  if (Math.abs(A) < 1e-12) return -C / B;
  const disc = B * B - 4 * A * C;
  if (disc < 0) throw new Error('二次軌跡不會抵達該平面');
  return (-B - Math.sqrt(disc)) / (2 * A);
}

export function hasReconstructionData(p: StatcastPitch): boolean {
  return [p.vx0, p.vy0, p.vz0, p.ax, p.ay, p.az, p.release_pos_x, p.release_pos_y, p.release_pos_z].every((v) => v !== null);
}

/**
 * Statcast Reconstruction：以 Statcast 擬合的 9 參數（y = 50 ft 處的 vx0,vy0,vz0 與常數 ax,ay,az）重建軌跡。
 * 量測加速度已含重力、阻力與 Magnus 等「所有」作用力，因此這裡完全不另外加入重力或 Magnus。
 *
 *  anchor = 'release'：讓軌跡通過 release_pos（出手點）；
 *  anchor = 'plate'：讓軌跡通過該球記錄的 plate_x/plate_z（依年份使用前緣或中線）。
 */
export function quadraticFromRow(p: StatcastPitch, anchor: Anchor, plateOverride?: 'auto' | 'front' | 'middle'): Quadratic {
  if (!hasReconstructionData(p)) throw new Error('缺少 vx0..az 或出手點資料，無法重建');
  const v0 = ft3(p.vx0!, p.vy0!, p.vz0!);
  const a = ft3(p.ax!, p.ay!, p.az!);
  const y0 = STATCAST_REF_Y;
  let anchorY: number;
  let ax_: number;
  let az_: number;
  if (anchor === 'plate' && p.plate_x !== null && p.plate_z !== null) {
    anchorY = recordedPlateY(p.year, plateOverride);
    ax_ = p.plate_x * FT;
    az_ = p.plate_z * FT;
  } else {
    anchorY = p.release_pos_y! * FT;
    ax_ = p.release_pos_x! * FT;
    az_ = p.release_pos_z! * FT;
  }
  const ta = timeAtYQuad(y0, v0[1], a[1], anchorY);
  const r0: Vec3 = [ax_ - v0[0] * ta - 0.5 * a[0] * ta * ta, y0, az_ - v0[2] * ta - 0.5 * a[2] * ta * ta];
  return { r0, v0, a };
}

const evalQ = (q: Quadratic, t: number): { p: Vec3; v: Vec3 } => ({
  p: [0, 1, 2].map((i) => q.r0[i] + q.v0[i] * t + 0.5 * q.a[i] * t * t) as Vec3,
  v: [0, 1, 2].map((i) => q.v0[i] + q.a[i] * t) as Vec3,
});

/** 由二次軌跡建立 Trajectory（自出手點到 yPlane），僅含「實測總加速度」 */
export function reconstructTrajectory(p: StatcastPitch, yPlane: number, anchor: Anchor = 'release', plateOverride?: 'auto' | 'front' | 'middle', dt = 0.001): Trajectory {
  const q = quadraticFromRow(p, anchor, plateOverride);
  const t0 = timeAtYQuad(q.r0[1], q.v0[1], q.a[1], p.release_pos_y! * FT);
  const t1 = timeAtYQuad(q.r0[1], q.v0[1], q.a[1], yPlane);
  const samples: Sample[] = [];
  const zero: Vec3 = [0, 0, 0];
  const n = Math.max(1, Math.ceil((t1 - t0) / dt));
  const spinMag = (p.release_spin_rate ?? 0) * RPM;
  let phase = 0;
  for (let i = 0; i <= n; i++) {
    const t = i === n ? t1 : t0 + i * ((t1 - t0) / n);
    const s = evalQ(q, t);
    if (i > 0) phase += spinMag * ((t1 - t0) / n);
    samples.push({ t: t - t0, p: s.p, v: s.v, a: q.a, aG: zero, aD: zero, aM: zero, aS: zero, aK: zero, w: spinMag, phase });
  }
  return {
    kind: 'statcast', samples, tFlight: t1 - t0, yPlane, rho: 0,
    omega0: [0, 0, 0],
    note: '實測加速度（已含重力、阻力與 Magnus）；此模式不另外加入任何力',
  };
}

/** 把 Statcast 記錄的 plate_x/plate_z 換算到任意平面（以該球的二次軌跡外插/內插） */
export function plateAtPlane(p: StatcastPitch, yPlane: number, plateOverride?: 'auto' | 'front' | 'middle'): { x: number; z: number } | null {
  if (p.plate_x === null || p.plate_z === null || !hasReconstructionData(p)) return null;
  const q = quadraticFromRow(p, 'plate', plateOverride);
  const t = timeAtYQuad(q.r0[1], q.v0[1], q.a[1], yPlane);
  const s = evalQ(q, t);
  return { x: s.p[0], z: s.p[2] };
}

export interface ImpliedSpin {
  efficiency: number; // 0–1（已截斷）
  rawEfficiency: number;
  clipped: boolean;
  impliedAxisDeg: number; // 由 Magnus 加速度方向反推的旋轉軸（度）
  magnusAccel: number; // m/s²
  clUsed: number;
}

/**
 * 由實測加速度推算「模型隱含的有效旋轉」：
 *   a_Magnus,⊥ = (a + g·ẑ) 垂直於 v 的分量；C_L = 2 m a_⊥ /(ρ A v²)；以 Nathan C_L(S) 反求 S → ω_⊥ = S v / r。
 * 這取決於所選 C_L 模型與 liftScale，因此是「模型隱含值」，不是 Statcast 官方 active spin。
 */
export function impliedSpin(p: StatcastPitch, base: PitchParams = defaultPitch()): ImpliedSpin | null {
  if (!hasReconstructionData(p) || p.release_spin_rate === null || p.release_spin_rate <= 0) return null;
  const q = quadraticFromRow(p, 'release');
  const tMid = 0.5 * (timeAtYQuad(q.r0[1], q.v0[1], q.a[1], p.release_pos_y! * FT) + timeAtYQuad(q.r0[1], q.v0[1], q.a[1], PLATE_FRONT_Y));
  const { v } = evalQ(q, tMid);
  const speed = norm(v);
  const vHat = unit(v);
  const aNg: Vec3 = [q.a[0], q.a[1], q.a[2] + base.adv.gravity];
  const aPerp = sub(aNg, scale(vHat, dot(aNg, vHat)));
  const aMag = norm(aPerp);
  const rho = base.adv.densityMode === 'manual' ? base.adv.airDensity : airDensity(base.adv.temperature, base.adv.pressure, base.adv.humidity);
  const area = (Math.PI * base.adv.diameter ** 2) / 4;
  const cl = (2 * base.adv.mass * aMag) / (rho * area * speed * speed) / (base.adv.liftScale || 1);
  const S = nathanSFromCL(cl);
  const r = base.adv.diameter / 2;
  const wPerp = Number.isFinite(S) ? (S * speed) / r : Infinity;
  const total = p.release_spin_rate * RPM;
  const raw = wPerp / total;
  const wHat = cross(vHat, unit(aPerp));
  const { e1, e2 } = transverseBasis(vHat);
  const axis = ((Math.atan2(dot(wHat, e2), dot(wHat, e1)) / DEG) + 360) % 360;
  return { efficiency: Math.min(1, Math.max(0, raw)), rawEfficiency: raw, clipped: raw > 1, impliedAxisDeg: axis, magnusAccel: aMag, clUsed: nathanCL(Number.isFinite(S) ? S : 0) };
}

/**
 * 把一列 Statcast 轉成物理模擬的初始條件：出手點、出手速度向量（由二次軌跡外推到出手點）、
 * 轉速、旋轉軸與（模型隱含的）有效旋轉。不需要 Savant 的 active_spin 欄位。
 */
export interface ParamsFromRowOptions {
  /** 'reported'：使用 CSV 的 spin_axis；'implied'：使用由實測 Magnus 加速度方向反推的軸向（可吸收 SSW 等無法由旋轉軸解釋的作用） */
  axis?: 'reported' | 'implied';
}

export function paramsFromRow(p: StatcastPitch, base: PitchParams = defaultPitch(), anchor: Anchor = 'release', opts: ParamsFromRowOptions = {}): PitchParams {
  if (p.p_throws === '' || p.release_pos_x === null || p.release_pos_z === null) throw new Error('缺少 p_throws 或出手點，無法建立投球參數');
  const q = hasReconstructionData(p) ? quadraticFromRow(p, anchor) : null;
  let speed: number;
  let vAngle = base.vAngle;
  let hAngle = base.hAngle;
  const yRel = (p.release_pos_y ?? 60.5 - (p.release_extension ?? 6.5)) * FT;
  if (q) {
    const t0 = timeAtYQuad(q.r0[1], q.v0[1], q.a[1], yRel);
    const v = evalQ(q, t0).v;
    speed = norm(v);
    vAngle = Math.atan2(v[2], Math.hypot(v[0], v[1])) / DEG;
    hAngle = Math.atan2(v[0], -v[1]) / DEG;
  } else if (p.release_speed !== null) speed = p.release_speed * MPH;
  else throw new Error('缺少速度資料');
  const ext = p.release_extension !== null ? p.release_extension * FT : RUBBER_TO_APEX - yRel;
  const imp = impliedSpin(p, base);
  const eff = imp ? imp.efficiency : 0.9;
  let out: PitchParams = {
    ...base,
    name: `${p.player_name ? p.player_name + ' ' : ''}${p.pitch_name || p.pitch_type || 'Statcast'} ${(p.release_speed ?? speed / MPH).toFixed(1)} mph`,
    typeId: p.pitch_type || 'CUS',
    hand: p.p_throws,
    speed,
    spinRate: (p.release_spin_rate ?? 0) * RPM,
    spinAxis: opts.axis === 'implied' && imp ? imp.impliedAxisDeg : p.spin_axis ?? 180,
    gyroAngle: Math.acos(eff) / DEG * (p.p_throws === 'L' ? -1 : 1),
    extension: ext,
    releaseHeight: p.release_pos_z * FT,
    releaseSide: p.release_pos_x * FT,
    armMode: 'manual',
    vAngle, hAngle,
    aimMode: 'manual',
    adv: { ...base.adv, knuckleModel: p.pitch_type === 'KN' },
  };
  out = syncRelease(out);
  if (p.arm_angle !== null) out = { ...out, armAngle: Math.max(-90, Math.min(90, p.arm_angle)) };
  else out = { ...out, armAngle: armFromRelease(out) };
  return out;
}

export { nathanCL, G };
