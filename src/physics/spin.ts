import { DEG, RPM } from './units';
import { Vec3, cross, dot, norm, scale, sub, unit, add } from './vec3';

/**
 * 垂直於飛行方向 v̂ 的橫向基底。
 *  e1 ≈ +x（捕手右）, e2 = v̂ × e1 ≈ +z（向上）。 對 v̂ = −ŷ 時恰為 (x̂, ẑ)。
 */
export function transverseBasis(vHat: Vec3): { e1: Vec3; e2: Vec3 } {
  const xHat: Vec3 = [1, 0, 0];
  const e1 = unit(sub(xHat, scale(vHat, dot(xHat, vHat))));
  const e2 = cross(vHat, e1);
  return { e1, e2 };
}

/** 有效旋轉比例 = cos(陀螺角) */
export const efficiencyFromGyro = (gyroDeg: number) => Math.cos(gyroDeg * DEG);
/** 由有效旋轉比例反求陀螺角（保留原符號；符號相同代表 ω·v̂ 的方向） */
export function gyroFromEfficiency(eff: number, prevGyroDeg = 1): number {
  const e = Math.min(1, Math.max(0, eff));
  const mag = Math.acos(e) / DEG;
  return prevGyroDeg < 0 ? -mag : mag;
}

/**
 * 建立三維角速度向量（rad/s）。
 * Statcast spin_axis 只描述「有效（橫向）旋轉」的二維軸方向：
 *   ω̂_⊥ = cos α · e1 + sin α · e2    （α = 180° → −x̂ 後旋，α = 0° → +x̂ 前旋，α = 90° → +ẑ 側旋）
 * 完整向量 = S·( cos γ · ω̂_⊥ + sin γ · v̂ )，γ 為陀螺角，有效旋轉 = cos γ。
 */
export function buildSpinVector(vHat0: Vec3, spinRadS: number, axisDeg: number, gyroDeg: number): Vec3 {
  const { e1, e2 } = transverseBasis(vHat0);
  const a = axisDeg * DEG;
  const g = gyroDeg * DEG;
  const wPerp = add(scale(e1, Math.cos(a)), scale(e2, Math.sin(a)));
  return add(scale(wPerp, spinRadS * Math.cos(g)), scale(vHat0, spinRadS * Math.sin(g)));
}

export interface SpinDecomposition {
  total: number; // rad/s
  active: number; // 橫向分量
  gyro: number; // 沿 v̂ 的有號分量
  efficiency: number;
  gyroAngle: number; // 度
  axisDeg: number; // 橫向分量在 (e1,e2) 的方位角，0–360
}

export function decomposeSpin(omega: Vec3, vHat: Vec3): SpinDecomposition {
  const total = norm(omega);
  const gyro = dot(omega, vHat);
  const wPerp = sub(omega, scale(vHat, gyro));
  const active = norm(wPerp);
  const { e1, e2 } = transverseBasis(vHat);
  const axisDeg = (((Math.atan2(dot(wPerp, e2), dot(wPerp, e1)) / DEG) % 360) + 360) % 360;
  return {
    total,
    active,
    gyro,
    efficiency: total > 0 ? active / total : 1,
    gyroAngle: total > 0 ? Math.asin(Math.max(-1, Math.min(1, gyro / total))) / DEG : 0,
    axisDeg,
  };
}

/** 垂直平面中時鐘表示法（Savant tilt）：180° = 12:00，0° = 6:00，每小時 30° */
export function axisToClock(axisDeg: number): string {
  const hours = ((((axisDeg / 30 + 6 - 1) % 12) + 12) % 12) + 1; // 1..13 → 1..12
  const totalMin = Math.round(((hours - 1) % 12) * 60 + 60) % 720;
  let h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) h = 12;
  return `${h}:${String(m).padStart(2, '0')}`;
}

export const rpmToRad = (rpm: number) => rpm * RPM;
