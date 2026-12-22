import { useMemo, useState } from 'react';
import { analyzeTunnel } from '../physics/tunneling';
import { FT, IN } from '../physics/units';
import { useRows } from './hooks';
import { NumberInput } from './widgets';
import { PlotlyChart } from './PlotlyChart';

export function TunnelTab() {
  const rows = useRows().filter((r) => r.entry.visible);
  const [refId, setRefId] = useState<string>('');
  const [thrIn, setThrIn] = useState(3);
  const [decFt, setDecFt] = useState(23.8);
  const ref = rows.find((r) => r.entry.id === refId) ?? rows[0];
  const others = rows.filter((r) => r.entry.id !== ref?.entry.id);

  const res = useMemo(() => others.map((o) => ({ o, t: analyzeTunnel(ref.comp.traj, o.comp.traj, thrIn * IN, decFt * FT) })), [ref, others.length, thrIn, decFt, rows]);

  const timeSeries = useMemo(() => res.map(({ o, t }) => {
    // 同時間（兩球同時出手）的球心間距
    const a = ref.comp.traj, b = o.comp.traj;
    const T = Math.min(a.tFlight, b.tFlight);
    const xs: number[] = [], ys: number[] = [];
    for (let x = 0; x <= T; x += 0.005) {
      const pa = interp(a, x), pb = interp(b, x);
      xs.push(x); ys.push(Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) / IN);
    }
    return { type: 'scatter', mode: 'lines', name: `${ref.entry.name} ↔ ${o.entry.name}`, x: xs, y: ys, line: { color: o.entry.color, width: 2.5 }, _t: t };
  }), [res, ref]);

  const distSeries = useMemo(() => res.map(({ o, t }) => ({
    type: 'scatter', mode: 'lines', name: `${ref.entry.name} ↔ ${o.entry.name}`, x: t.series.dist.map((d) => d / FT), y: t.series.d.map((d) => d / IN), line: { color: o.entry.color, width: 2.5 },
  })), [res, ref]);

  const rel = useMemo(() => [{
    type: 'scatter', mode: 'markers+text', x: rows.map((r) => r.comp.metrics.releasePos[0] / FT), y: rows.map((r) => r.comp.metrics.releasePos[2] / FT),
    text: rows.map((r) => r.entry.name), textposition: 'top center', marker: { size: 13, color: rows.map((r) => r.entry.color), line: { color: '#fff', width: 1 } }, showlegend: false,
    hovertemplate: '%{text}<br>x %{x:.2f} ft, z %{y:.2f} ft<extra></extra>',
  }], [rows]);

  if (rows.length < 2) return <div className="tab-body"><p className="note">Pitch Tunneling 需要至少兩顆「顯示中」的球路。請到「球路比較」分頁新增或複製球路。</p>
    <PlotlyChart data={rel} layout={{ xaxis: { title: '出手 x（ft，捕手視角）' }, yaxis: { title: '出手高度 z（ft）' } }} filename="release-points" height={260} title="出手點（捕手視角）" /></div>;

  return (
    <div className="tab-body">
      <div className="toolbar">
        <label>參考球路 <select value={ref.entry.id} onChange={(e) => setRefId(e.target.value)}>{rows.map((r) => <option key={r.entry.id} value={r.entry.id}>{r.entry.name}</option>)}</select></label>
        <label>隧道門檻 <NumberInput value={thrIn} step={0.1} width={56} onCommit={(v) => setThrIn(Math.max(0.1, v))} /> in</label>
        <label>決策點距離本壘 <NumberInput value={decFt} step={0.1} width={60} onCommit={(v) => setDecFt(Math.max(1, v))} /> ft</label>
        <span className="muted">完整的共用出手點、時間／距離雙基準、視角差、矩陣與最佳化請切換到上方「Pitch Tunneling 共軌分析」。</span>
        <span className="muted">隧道點 = 兩路徑（以相同 y 距離比較）最後一次間距仍 ≤ 門檻的位置；23.8 ft 為常被引用的決策距離（≈ 0.167 s），可自行調整。</span>
      </div>
      <div className="table-wrap">
        <table className="grid">
          <thead><tr><th>比較球路</th><th>出手點差 in（Δx, Δy, Δz）</th><th>隧道點（距本壘 ft）</th><th>隧道點剩餘時間 s（參考 / 比較）</th><th>決策點間距 in</th><th>決策點剩餘時間 s</th><th>進壘間距 in</th></tr></thead>
          <tbody>
            {res.map(({ o, t }) => (
              <tr key={o.entry.id}>
                <td><i className="dot" style={{ background: o.entry.color }} />{o.entry.name}</td>
                <td>{(t.releaseSeparation / IN).toFixed(1)}（{(t.releaseDx / IN).toFixed(1)}, {(t.releaseDy / IN).toFixed(1)}, {(t.releaseDz / IN).toFixed(1)}）</td>
                <td>{t.tunnelDistance === null ? '出手點即已分開' : (t.tunnelDistance / FT).toFixed(1)}</td>
                <td>{t.tunnelTimeA === null ? '—' : `${(ref.comp.traj.tFlight - t.tunnelTimeA!).toFixed(3)} / ${(o.comp.traj.tFlight - t.tunnelTimeB!).toFixed(3)}`}</td>
                <td>{t.decisionSeparation === null ? '—' : (t.decisionSeparation / IN).toFixed(1)}</td>
                <td>{t.decisionTimeLeftA === null ? '—' : `${t.decisionTimeLeftA.toFixed(3)} / ${t.decisionTimeLeftB!.toFixed(3)}`}</td>
                <td>{(t.plateSeparation / IN).toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="chart-row three">
        <PlotlyChart data={timeSeries as any[]} layout={{ xaxis: { title: '出手後時間（s）' }, yaxis: { title: '球心間距（in，同時間）' }, shapes: [{ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: thrIn, y1: thrIn, line: { color: '#ffb703', dash: 'dash' } }] }} filename="tunnel-separation-vs-time" height={260} title="球路間距 vs 時間" />
        <PlotlyChart data={distSeries as any[]} layout={{ xaxis: { title: '距本壘（ft）', autorange: 'reversed' }, yaxis: { title: '球心間距（in，同一 y 平面）' }, shapes: [
          { type: 'line', xref: 'paper', x0: 0, x1: 1, y0: thrIn, y1: thrIn, line: { color: '#ffb703', dash: 'dash' } },
          { type: 'line', yref: 'paper', y0: 0, y1: 1, x0: decFt, x1: decFt, line: { color: '#ff4fd8', dash: 'dot' } }] }} filename="tunnel-separation-vs-distance" height={260} title="球路間距 vs 距離" />
        <PlotlyChart data={rel} layout={{ xaxis: { title: '出手 x（ft，捕手視角）' }, yaxis: { title: '出手高度 z（ft）' } }} filename="release-points" height={260} title="出手點比較（捕手視角）" />
      </div>
    </div>
  );
}

import { sampleAt } from '../physics/analysis';
const interp = (tr: Parameters<typeof sampleAt>[0], t: number) => sampleAt(tr, t).p;
