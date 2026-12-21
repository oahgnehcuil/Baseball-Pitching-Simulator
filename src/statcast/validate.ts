import { simulate } from '../physics/engine';
import { defaultPitch } from '../physics/params';
import type { PitchParams } from '../physics/types';
import { IN } from '../physics/units';
import { hasReconstructionData, impliedSpin, paramsFromRow, plateAtPlane, recordedPlateY, reconstructTrajectory } from './reconstruct';
import type { StatcastPitch } from './parse';

export interface PitchValidation {
  row: number;
  label: string;
  year: number | null;
  errX: number; // m：模擬 − 觀測（捕手視角 x）
  errZ: number;
  err3: number; // 平面內誤差
  recErr: number; // 重建（以 release 為錨）的 plate 位置 − 記錄的 plate，m
  clipped: boolean;
  impliedEff: number;
  axisDiff: number; // 度：CSV 回報的 spin_axis − 由實測 Magnus 加速度反推的軸向（−180..180）
}

export interface ValidationSummary {
  n: number;
  skipped: number;
  meanErrX: number;
  meanErrZ: number;
  rms: number; // m
  median: number;
  p95: number;
  max: number;
  recRms: number;
  recMedian: number;
  clippedFraction: number;
  perPitch: PitchValidation[];
  byType: Record<string, { n: number; rms: number; axisAbs: number }>;
  axis: 'reported' | 'implied';
}

const q = (sorted: number[], p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : NaN;

/**
 * 以真實 Statcast 資料驗證物理模擬：
 *  - 初始位置/速度：由該球的 9 參數擬合外推到出手點；轉速、軸向取自 CSV；有效旋轉為「模型隱含」（由實測加速度反推）。
 *  - 以 RK4 積分到該球 plate_x/plate_z 所在的參考面（舊制本壘板前緣 / 2026 起中線），與 CSV 記錄的位置比較。
 *  - 另外檢查「重建」軌跡（以 release_pos 為錨）與記錄 plate 的差。
 * 因有效旋轉來自同一筆加速度，這是「模型封閉性」檢驗（阻力、重力、積分、座標與單位是否自洽），
 * 而非對 C_L 係數的獨立檢驗；C_L 的健全性可看「隱含有效旋轉 > 100%」的比例。
 */
export function validateAgainstStatcast(rows: StatcastPitch[], base: PitchParams = defaultPitch(), opts: { dt?: number; max?: number; axis?: 'reported' | 'implied' } = {}): ValidationSummary {
  const per: PitchValidation[] = [];
  let skipped = 0;
  const use = rows.slice(0, opts.max ?? rows.length);
  for (const r of use) {
    if (!hasReconstructionData(r) || r.plate_x === null || r.plate_z === null || r.p_throws === '' || r.release_spin_rate === null) { skipped++; continue; }
    try {
      const yPlane = recordedPlateY(r.year);
      const p = paramsFromRow(r, base, 'release', { axis: opts.axis });
      const tr = simulate(p, { dt: opts.dt ?? 0.001, yPlane });
      const e = tr.samples[tr.samples.length - 1];
      const ex = e.p[0] - r.plate_x * 0.3048;
      const ez = e.p[2] - r.plate_z * 0.3048;
      const rec = reconstructTrajectory(r, yPlane, 'release');
      const re = rec.samples[rec.samples.length - 1];
      const imp = impliedSpin(r, base)!;
      per.push({
        row: r.row, label: r.pitch_type || r.pitch_name, year: r.year,
        errX: ex, errZ: ez, err3: Math.hypot(ex, ez),
        recErr: Math.hypot(re.p[0] - r.plate_x * 0.3048, re.p[2] - r.plate_z * 0.3048),
        clipped: imp.clipped, impliedEff: imp.rawEfficiency,
        axisDiff: r.spin_axis === null ? NaN : ((r.spin_axis - imp.impliedAxisDeg + 540) % 360) - 180,
      });
    } catch {
      skipped++;
    }
  }
  const errs = per.map((x) => x.err3).sort((a, b) => a - b);
  const rec = per.map((x) => x.recErr).sort((a, b) => a - b);
  const rms = (a: number[]) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / (a.length || 1));
  const byType: ValidationSummary['byType'] = {};
  for (const x of per) {
    const b = (byType[x.label || '?'] ??= { n: 0, rms: 0, axisAbs: 0 });
    b.n++;
    b.rms += x.err3 * x.err3;
    b.axisAbs += Number.isFinite(x.axisDiff) ? Math.abs(x.axisDiff) : 0;
  }
  for (const k of Object.keys(byType)) { byType[k].rms = Math.sqrt(byType[k].rms / byType[k].n); byType[k].axisAbs /= byType[k].n; }
  return {
    n: per.length, skipped,
    meanErrX: per.reduce((s, x) => s + x.errX, 0) / (per.length || 1),
    meanErrZ: per.reduce((s, x) => s + x.errZ, 0) / (per.length || 1),
    rms: rms(errs), median: q(errs, 0.5), p95: q(errs, 0.95), max: errs[errs.length - 1] ?? NaN,
    recRms: rms(rec), recMedian: q(rec, 0.5),
    clippedFraction: per.filter((x) => x.clipped).length / (per.length || 1),
    perPitch: per, byType, axis: opts.axis ?? 'reported',
  };
}

export const formatErrIn = (m: number) => (m / IN).toFixed(2);
export { plateAtPlane };
