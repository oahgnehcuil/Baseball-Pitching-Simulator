import { airDensity } from './atmosphere';
import { nathanCL } from './aero';
import { makeKnuckleModel } from './knuckle';
import { releaseY } from './release';
import { buildSpinVector, transverseBasis } from './spin';
import { PLATE_FRONT_Y, PLATE_MIDDLE_Y } from './constants';
import { DEG } from './units';
import type { AdvancedParams, PitchParams, PlateRef, Sample, Trajectory } from './types';
import { Vec3, add, cross, dot, norm, scale, unit } from './vec3';

export function planeY(ref: PlateRef): number {
  return ref === 'front' ? PLATE_FRONT_Y : PLATE_MIDDLE_Y;
}

export function resolveDensity(a: AdvancedParams): number {
  return a.densityMode === 'manual' ? a.airDensity : airDensity(a.temperature, a.pressure, a.humidity);
}

/** 初始位置與速度向量（Statcast 座標；水平出手角 > 0 朝 +x，垂直出手角 > 0 朝上） */
export function initialState(p: PitchParams): { pos: Vec3; vel: Vec3 } {
  const th = p.vAngle * DEG;
  const ph = p.hAngle * DEG;
  const vel: Vec3 = [
    p.speed * Math.cos(th) * Math.sin(ph),
    -p.speed * Math.cos(th) * Math.cos(ph),
    p.speed * Math.sin(th),
  ];
  return { pos: [p.releaseSide, releaseY(p.extension), p.releaseHeight], vel };
}

export function initialSpin(p: PitchParams): Vec3 {
  const { vel } = initialState(p);
  return buildSpinVector(unit(vel), p.spinRate, p.spinAxis, p.gyroAngle);
}

export interface AccelParts {
  a: Vec3;
  aG: Vec3;
  aD: Vec3;
  aM: Vec3;
  aS: Vec3;
  aK: Vec3;
}

/** 預先計算的環境與球的常數，避免在積分迴圈中重複運算 */
export interface Env {
  rho: number;
  area: number;
  mass: number;
  radius: number;
  g: number;
  wind: Vec3;
  cd: number;
  adv: AdvancedParams;
  omega0: Vec3;
  knuckle: ReturnType<typeof makeKnuckleModel> | null;
  kq: number; // ½ρA/m
}

export function makeEnv(p: PitchParams, omega0?: Vec3): Env {
  const adv = p.adv;
  const rho = resolveDensity(adv);
  const area = (Math.PI * adv.diameter * adv.diameter) / 4;
  const wd = adv.windDirection * DEG;
  return {
    rho,
    area,
    mass: adv.mass,
    radius: adv.diameter / 2,
    g: adv.gravity,
    wind: [adv.windSpeed * Math.sin(wd), adv.windSpeed * Math.cos(wd), 0],
    cd: adv.dragCoeff,
    adv,
    omega0: omega0 ?? initialSpin(p),
    knuckle: adv.knuckleModel ? makeKnuckleModel(adv.knuckleSeed, adv.knuckleAmplitude) : null,
    kq: (0.5 * rho * area) / adv.mass,
  };
}

const ZERO: Vec3 = [0, 0, 0];

/**
 * 牛頓第二定律：m·a = F_gravity + F_drag + F_Magnus + F_SSW (+ F_knuckle)。
 * 回傳各分力的加速度（m/s²）。phase = 累積旋轉角（僅蝴蝶球模型使用）。
 */
export function accelerations(env: Env, t: number, v: Vec3, phase: number): AccelParts & { wMag: number } {
  const { adv, kq } = env;
  const aG: Vec3 = [0, 0, -env.g];
  const vrel: Vec3 = [v[0] - env.wind[0], v[1] - env.wind[1], v[2] - env.wind[2]];
  const speed = norm(vrel);
  // 阻力
  const dragK = -kq * env.cd * speed;
  const aD: Vec3 = [dragK * vrel[0], dragK * vrel[1], dragK * vrel[2]];

  const decay = Math.exp(-adv.spinDecay * t);
  const w: Vec3 = [env.omega0[0] * decay, env.omega0[1] * decay, env.omega0[2] * decay];
  const wMag = norm(w);
  let aM: Vec3 = ZERO;
  let aS: Vec3 = ZERO;
  let aK: Vec3 = ZERO;

  if (speed > 1e-6) {
    const vHat = scale(vrel, 1 / speed);
    // Magnus：F ∝ ω × v；純陀螺（ω ∥ v）時外積為零 → 無升力
    if (wMag > 1e-9) {
      const wxv = cross(w, vHat);
      const wPerp = norm(wxv); // |ω_⊥|
      if (wPerp > 1e-12) {
        const S = (env.radius * wPerp) / speed;
        const cl = adv.liftMode === 'constant' ? adv.liftConstant * (wPerp / wMag) : adv.liftScale * nathanCL(S);
        const k = kq * cl * speed * speed;
        aM = scale(wxv, k / wPerp);
      }
    }
    // 接縫位移尾流（近似）：垂直於 v 的固定方向力
    if (adv.sswEnabled && adv.sswStrength !== 0) {
      const { e1, e2 } = transverseBasis(vHat);
      const f = adv.sswDirection * DEG;
      const n = add(scale(e1, Math.cos(f)), scale(e2, Math.sin(f)));
      let mag = adv.sswStrength;
      if (adv.sswGyroScaled && wMag > 1e-9) mag *= Math.abs(dot(w, vHat)) / wMag;
      aS = scale(n, kq * mag * speed * speed);
    }
    // 蝴蝶球近似
    if (env.knuckle) {
      const { e1, e2 } = transverseBasis(vHat);
      const [c1, c2] = env.knuckle.coeff(phase, t);
      aK = add(scale(e1, kq * c1 * speed * speed), scale(e2, kq * c2 * speed * speed));
    }
  }
  return {
    a: [aG[0] + aD[0] + aM[0] + aS[0] + aK[0], aG[1] + aD[1] + aM[1] + aS[1] + aK[1], aG[2] + aD[2] + aM[2] + aS[2] + aK[2]],
    aG, aD, aM, aS, aK, wMag,
  };
}

interface State { p: Vec3; v: Vec3; ph: number }

/** 單步 RK4（狀態 = 位置、速度、旋轉相位） */
function rk4(env: Env, t: number, s: State, h: number): State {
  const f = (tt: number, p: Vec3, v: Vec3, ph: number) => {
    const r = accelerations(env, tt, v, ph);
    return { dp: v, dv: r.a, dph: r.wMag };
  };
  const k1 = f(t, s.p, s.v, s.ph);
  const k2 = f(t + h / 2, add(s.p, scale(k1.dp, h / 2)), add(s.v, scale(k1.dv, h / 2)), s.ph + (k1.dph * h) / 2);
  const k3 = f(t + h / 2, add(s.p, scale(k2.dp, h / 2)), add(s.v, scale(k2.dv, h / 2)), s.ph + (k2.dph * h) / 2);
  const k4 = f(t + h, add(s.p, scale(k3.dp, h)), add(s.v, scale(k3.dv, h)), s.ph + k3.dph * h);
  const comb = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): Vec3 => [
    (a[0] + 2 * b[0] + 2 * c[0] + d[0]) * (h / 6),
    (a[1] + 2 * b[1] + 2 * c[1] + d[1]) * (h / 6),
    (a[2] + 2 * b[2] + 2 * c[2] + d[2]) * (h / 6),
  ];
  return {
    p: add(s.p, comb(k1.dp, k2.dp, k3.dp, k4.dp)),
    v: add(s.v, comb(k1.dv, k2.dv, k3.dv, k4.dv)),
    ph: s.ph + ((k1.dph + 2 * k2.dph + 2 * k3.dph + k4.dph) * h) / 6,
  };
}

export interface SimOptions {
  dt?: number; // s，預設 1 ms
  yPlane?: number; // 終止平面
  record?: boolean; // false 時只保留起點與終點（較快，用於敏感度/求解）
  maxTime?: number;
}

export interface PlaneCrossing {
  t: number;
  p: Vec3;
  v: Vec3;
  phase: number;
}

function makeSample(env: Env, t: number, s: State): Sample {
  const r = accelerations(env, t, s.v, s.ph);
  return { t, p: s.p, v: s.v, a: r.a, aG: r.aG, aD: r.aD, aM: r.aM, aS: r.aS, aK: r.aK, w: r.wMag, phase: s.ph };
}

/**
 * 以 RK4 積分球的三維軌跡，直到球心抵達 y = yPlane 平面。
 * 最後一步以牛頓法調整步長，使終點恰好落在平面上（不使用插值假造終點）。
 */
export function simulate(p: PitchParams, opts: SimOptions = {}): Trajectory {
  const dt = opts.dt ?? 0.001;
  const yPlane = opts.yPlane ?? PLATE_FRONT_Y;
  const record = opts.record ?? true;
  const maxTime = opts.maxTime ?? 3;
  const env = makeEnv(p);
  const init = initialState(p);
  let s: State = { p: init.pos, v: init.vel, ph: 0 };
  let t = 0;
  const samples: Sample[] = [];
  if (record) samples.push(makeSample(env, t, s));
  while (t < maxTime) {
    const next = rk4(env, t, s, dt);
    if (next.p[1] <= yPlane) {
      // 求終步 h*，使 y(t+h*) = yPlane
      let h = Math.max(1e-9, (s.p[1] - yPlane) / Math.max(1e-6, -s.v[1]));
      let end = rk4(env, t, s, h);
      for (let i = 0; i < 6; i++) {
        const err = end.p[1] - yPlane;
        if (Math.abs(err) < 1e-12) break;
        h -= err / Math.min(-1e-6, end.v[1]);
        end = rk4(env, t, s, h);
      }
      t += h;
      s = end;
      break;
    }
    s = next;
    t += dt;
    if (record) samples.push(makeSample(env, t, s));
  }
  if (!record) {
    samples.push(makeSample(env, 0, { p: init.pos, v: init.vel, ph: 0 }));
  }
  samples.push(makeSample(env, t, s));
  return { kind: 'physics', samples, tFlight: t, yPlane, omega0: env.omega0, rho: env.rho };
}

/** 無旋轉、無 SSW、無蝴蝶球力的參考球：相同初始位置與速度，只受重力與空氣阻力 */
export function spinlessParams(p: PitchParams): PitchParams {
  return { ...p, spinRate: 0, adv: { ...p.adv, sswEnabled: false, knuckleModel: false } };
}

/** 直線參考路徑：沿初速度方向、無重力、無阻力、無旋轉，抵達 yPlane 的位置 */
export function straightLineAt(p: PitchParams, yPlane: number): { p: Vec3; t: number } {
  const { pos, vel } = initialState(p);
  const t = (yPlane - pos[1]) / vel[1];
  return { p: [pos[0] + vel[0] * t, yPlane, pos[2] + vel[2] * t], t };
}

/** 只回傳終點（供求解器與敏感度分析使用） */
export function simulateEnd(p: PitchParams, yPlane: number, dt = 0.002): Sample {
  const tr = simulate(p, { dt, yPlane, record: false });
  return tr.samples[tr.samples.length - 1];
}
