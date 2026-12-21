import { simulateEnd } from './engine';
import type { PitchParams } from './types';

export interface AimResult {
  vAngle: number;
  hAngle: number;
  converged: boolean;
  error: number; // m：最終殘差
  iterations: number;
}

/**
 * Target Location Mode：以牛頓法（有限差分 Jacobian + 回溯阻尼）反求出手角度，
 * 使「真實積分得到的球心」在 y = yPlane 平面通過 (target.x, target.z)。
 * 只調整初始投射角度；軌跡一律由物理引擎積分，不修改任何飛行曲線。
 */
export function solveAim(p: PitchParams, target: { x: number; z: number }, yPlane: number, dt = 0.002): AimResult {
  let v = p.vAngle;
  let h = p.hAngle;
  const eval2 = (vv: number, hh: number): [number, number] => {
    const e = simulateEnd({ ...p, vAngle: vv, hAngle: hh }, yPlane, dt);
    return [e.p[0] - target.x, e.p[2] - target.z];
  };
  let r = eval2(v, h);
  let err = Math.hypot(r[0], r[1]);
  let it = 0;
  const tol = 2e-5; // 0.02 mm
  while (err > tol && it < 30) {
    it++;
    const d = 0.02; // 度
    const rv = eval2(v + d, h);
    const rh = eval2(v, h + d);
    // J = [[dx/dv, dx/dh],[dz/dv, dz/dh]]
    const j11 = (rv[0] - r[0]) / d, j12 = (rh[0] - r[0]) / d;
    const j21 = (rv[1] - r[1]) / d, j22 = (rh[1] - r[1]) / d;
    const det = j11 * j22 - j12 * j21;
    if (Math.abs(det) < 1e-14) break;
    const dv = -(j22 * r[0] - j12 * r[1]) / det;
    const dh = -(-j21 * r[0] + j11 * r[1]) / det;
    let step = 1;
    let ok = false;
    for (let k = 0; k < 8; k++) {
      const nv = v + step * dv;
      const nh = h + step * dh;
      const nr = eval2(nv, nh);
      const ne = Math.hypot(nr[0], nr[1]);
      if (ne < err) { v = nv; h = nh; r = nr; err = ne; ok = true; break; }
      step *= 0.5;
    }
    if (!ok) break;
  }
  return { vAngle: v, hAngle: h, converged: err <= tol * 5, error: err, iterations: it };
}
