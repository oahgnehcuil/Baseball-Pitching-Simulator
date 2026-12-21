import { useMemo, useState } from 'react';
import { IN, FT } from '../physics/units';
import { useStore } from '../state/store';
import { useRows } from './hooks';
import { PlotlyChart } from './PlotlyChart';
import { Segmented, Toggle } from './widgets';

export function MovementTab() {
  const rows = useRows();
  const statcast = useStore((s) => s.statcast);
  const [armSide, setArmSide] = useState(false);
  const [showCsv, setShowCsv] = useState(true);
  const sgn = (h: 'R' | 'L') => (armSide ? (h === 'R' ? -1 : 1) : 1);
  const xTitle = armSide ? '水平位移 HB（in，臂側為正）' : '水平位移 HB（in，捕手視角：右/一壘側為正）';

  const data = useMemo(() => {
    const traces: any[] = [];
    if (showCsv && statcast.pitches.length) {
      const pts = statcast.pitches.filter((p) => p.pfx_x !== null && p.pfx_z !== null).slice(0, 4000);
      const types = [...new Set(pts.map((p) => p.pitch_type || '?'))];
      for (const t of types) {
        const sel = pts.filter((p) => (p.pitch_type || '?') === t);
        traces.push({
          type: 'scattergl', mode: 'markers', name: `CSV ${t}`, x: sel.map((p) => p.pfx_x! * 12 * (armSide ? (p.p_throws === 'R' ? -1 : 1) : 1)), y: sel.map((p) => p.pfx_z! * 12),
          marker: { size: 5, opacity: 0.45 }, hovertemplate: `${t}<br>HB %{x:.1f} in<br>IVB %{y:.1f} in<extra>Savant pfx</extra>`,
        });
      }
    }
    for (const { entry, comp } of rows.filter((r) => r.entry.visible)) {
      traces.push({
        type: 'scatter', mode: 'markers+text', name: entry.name, x: [comp.metrics.hb / IN * sgn(entry.params.hand)], y: [comp.metrics.ivb / IN],
        text: [entry.name], textposition: 'top center', marker: { size: 14, color: entry.color, line: { color: '#fff', width: 1.5 }, symbol: 'diamond' },
        hovertemplate: `${entry.name}<br>HB %{x:.1f} in<br>IVB %{y:.1f} in<extra></extra>`,
      });
    }
    return traces;
  }, [rows, statcast.pitches, showCsv, armSide]);

  const extent = useMemo(() => {
    let m = 24;
    for (const { comp } of rows) m = Math.max(m, Math.abs(comp.metrics.hb / IN) + 6, Math.abs(comp.metrics.ivb / IN) + 6);
    if (showCsv) for (const p of statcast.pitches.slice(0, 4000)) if (p.pfx_x !== null && p.pfx_z !== null) m = Math.max(m, Math.min(60, Math.abs(p.pfx_x * 12) + 4), Math.min(60, Math.abs(p.pfx_z * 12) + 4));
    return Math.ceil(m / 6) * 6;
  }, [rows, statcast.pitches, showCsv]);
  const layout = useMemo(() => ({
    xaxis: { title: xTitle, zeroline: true, range: [-extent, extent] },
    yaxis: { title: '誘導垂直位移 IVB（in）', zeroline: true, range: [-extent, extent] },
    shapes: [{ type: 'circle', xref: 'x', yref: 'y', x0: -12, x1: 12, y0: -12, y1: 12, line: { color: 'rgba(150,150,150,0.4)', dash: 'dot' } }, { type: 'circle', xref: 'x', yref: 'y', x0: -24, x1: 24, y0: -24, y1: 24, line: { color: 'rgba(150,150,150,0.3)', dash: 'dot' } }],
    showlegend: true,
  }), [xTitle, extent]);

  // 側視與俯視軌跡剖面
  const profile = useMemo(() => {
    const side: any[] = [], top: any[] = [];
    for (const { entry, comp } of rows.filter((r) => r.entry.visible)) {
      const S = comp.traj.samples.filter((_, i) => i % 5 === 0);
      side.push({ type: 'scatter', mode: 'lines', name: entry.name, x: S.map((s) => s.p[1] / FT), y: S.map((s) => s.p[2] / FT), line: { color: entry.color, width: 2.5 } });
      top.push({ type: 'scatter', mode: 'lines', name: entry.name, x: S.map((s) => s.p[1] / FT), y: S.map((s) => s.p[0] / FT), line: { color: entry.color, width: 2.5 }, showlegend: false });
    }
    return { side, top };
  }, [rows]);

  return (
    <div className="tab-body">
      <div className="toolbar">
        <Segmented value={armSide ? 'arm' : 'cat'} onChange={(v) => setArmSide(v === 'arm')} options={[{ id: 'cat', label: 'HB：捕手視角' }, { id: 'arm', label: 'HB：臂側為正' }]} />
        <Toggle label="疊加 CSV 的 pfx_x / pfx_z（Savant 定義）" checked={showCsv} onChange={setShowCsv} disabled={!statcast.pitches.length} />
        <span className="muted">本程式的 HB/IVB = 有旋轉減無旋轉軌跡（同一初始條件、同一平面）；Savant 的 pfx 以另一種參考計算，兩者略有差異。</span>
      </div>
      <div className="chart-row">
        <PlotlyChart data={data} layout={layout} filename="movement-hb-vs-ivb" height={380} title="Horizontal Break vs. Induced Vertical Break" />
        <div className="chart-col">
          <PlotlyChart data={profile.side} layout={{ xaxis: { title: '距本壘 y（ft）', autorange: 'reversed' }, yaxis: { title: '高度 z（ft）' }, showlegend: false }} filename="trajectory-side" height={185} title="側視剖面" />
          <PlotlyChart data={profile.top} layout={{ xaxis: { title: '距本壘 y（ft）', autorange: 'reversed' }, yaxis: { title: 'x（ft，右為正）' }, showlegend: false }} filename="trajectory-top" height={185} title="俯視剖面" />
        </div>
      </div>
    </div>
  );
}
