import { useMemo } from 'react';
import { planePoints } from '../../physics/tunnelLab';
import { PLATE_HALF_WIDTH } from '../../physics/constants';
import { FT, IN } from '../../physics/units';
import { useCursor } from '../../state/cursor';
import { useStore } from '../../state/store';
import { PlotlyChart } from '../PlotlyChart';
import { PAIR_COLORS, useLabAnalysis, type PairEntry } from './hooks';
import { pairLabel } from './LabMetricsTab';

type Mode = 'time' | 'distance';

/** 圖表：在圖上移動游標，三維場景與打者視角圖會同步顯示對應位置的棒球 */
export function LabChartsTab() {
  const { chartPairs, visible, cfg } = useLabAnalysis();
  const setCursor = useCursor((s) => s.setCursor);
  const settings = useStore((s) => s.settings);
  const thr = cfg.thresholds;

  const hover = (mode: Mode) => (x: number | null) => setCursor(x == null ? null : { mode, coord: mode === 'time' ? x : x * FT });

  const line = (p: PairEntry, k: number, mode: Mode, y: (s: PairEntry['analysis']['series']['time']) => number[], extra: Record<string, unknown> = {}) => {
    const s = p.analysis.series[mode];
    return {
      type: 'scatter', mode: 'lines', name: pairLabel(p), x: s.x.map((v) => (mode === 'time' ? v : v / FT)), y: y(s),
      line: { color: PAIR_COLORS[k % PAIR_COLORS.length], width: 2.4 }, hovertemplate: '%{y:.2f}<extra>' + pairLabel(p) + '</extra>', ...extra,
    };
  };
  const hline = (v: number) => ({ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: v, y1: v, line: { color: '#ffb703', dash: 'dash', width: 1 } });
  const tunnelLine = { type: 'line', yref: 'paper', y0: 0, y1: 1, x0: cfg.tunnelDist / FT, x1: cfg.tunnelDist / FT, line: { color: '#ff4fd8', dash: 'dot', width: 1.5 } };

  const distSep = useMemo(() => chartPairs.flatMap((p, k) => {
    const cross = p.analysis.metrics.distance.crossings.filter((c) => c.found);
    return [
      line(p, k, 'distance', (s) => s.sep.map((v) => v / IN)),
      { type: 'scatter', mode: 'markers', showlegend: false, x: cross.map((c) => c.distA! / FT), y: cross.map((c) => c.threshold / IN), marker: { color: PAIR_COLORS[k % PAIR_COLORS.length], size: 9, symbol: 'diamond', line: { color: '#fff', width: 1 } }, hovertemplate: '首次超過 %{y:.1f} in：距本壘 %{x:.1f} ft<extra></extra>' },
    ];
  }), [chartPairs]);  // eslint-disable-line react-hooks/exhaustive-deps
  const timeSep = useMemo(() => chartPairs.flatMap((p, k) => [
    line(p, k, 'time', (s) => s.sep.map((v) => v / IN)),
    line(p, k, 'time', (s) => s.lateral.map((v) => v / IN), { showlegend: false, line: { color: PAIR_COLORS[k % PAIR_COLORS.length], width: 1.4, dash: 'dot' }, name: `${pairLabel(p)}（x-z 橫向）` }),
  ]), [chartPairs]);  // eslint-disable-line react-hooks/exhaustive-deps
  const angTime = useMemo(() => chartPairs.map((p, k) => line(p, k, 'time', (s) => s.ang.map((v) => (v * 180) / Math.PI))), [chartPairs]);  // eslint-disable-line react-hooks/exhaustive-deps
  const dxDist = useMemo(() => chartPairs.map((p, k) => line(p, k, 'distance', (s) => s.dx.map((v) => v / IN))), [chartPairs]);  // eslint-disable-line react-hooks/exhaustive-deps
  const dzDist = useMemo(() => chartPairs.map((p, k) => line(p, k, 'distance', (s) => s.dz.map((v) => v / IN))), [chartPairs]);  // eslint-disable-line react-hooks/exhaustive-deps

  const planeChart = (dist: number, withZone: boolean) => {
    const pts = planePoints(visible.map((r) => r.comp.traj), dist);
    const traces: any[] = [];
    for (let i = 0; i < visible.length; i++) for (let j = i + 1; j < visible.length; j++) {
      if (visible.length > 4 && visible[i].entry.id !== useLabRef()) continue;
      const a = pts[i], b = pts[j];
      traces.push({ type: 'scatter', mode: 'lines+text', showlegend: false, x: [a.x / FT, b.x / FT], y: [a.z / FT, b.z / FT], line: { color: '#9aa7b4', width: 1, dash: 'dot' },
        text: ['', `${(Math.hypot(a.x - b.x, a.z - b.z) / IN).toFixed(1)} in`], textposition: 'top center', hoverinfo: 'skip' });
    }
    traces.push({
      type: 'scatter', mode: 'markers+text', showlegend: false, x: pts.map((p) => p.x / FT), y: pts.map((p) => p.z / FT), text: visible.map((r) => r.entry.name), textposition: 'bottom center',
      marker: { size: 13, color: visible.map((r) => r.entry.color), line: { color: '#fff', width: 1 } }, hovertemplate: '%{text}<br>x %{x:.2f} ft, z %{y:.2f} ft<extra></extra>',
    });
    const shapes: any[] = withZone ? [{ type: 'rect', x0: -PLATE_HALF_WIDTH / FT, x1: PLATE_HALF_WIDTH / FT, y0: settings.szBot / FT, y1: settings.szTop / FT, line: { color: '#e6edf3', width: 1.5 } }] : [];
    return { traces, shapes };
  };
  const tunnelPlane = useMemo(() => planeChart(cfg.tunnelDist, false), [visible, cfg.tunnelDist]);  // eslint-disable-line react-hooks/exhaustive-deps
  const platePlane = useMemo(() => planeChart(0, true), [visible, settings]);  // eslint-disable-line react-hooks/exhaustive-deps

  if (visible.length < 2) return <div className="tab-body"><p className="note">需要至少兩顆「顯示中」的球路。</p></div>;
  const xDistAxis = { title: '距本壘參考面的縱向距離（ft，由出手點向本壘）', autorange: 'reversed' };
  const xTimeAxis = { title: '出手後時間（s）' };
  return (
    <div className="tab-body">
      {visible.length > 4 && <p className="note">球路超過 4 顆：圖表只畫「參考球 ↔ 其他」的配對；完整配對請看「比較矩陣」。</p>}
      <p className="note">把游標移到圖上，3D 場景與打者視角圖會同步顯示對應時間／距離的棒球。距離圖的一個 x 位置代表「兩球各自抵達該縱向距離」的時刻。橫向／垂直間距為有號值（B − A；+x 向捕手右、+z 向上）。</p>
      <div className="chart-row three">
        <PlotlyChart data={distSep as any[]} onHoverX={hover('distance')} layout={{ hovermode: 'x unified', xaxis: xDistAxis, yaxis: { title: '球心間距（in，距離基準）', rangemode: 'tozero' }, shapes: [...thr.map((t) => hline(t / IN)), tunnelLine] }} filename="tunnel-separation-vs-distance" height={280} title="球路間距 vs 距本壘距離" />
        <PlotlyChart data={timeSep as any[]} onHoverX={hover('time')} layout={{ hovermode: 'x unified', xaxis: xTimeAxis, yaxis: { title: '球心間距（in，時間基準；實線三維、點線 x-z）', rangemode: 'tozero' }, shapes: thr.map((t) => hline(t / IN)) }} filename="tunnel-separation-vs-time" height={280} title="球路間距 vs 時間" />
        <PlotlyChart data={angTime as any[]} onHoverX={hover('time')} layout={{ hovermode: 'x unified', xaxis: xTimeAxis, yaxis: { title: '打者眼睛的視角差（°）', rangemode: 'tozero' } }} filename="visual-angular-separation-vs-time" height={280} title="視角差 vs 時間" />
      </div>
      <div className="chart-row three">
        <PlotlyChart data={dxDist as any[]} onHoverX={hover('distance')} layout={{ hovermode: 'x unified', xaxis: xDistAxis, yaxis: { title: '水平間距 Δx（in，B − A）' }, shapes: [tunnelLine] }} filename="horizontal-separation-vs-distance" height={280} title="水平間距 vs 距離" />
        <PlotlyChart data={dzDist as any[]} onHoverX={hover('distance')} layout={{ hovermode: 'x unified', xaxis: xDistAxis, yaxis: { title: '垂直間距 Δz（in，B − A）' }, shapes: [tunnelLine] }} filename="vertical-separation-vs-distance" height={280} title="垂直間距 vs 距離" />
        <PlotlyChart data={tunnelPlane.traces} layout={{ xaxis: { title: 'x（ft，捕手視角）' }, yaxis: { title: 'z（ft）', scaleanchor: 'x' }, shapes: tunnelPlane.shapes }} filename="tunnel-plane-positions" height={280} title={`共軌分析平面上的球位置（距本壘 ${(cfg.tunnelDist / FT).toFixed(1)} ft）`} />
      </div>
      <div className="chart-row">
        <PlotlyChart data={platePlane.traces} layout={{ xaxis: { title: 'x（ft，捕手視角）' }, yaxis: { title: 'z（ft）', scaleanchor: 'x' }, shapes: platePlane.shapes }} filename="plate-separation" height={300} title="本壘板上的球路分離（捕手視角）" />
        <p className="note">本壘板上的球路分離：各球抵達本壘參考面時的球心位置；虛線標示兩兩間距。矩形為好球帶（寬 17 in；上下緣於主設定）。</p>
      </div>
    </div>
  );
}

import { useLab } from '../../state/lab';
const useLabRef = () => useLab.getState().refId;
