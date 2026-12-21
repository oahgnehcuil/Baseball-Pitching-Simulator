/**
 * 以 Baseball Savant 逐球 CSV 驗證物理模擬。
 *
 *   npm run validate -- path/to/savant.csv [--max 500] [--implied-axis]
 *
 * 沒有指定檔案時，改用「合成」資料（由本模擬器產生，僅示範流程，不是 MLB 資料）。
 */
import { readFileSync } from 'node:fs';
import { parseStatcastCSV } from '../src/statcast/parse';
import { makeSyntheticCSV } from '../src/statcast/synthetic';
import { validateAgainstStatcast } from '../src/statcast/validate';
import { IN } from '../src/physics/units';

const args = process.argv.slice(2);
const maxIdx = args.indexOf('--max');
const max = maxIdx >= 0 ? Number(args[maxIdx + 1]) : 500;
const file = args.find((a: string, i: number) => !a.startsWith('--') && args[i - 1] !== '--max');
const synthetic = !file;
const text = file ? readFileSync(file, 'utf8') : makeSyntheticCSV(200, 7, 2025);
const { pitches, report } = parseStatcastCSV(text);

console.log(synthetic ? '※ 未提供 CSV，使用合成資料（非真實 MLB 資料）' : `檔案：${file}`);
console.log(`列數 ${report.totalRows}，可重建 ${report.usableReconstruction}，年份 ${report.years.join(',') || '未知'}`);
for (const n of [...report.plateRefNotes, ...report.unitNotes, ...report.warnings]) console.log(' -', n);
const axis = args.includes('--implied-axis') ? 'implied' : 'reported';
const v = validateAgainstStatcast(pitches, undefined, { max, axis });
console.log(`旋轉軸來源：${axis === 'implied' ? '由實測加速度方向反推（吸收 SSW 等）' : 'CSV 的 spin_axis'}`);
const i = (m: number) => (m / IN).toFixed(2);
console.log(`\n驗證 ${v.n} 球（略過 ${v.skipped}）`);
console.log(`模擬 vs 記錄 plate 位置：RMS ${i(v.rms)} in，中位數 ${i(v.median)} in，95% ${i(v.p95)} in，最大 ${i(v.max)} in`);
console.log(`平均偏差 (x,z)：${i(v.meanErrX)}, ${i(v.meanErrZ)} in`);
console.log(`重建（出手點錨定）vs 記錄 plate：RMS ${i(v.recRms)} in，中位數 ${i(v.recMedian)} in`);
console.log(`隱含有效旋轉 > 100% 的比例：${(v.clippedFraction * 100).toFixed(1)}%`);
for (const [k, b] of Object.entries(v.byType)) console.log(`  ${k.padEnd(4)} n=${String(b.n).padStart(4)}  RMS ${i(b.rms)} in   |回報軸 − 隱含軸| 平均 ${b.axisAbs.toFixed(1)}°`);
