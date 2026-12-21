import { simulate } from '../physics/engine';
import { defaultPitch, setParam } from '../physics/params';
import { applyPreset, PITCH_PRESETS } from '../physics/pitchTypes';
import { solveAim } from '../physics/solver';
import { PLATE_FRONT_Y, RUBBER_TO_APEX, STATCAST_REF_Y } from '../physics/constants';
import { FT, MPH, RPM } from '../physics/units';
import { toCSV } from './csv';

/**
 * 產生「合成」Statcast 格式資料（絕非真實 MLB 資料）：用本模擬器的引擎積分球路，再像 Statcast 一樣
 * 以 y = 50 ft 為參考的常數加速度二次式擬合，輸出同樣欄位。僅用於示範匯入流程與單元測試。
 * player_name 一律標為 SYNTHETIC。
 */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 對 t∈[0,T] 的樣本做二次最小平方擬合：回傳 [c0,c1,c2]，s(t)=c0+c1 t+c2 t² */
function fitQuad(ts: number[], ys: number[]): [number, number, number] {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], y = ys[i];
    s0 += 1; s1 += t; s2 += t * t; s3 += t ** 3; s4 += t ** 4;
    b0 += y; b1 += y * t; b2 += y * t * t;
  }
  // 解 3x3 正規方程式
  const M = [[s0, s1, s2], [s1, s2, s3], [s2, s3, s4]];
  const B = [b0, b1, b2];
  for (let i = 0; i < 3; i++) {
    let piv = i;
    for (let r = i + 1; r < 3; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    [M[i], M[piv]] = [M[piv], M[i]]; [B[i], B[piv]] = [B[piv], B[i]];
    for (let r = i + 1; r < 3; r++) {
      const f = M[r][i] / M[i][i];
      for (let c = i; c < 3; c++) M[r][c] -= f * M[i][c];
      B[r] -= f * B[i];
    }
  }
  const x = [0, 0, 0];
  for (let i = 2; i >= 0; i--) {
    let s = B[i];
    for (let c = i + 1; c < 3; c++) s -= M[i][c] * x[c];
    x[i] = s / M[i][i];
  }
  return x as [number, number, number];
}

export const SYNTHETIC_HEADER = [
  'pitch_type', 'game_date', 'release_speed', 'release_pos_x', 'release_pos_z', 'player_name', 'pitch_name', 'zone',
  'p_throws', 'plate_x', 'plate_z', 'pfx_x', 'pfx_z', 'vx0', 'vy0', 'vz0', 'ax', 'ay', 'az', 'sz_top', 'sz_bot',
  'effective_speed', 'release_spin_rate', 'release_extension', 'release_pos_y', 'spin_axis', 'arm_angle', 'game_year',
];

export function makeSyntheticCSV(n: number, seed = 1, year = 2025): string {
  const rnd = mulberry32(seed);
  const rows: (string | number)[][] = [SYNTHETIC_HEADER];
  const types = PITCH_PRESETS.filter((p) => !['KN', 'SC', 'CUS'].includes(p.id));
  for (let i = 0; i < n; i++) {
    const pr = types[Math.floor(rnd() * types.length)];
    const hand = rnd() < 0.3 ? 'L' : 'R';
    let p = { ...defaultPitch(), hand: hand as 'R' | 'L' };
    if (hand === 'L') p = { ...p, spinAxis: 360 - p.spinAxis, gyroAngle: -p.gyroAngle };
    p = applyPreset(p, pr.id);
    p = setParam(p, 'speed', pr.mph + (rnd() - 0.5) * 6);
    p = setParam(p, 'spinRate', pr.rpm + (rnd() - 0.5) * 400);
    p = setParam(p, 'efficiency', Math.min(100, Math.max(10, pr.efficiency * 100 + (rnd() - 0.5) * 12)));
    p = setParam(p, 'extension', 5.8 + rnd() * 1.4);
    p = setParam(p, 'armAngle', pr.armAngle + (rnd() - 0.5) * 20);
    const target = { x: (rnd() - 0.5) * 1.4 * FT * 2, z: (1.3 + rnd() * 2.4) * FT };
    const aim = solveAim(p, target, PLATE_FRONT_Y, 0.001);
    p = { ...p, vAngle: aim.vAngle, hAngle: aim.hAngle };
    const tr = simulate(p, { dt: 0.001, yPlane: PLATE_FRONT_Y });
    // y = 50 ft 時刻
    const iRef = tr.samples.findIndex((s) => s.p[1] <= STATCAST_REF_Y);
    const tRef = tr.samples[iRef].t;
    const sub = tr.samples.slice(iRef);
    const ts = sub.map((s) => s.t - tRef);
    const fx = fitQuad(ts, sub.map((s) => s.p[0]));
    const fy = fitQuad(ts, sub.map((s) => s.p[1]));
    const fz = fitQuad(ts, sub.map((s) => s.p[2]));
    const end = tr.samples[tr.samples.length - 1];
    const first = tr.samples[0];
    const toFt = (v: number) => +(v / FT).toFixed(4);
    const sd = (v: number) => +(v / FT).toFixed(3);
    if (!sub.length) throw new Error("no samples after ref");
    const axisNoise = (rnd() - 0.5) * 0;
    rows.push([
      pr.id, `${year}-06-${String(1 + (i % 28)).padStart(2, '0')}`, +(first.v.reduce((s, c) => s + c * c, 0) ** 0.5 / MPH).toFixed(1),
      toFt(first.p[0]), toFt(first.p[2]), 'SYNTHETIC', pr.en, '', hand,
      toFt(end.p[0]), toFt(end.p[2]), '', '', sd(fx[1]), sd(fy[1]), sd(fz[1]), sd(2 * fx[2]), sd(2 * fy[2]), sd(2 * fz[2]),
      3.5, 1.5, '', +(p.spinRate / RPM).toFixed(0), +((RUBBER_TO_APEX - first.p[1]) / FT).toFixed(2), toFt(first.p[1]),
      +(((p.spinAxis + axisNoise) % 360)).toFixed(0), +p.armAngle.toFixed(1), year,
    ]);
  }
  return toCSV(rows);
}
