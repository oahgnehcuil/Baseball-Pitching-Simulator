import { describe, expect, it } from 'vitest';
import { defaultPitch, defaultSettings, setHand, setParam } from '../src/physics/params';
import { accelerations, initialState, makeEnv, planeY, simulate, spinlessParams } from '../src/physics/engine';
import { analyze, sampleAt, timeAtY } from '../src/physics/analysis';
import { solveAim } from '../src/physics/solver';
import { airDensity } from '../src/physics/atmosphere';
import { buildSpinVector, decomposeSpin, efficiencyFromGyro, axisToClock } from '../src/physics/spin';
import { releaseFromArm, armFromRelease } from '../src/physics/release';
import { FT, MPH, RPM, IN, DEG } from '../src/physics/units';
import { G, PLATE_FRONT_Y, RUBBER_TO_APEX } from '../src/physics/constants';
import { norm, unit } from '../src/physics/vec3';
import type { PitchParams } from '../src/physics/types';
import { applyPreset } from '../src/physics/pitchTypes';

const base = (): PitchParams => defaultPitch();
const last = (t: ReturnType<typeof simulate>) => t.samples[t.samples.length - 1];

describe('Magnus 力', () => {
  it('無旋轉時 Magnus 力為零', () => {
    const p = { ...base(), spinRate: 0 };
    const env = makeEnv(p);
    const { vel } = initialState(p);
    const a = accelerations(env, 0, vel, 0);
    expect(norm(a.aM)).toBe(0);
    const tr = simulate(p);
    for (const s of tr.samples) expect(norm(s.aM)).toBe(0);
  });

  it('純陀螺旋轉（ω ∥ v）在基礎 Magnus 模型中不產生升力', () => {
    const p = { ...base(), gyroAngle: 90, hAngle: 0, vAngle: 0 };
    const env = makeEnv(p);
    const { vel } = initialState(p);
    const a = accelerations(env, 0, vel, 0);
    expect(norm(a.aM)).toBeLessThan(1e-9);
    // 飛行中 ω 固定於空間、v 因重力偏轉數度，才會出現與錯位角成正比的小橫向分量；其量級遠小於全有效旋轉
    const tr = simulate(p);
    const maxM = Math.max(...tr.samples.map((s) => norm(s.aM)));
    const full = norm(accelerations(makeEnv({ ...p, gyroAngle: 0 }), 0, initialState(p).vel, 0).aM);
    expect(maxM).toBeLessThan(0.25 * full);
  });

  it('後旋與前旋產生相反方向的垂直作用力', () => {
    const mk = (axis: number) => {
      const p = { ...base(), spinAxis: axis, gyroAngle: 0 };
      const env = makeEnv(p);
      const { vel } = initialState(p);
      return accelerations(env, 0, vel, 0).aM;
    };
    const back = mk(180);
    const top = mk(0);
    expect(back[2]).toBeGreaterThan(3); // 後旋向上
    expect(top[2]).toBeLessThan(-3); // 前旋向下
    expect(back[2] / -top[2]).toBeCloseTo(1, 2);
  });

  it('側旋（90°）向 +x（捕手右）；270° 向 −x', () => {
    const mk = (axis: number) => {
      const p = { ...base(), spinAxis: axis, gyroAngle: 0, hAngle: 0, vAngle: 0 };
      return accelerations(makeEnv(p), 0, initialState(p).vel, 0).aM;
    };
    expect(mk(90)[0]).toBeGreaterThan(3);
    expect(mk(270)[0]).toBeLessThan(-3);
  });

  it('右投手典型四縫線速球（約 210°）往臂側（−x）跑並上浮', () => {
    const tr = simulate(base());
    const m = analyze(base(), tr, defaultSettings());
    expect(m.hb).toBeLessThan(0);
    expect(m.ivb).toBeGreaterThan(0.2);
    expect(m.hbArmSide).toBeGreaterThan(0);
  });

  it('旋轉軸向量與有效旋轉 / 陀螺角自洽：e = cos γ，且可由 ω 反解', () => {
    const vHat = unit([0.02, -1, -0.03]);
    for (const [axis, gyro] of [[210, 23], [40, -50], [180, 0], [90, 70]] as const) {
      const w = buildSpinVector(vHat, 2300 * RPM, axis, gyro);
      const d = decomposeSpin(w, vHat);
      expect(d.total).toBeCloseTo(2300 * RPM, 6);
      expect(d.efficiency).toBeCloseTo(efficiencyFromGyro(gyro), 9);
      expect(d.gyroAngle).toBeCloseTo(gyro, 6);
      if (Math.abs(gyro) < 89) expect(d.axisDeg).toBeCloseTo(axis, 6);
    }
    expect(axisToClock(180)).toBe('12:00');
    expect(axisToClock(0)).toBe('6:00');
    expect(axisToClock(210)).toBe('1:00');
  });

  it('setParam：有效旋轉與陀螺角雙向一致', () => {
    let p = base();
    p = setParam(p, 'efficiency', 80);
    expect(efficiencyFromGyro(p.gyroAngle)).toBeCloseTo(0.8, 9);
    p = setParam(p, 'gyroAngle', 60);
    expect(efficiencyFromGyro(p.gyroAngle)).toBeCloseTo(0.5, 9);
    p = setParam(p, 'efficiency', 100);
    expect(p.gyroAngle).toBeCloseTo(0, 9);
  });
});

describe('無阻力時等同拋體運動', () => {
  it('C_D = 0、無旋轉、無風 → 解析解（位置誤差 < 1e-9 m）', () => {
    const p: PitchParams = { ...base(), spinRate: 0, adv: { ...base().adv, dragCoeff: 0 } };
    const tr = simulate(p, { dt: 0.002 });
    const { pos, vel } = initialState(p);
    for (const s of tr.samples) {
      expect(s.p[0]).toBeCloseTo(pos[0] + vel[0] * s.t, 9);
      expect(s.p[1]).toBeCloseTo(pos[1] + vel[1] * s.t, 9);
      expect(s.p[2]).toBeCloseTo(pos[2] + vel[2] * s.t - 0.5 * G * s.t * s.t, 9);
    }
    // 終點恰在平面上，飛行時間 = Δy / |vy|
    expect(last(tr).p[1]).toBeCloseTo(PLATE_FRONT_Y, 10);
    expect(tr.tFlight).toBeCloseTo((pos[1] - PLATE_FRONT_Y) / -vel[1], 9);
  });

  it('有阻力時球速下降，且終點速度損失合理（95 mph 約 7–11 mph）', () => {
    const p = base();
    const m = analyze(p, simulate(p), defaultSettings());
    const lossMph = m.velocityLoss / MPH;
    expect(lossMph).toBeGreaterThan(7);
    expect(lossMph).toBeLessThan(11);
  });
});

describe('Extension', () => {
  it('縱向出手座標 = 60.5 ft − Extension（不重複計算）', () => {
    const p = base();
    expect(initialState(p).pos[1]).toBeCloseTo(RUBBER_TO_APEX - 6.5 * FT, 12);
    const q = setParam(p, 'extension', 7.5);
    expect(initialState(q).pos[1]).toBeCloseTo(RUBBER_TO_APEX - 7.5 * FT, 12);
  });

  it('其他條件相同時，增加 Extension 縮短飛行距離與飛行時間', () => {
    const p1 = setParam(base(), 'extension', 5.5);
    const p2 = setParam(base(), 'extension', 7.5);
    const t1 = simulate(p1);
    const t2 = simulate(p2);
    const d1 = t1.samples[0].p[1] - last(t1).p[1];
    const d2 = t2.samples[0].p[1] - last(t2).p[1];
    expect(d2).toBeLessThan(d1);
    expect(t2.tFlight).toBeLessThan(t1.tFlight);
  });
});

describe('數值收斂', () => {
  it('RK4：縮小步長誤差迅速下降（≈ O(dt⁴)），1 ms 與 0.05 ms 差異 < 0.01 mm', () => {
    const p = base();
    const ref = last(simulate(p, { dt: 0.00005 }));
    const err = (dt: number) => {
      const e = last(simulate(p, { dt }));
      return Math.hypot(e.p[0] - ref.p[0], e.p[1] - ref.p[1], e.p[2] - ref.p[2]);
    };
    const e8 = err(0.008);
    const e4 = err(0.004);
    const e2 = err(0.002);
    const e1 = err(0.001);
    expect(e1).toBeLessThan(1e-5);
    expect(e1).toBeLessThanOrEqual(e2 + 1e-12);
    expect(e2).toBeLessThanOrEqual(e4 + 1e-12);
    expect(e4).toBeLessThanOrEqual(e8 + 1e-12);
    // 四階收斂：步長減半 → 誤差至少縮小 4 倍（保守）
    if (e4 > 1e-9) expect(e8 / e4).toBeGreaterThan(4);
  });
});

describe('座標與鏡射', () => {
  it('投手慣用手鏡射 → 完全鏡像的球路（x → −x，y、z 不變）', () => {
    const R = base();
    const L = setHand(R, 'L');
    const a = last(simulate(R));
    const b = last(simulate(L));
    expect(b.p[0]).toBeCloseTo(-a.p[0], 8);
    expect(b.p[1]).toBeCloseTo(a.p[1], 10);
    expect(b.p[2]).toBeCloseTo(a.p[2], 8);
  });

  it('Arm Angle ↔ 出手點幾何雙向一致', () => {
    const p = base();
    for (const ang of [-30, 0, 25, 60, 85]) {
      const q = setParam(p, 'armAngle', ang);
      const r = releaseFromArm(q);
      expect(q.releaseHeight).toBeCloseTo(r.z, 12);
      expect(q.releaseSide).toBeCloseTo(r.x, 12);
      expect(armFromRelease(q)).toBeCloseTo(ang, 6);
    }
    // 手動模式：修改出手高度不應改變 armMode 以外的幾何，且 arm angle 由出手點推得
    const m = setParam(p, 'releaseHeight', 6.5);
    expect(m.armMode).toBe('manual');
    expect(m.armAngle).toBeCloseTo(armFromRelease(m), 9);
  });

  it('風向：0° 吹向 center field（逆風 → 球速降低更多）、180° 順風', () => {
    const head = { ...base(), adv: { ...base().adv, windSpeed: 10, windDirection: 0 } };
    const tail = { ...base(), adv: { ...base().adv, windSpeed: 10, windDirection: 180 } };
    const calm = base();
    const s = (p: PitchParams) => norm(last(simulate(p)).v);
    expect(s(head)).toBeLessThan(s(calm));
    expect(s(tail)).toBeGreaterThan(s(calm));
  });
});

describe('空氣密度', () => {
  it('標準乾空氣 15 °C、101325 Pa → 1.225 kg/m³', () => {
    expect(airDensity(15, 101325, 0)).toBeCloseTo(1.225, 3);
  });
  it('濕空氣密度較低、溫度越高密度越低', () => {
    expect(airDensity(20, 101325, 1)).toBeLessThan(airDensity(20, 101325, 0));
    expect(airDensity(35, 101325, 0.5)).toBeLessThan(airDensity(10, 101325, 0.5));
  });
});

describe('IVB / HB 定義', () => {
  it('IVB 為有旋轉減無旋轉軌跡在同一平面的差；無旋轉時為 0', () => {
    const p = base();
    const tr = simulate(p);
    const m = analyze(p, tr, defaultSettings());
    const sl = last(simulate(spinlessParams(p)));
    expect(m.ivb).toBeCloseTo(last(tr).p[2] - sl.p[2], 12);
    const m0 = analyze({ ...p, spinRate: 0 }, simulate({ ...p, spinRate: 0 }), defaultSettings());
    expect(Math.abs(m0.ivb)).toBeLessThan(1e-12);
    expect(Math.abs(m0.hb)).toBeLessThan(1e-12);
  });
  it('總下墜（含重力）> IVB 修正：totalDrop = 直線 z − 進壘 z，且大於 0', () => {
    const p = base();
    const m = analyze(p, simulate(p), defaultSettings());
    expect(m.totalDrop).toBeGreaterThan(0);
    expect(m.totalDrop).toBeCloseTo(m.straight.z - m.plateZ, 12);
    // 無旋轉總下墜 = 無旋轉 z 與直線差，必大於有後旋球的總下墜
    expect(m.straight.z - m.spinless.z).toBeGreaterThan(m.totalDrop);
  });
  it('飛行中旋轉圈數 ≈ 轉速 × 飛行時間（含轉速衰減）', () => {
    const p = base();
    const m = analyze(p, simulate(p), defaultSettings());
    const upper = (p.spinRate / (2 * Math.PI)) * m.flightTime;
    expect(m.rotations).toBeLessThanOrEqual(upper);
    expect(m.rotations).toBeGreaterThan(upper * 0.97);
  });
});

describe('Target Location 求解', () => {
  it('反求出手角度後，積分得到的進壘位置命中目標（< 0.1 mm）', () => {
    const set = defaultSettings();
    const y = planeY(set.plateRef);
    for (const id of ['FF', 'CU', 'SL', 'CH']) {
      let p = applyPreset(base(), id);
      for (const target of [{ x: 0.2, z: 3.0 * FT }, { x: -0.25, z: 1.8 * FT }]) {
        const r = solveAim(p, target, y, 0.001);
        expect(r.converged).toBe(true);
        const q = { ...p, vAngle: r.vAngle, hAngle: r.hAngle };
        const e = last(simulate(q, { yPlane: y }));
        expect(Math.hypot(e.p[0] - target.x, e.p[2] - target.z)).toBeLessThan(1e-4);
      }
    }
  });
});

describe('其他', () => {
  it('蝴蝶球模型以種子重現；不同種子路徑不同', () => {
    const k = (seed: number) => ({ ...applyPreset(base(), 'KN'), adv: { ...applyPreset(base(), 'KN').adv, knuckleSeed: seed } });
    const a = last(simulate(k(3))).p;
    const b = last(simulate(k(3))).p;
    const c = last(simulate(k(4))).p;
    expect(a).toEqual(b);
    expect(Math.hypot(a[0] - c[0], a[2] - c[2])).toBeGreaterThan(1e-3);
  });
  it('timeAtY / sampleAt 與軌跡一致', () => {
    const tr = simulate(base());
    const t = timeAtY(tr, 10 * FT)!;
    expect(sampleAt(tr, t).p[1]).toBeCloseTo(10 * FT, 7);
  });
  it('單位換算', () => {
    expect(95 * MPH).toBeCloseTo(42.4688, 4);
    expect(2400 * RPM).toBeCloseTo(251.327, 2);
    expect(17 * IN).toBeCloseTo(0.4318, 6);
    expect(90 * DEG).toBeCloseTo(Math.PI / 2, 12);
  });
});
