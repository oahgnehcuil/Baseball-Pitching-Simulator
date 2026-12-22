import { useState } from 'react';
import type { PairMetrics } from '../../physics/tunnelLab';
import { FT, IN, MPH } from '../../physics/units';
import { useLab } from '../../state/lab';
import { Segmented } from '../widgets';
import { useLabAnalysis } from './hooks';

type MetricId = 'tunnelSep' | 'plateSep' | 'post' | 'ratio' | 'angTunnel' | 'angPlate' | 'growth' | 'dT' | 'dV';

const METRICS: { id: MetricId; label: string; signed?: boolean; fmt: (m: PairMetrics, mode: 'time' | 'distance') => number | null; unit: string; digits: number; good: 'low' | 'high' | 'none' }[] = [
  { id: 'tunnelSep', label: '共軌平面間距', fmt: (m, k) => m[k].tunnelSep / IN, unit: 'in', digits: 2, good: 'low' },
  { id: 'plateSep', label: '本壘間距', fmt: (m, k) => m[k].plateSep / IN, unit: 'in', digits: 2, good: 'high' },
  { id: 'post', label: '共軌後間距增加量', fmt: (m, k) => m[k].postTunnelSep / IN, unit: 'in', digits: 2, good: 'high' },
  { id: 'ratio', label: 'Tunneling Ratio', fmt: (m, k) => m[k].ratio.value, unit: '×', digits: 2, good: 'high' },
  { id: 'angTunnel', label: '共軌平面視角差', fmt: (m, k) => (m[k].angTunnel * 180) / Math.PI, unit: '°', digits: 3, good: 'low' },
  { id: 'angPlate', label: '本壘視角差', fmt: (m, k) => (m[k].angPlate * 180) / Math.PI, unit: '°', digits: 2, good: 'high' },
  { id: 'growth', label: '間距成長率', fmt: (m, k) => (k === 'time' ? m[k].growthRate / IN : (m[k].growthRate * FT) / IN), unit: 'in/s（時間）、in/ft（距離）', digits: 2, good: 'high' },
  { id: 'dT', label: '飛行時間差（B − A）', signed: true, fmt: (m) => m.flightTimeDiff * 1000, unit: 'ms', digits: 1, good: 'none' },
  { id: 'dV', label: '出手球速差（B − A）', signed: true, fmt: (m) => m.releaseSpeedDiff / MPH, unit: 'mph', digits: 1, good: 'none' },
];

/** 所有配對的比較矩陣：點格子即可選為「目前配對」 */
export function LabMatrixTab() {
  const { visible, allPairs } = useLabAnalysis();
  const [metric, setMetric] = useState<MetricId>('plateSep');
  const [mode, setMode] = useState<'time' | 'distance'>('distance');
  const setPair = useLab((s) => s.setPair);
  const def = METRICS.find((m) => m.id === metric)!;
  if (visible.length < 2) return <div className="tab-body"><p className="note">需要至少兩顆「顯示中」的球路。</p></div>;

  const get = (i: number, j: number): number | null => {
    const lo = Math.min(i, j), hi = Math.max(i, j);
    const cell = allPairs.find((p) => p.ia === lo && p.ib === hi);
    if (!cell) return null;
    const v = def.fmt(cell.analysis.metrics, mode);
    return v === null ? null : def.signed && i > j ? -v : v;
  };
  const vals = allPairs.map((p) => def.fmt(p.analysis.metrics, mode)).filter((v): v is number => v !== null).map((v) => Math.abs(v));
  const max = Math.max(1e-9, ...vals);
  const bg = (v: number | null) => {
    if (v === null) return undefined;
    const t = Math.min(1, Math.abs(v) / max);
    const hue = def.good === 'none' ? 210 : def.good === 'high' ? 140 : 0; // 綠＝好分離，紅＝小間距（依指標）
    return `hsla(${hue}, 65%, 45%, ${0.12 + 0.55 * t})`;
  };
  const best = (() => {
    if (def.good === 'none' || !allPairs.length) return null;
    const sorted = [...allPairs].filter((p) => def.fmt(p.analysis.metrics, mode) !== null).sort((a, b) => (def.fmt(a.analysis.metrics, mode)! - def.fmt(b.analysis.metrics, mode)!) * (def.good === 'high' ? -1 : 1));
    return sorted[0] ?? null;
  })();

  return (
    <div className="tab-body">
      <div className="toolbar">
        <label>指標 <select value={metric} onChange={(e) => setMetric(e.target.value as MetricId)} aria-label="矩陣指標">{METRICS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
        <Segmented value={mode} onChange={setMode} options={[{ id: 'distance', label: '距離基準' }, { id: 'time', label: '時間基準' }]} />
        <span className="muted">單位：{def.unit}。{def.signed ? '有號：列 − 欄（對角線右上為 欄 − 列）。' : '矩陣對稱。'}點格子 → 設為目前配對。</span>
      </div>
      <div className="table-wrap">
        <table className="grid matrix" data-testid="pair-matrix">
          <thead><tr><th />{visible.map((r) => <th key={r.entry.id}><i className="dot" style={{ background: r.entry.color }} />{r.entry.name}</th>)}</tr></thead>
          <tbody>
            {visible.map((a, i) => (
              <tr key={a.entry.id}>
                <th><i className="dot" style={{ background: a.entry.color }} />{a.entry.name}</th>
                {visible.map((b, j) => {
                  if (i === j) return <td key={b.entry.id} className="diag">—</td>;
                  const v = get(i, j);
                  return (
                    <td key={b.entry.id} style={{ background: bg(v), cursor: 'pointer' }} onClick={() => setPair(a.entry.id, b.entry.id)} title={`${a.entry.name} ↔ ${b.entry.name}`}>
                      {v === null ? (mode && metric === 'ratio' ? '∞ / —' : '—') : `${def.signed && v >= 0 ? '+' : ''}${v.toFixed(def.digits)}`}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {best && <p className="note">依「{def.label}」{def.good === 'high' ? '最大' : '最小'}的配對：<b>{best.a.entry.name} ↔ {best.b.entry.name}</b>（{def.fmt(best.analysis.metrics, mode)!.toFixed(def.digits)} {def.unit.split('、')[0]}）。{metric === 'ratio' ? 'Tunneling Ratio 的分母（共軌間距）< 0.01 in 時顯示 ∞ 或 —。' : ''}</p>}
    </div>
  );
}
