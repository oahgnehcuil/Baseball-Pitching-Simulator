import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { parseStatcastCSV } from '../src/statcast/parse';
import { validateAgainstStatcast } from '../src/statcast/validate';
import { IN } from '../src/physics/units';

/**
 * 真實 Statcast 資料驗證。真實資料受 MLB 版權保護，不隨專案散布；
 * 設定環境變數 STATCAST_CSV=/path/to/savant.csv 才會執行，否則略過。
 *   STATCAST_CSV=sv.csv npx vitest run tests/real-data.test.ts
 */
const file = process.env.STATCAST_CSV;
describe.skipIf(!file || !existsSync(file))('真實 Statcast 資料（STATCAST_CSV）', () => {
  const load = () => parseStatcastCSV(readFileSync(file!, 'utf8'));
  it('重建（以出手點為錨）與記錄的 plate 位置一致（RMS < 0.25 in）；驗證參考面判斷正確', () => {
    const { pitches, report } = load();
    const v = validateAgainstStatcast(pitches, undefined, { max: 800 });
    expect(report.usableReconstruction).toBeGreaterThan(100);
    expect(v.recRms / IN).toBeLessThan(0.25);
  });
  it('物理模擬（由加速度反推軸向）與記錄的 plate 位置 RMS < 2.5 in，平均偏差 < 1 in', () => {
    const { pitches } = load();
    const v = validateAgainstStatcast(pitches, undefined, { max: 800, axis: 'implied' });
    expect(v.rms / IN).toBeLessThan(2.5);
    expect(Math.abs(v.meanErrX / IN)).toBeLessThan(1);
    expect(Math.abs(v.meanErrZ / IN)).toBeLessThan(1);
  });
});
