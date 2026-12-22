import { useState } from 'react';
import { type Crossing, type ModeMetrics, type PairAnalysis } from '../../physics/tunnelLab';
import { FT, IN, MPH } from '../../physics/units';
import { toCSV } from '../../statcast/csv';
import { labFromJSON, labToJSON, useLab } from '../../state/lab';
import { sceneRef } from '../sceneRef';
import { NumberInput, download, downloadDataUrl } from '../widgets';
import { useLabAnalysis, type PairEntry } from './hooks';

const inch = (m: number, d = 2) => `${(m / IN).toFixed(d)} in`;
const deg = (r: number) => `${((r * 180) / Math.PI).toFixed(3)}°`;
const arcmin = (r: number) => `${((r * 180 * 60) / Math.PI).toFixed(1)}′`;

export function ratioText(m: ModeMetrics) {
  if (m.ratio.status === 'ok') return m.ratio.value!.toFixed(2);
  return m.ratio.status === 'inf' ? '∞（共軌間距 < 0.01 in）' : '—（兩者皆 < 0.01 in）';
}

function crossText(c: Crossing, mode: 'time' | 'distance') {
  if (!c.found) return '未超過';
  return mode === 'distance'
    ? `距本壘 ${(c.distA! / FT).toFixed(1)} ft；t = ${c.tA!.toFixed(3)} s（A）/ ${c.tB!.toFixed(3)} s（B）`
    : `t = ${c.tA!.toFixed(3)} s；距本壘 ${(c.distA! / FT).toFixed(1)} ft（A）/ ${(c.distB! / FT).toFixed(1)} ft（B）`;
}

export function pairLabel(p: PairEntry) { return `${p.a.entry.name} ↔ ${p.b.entry.name}`; }

export function LabMetricsTab() {
  const { allPairs, selected, cfg } = useLabAnalysis();
  const lab = useLab();
  if (!selected) {
    return <div className="tab-body"><p className="note">需要至少兩顆「顯示中」的球路才能計算共軌指標。請在左側新增或複製球路，並確認勾選顯示。</p></div>;
  }
  const { metrics: m } = selected.analysis;
  const T = m.time, D = m.distance;
  const ids = allPairs.flatMap((p) => [p.a.entry.id, p.b.entry.id]);
  const uniq = [...new Set(ids)];
  const nameOf = (id: string) => allPairs.map((p) => [p.a, p.b]).flat().find((r) => r.entry.id === id)?.entry.name ?? id;
  const setSel = (a: string, b: string) => { if (a !== b) lab.setPair(a, b); };

  return (
    <div className="tab-body">
      <div className="toolbar">
        <label>球路 A <select value={selected.a.entry.id} onChange={(e) => setSel(e.target.value, selected.b.entry.id)}>{uniq.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}</select></label>
        <label>球路 B <select value={selected.b.entry.id} onChange={(e) => setSel(selected.a.entry.id, e.target.value)}>{uniq.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}</select></label>
        <label>共軌平面距本壘 <NumberInput value={lab.tunnelDistFt} step={0.1} width={60} onCommit={lab.setTunnelDistFt} /> ft</label>
        <ThresholdEditor />
        <EyeEditor />
      </div>
      <p className="note">
        兩種比較方式分開計算。<b>時間基準</b>：兩球同時出手，比較相同時間 t 的球心位置（三維間距，含兩球縱向落差；共軌時刻 = 較快的球抵達共軌平面的時間，本壘 = 較快的球抵達本壘的時間）。
        <b>距離基準</b>：比較兩球抵達相同縱向位置 y 時的位置（Δy = 0，間距為 (x, z) 平面距離；兩球通過該平面的時間不同）。
        共軌平面預設距本壘 23.8 ft，僅為常被引用的參考位置，並非所有打者固定的辨識時機。
      </p>
      <div className="table-wrap">
        <table className="grid metric-table">
          <thead><tr><th>指標</th><th>時間基準（相同時間 t）</th><th>距離基準（相同縱向距離 y）</th></tr></thead>
          <tbody>
            <tr><td>Release Separation 出手點間距</td><td colSpan={2}>{inch(m.releaseSep, 4)}　<span className="muted">{m.releaseSep < 1e-6 ? '（共用出手點：為零）' : '（出手點不同）'}</span></td></tr>
            <tr><td>Tunnel Point Separation 共軌平面間距（距本壘 {(m.tunnelDist / FT).toFixed(1)} ft）</td><td>{inch(T.tunnelSep)}　<span className="muted">t = {T.tunnel.tA.toFixed(3)} s</span></td><td>{inch(D.tunnelSep)}　<span className="muted">tA = {D.tunnel.tA.toFixed(3)} s，tB = {D.tunnel.tB.toFixed(3)} s</span></td></tr>
            <tr><td>Plate Separation 本壘間距</td><td>{inch(T.plateSep)}　<span className="muted">t = {T.plate.tA.toFixed(3)} s</span></td><td>{inch(D.plateSep)}　<span className="muted">Δx = {inch(D.plate.dx)}，Δz = {inch(D.plate.dz)}</span></td></tr>
            <tr><td>Post-Tunnel Separation 共軌後間距增加量</td><td>{inch(T.postTunnelSep)}</td><td>{inch(D.postTunnelSep)}</td></tr>
            <tr><td>Flight Time Difference 飛行時間差（B − A）</td><td colSpan={2}>{m.flightTimeDiff >= 0 ? '+' : ''}{(m.flightTimeDiff * 1000).toFixed(1)} ms（A {selected.a.comp.traj.tFlight.toFixed(3)} s，B {selected.b.comp.traj.tFlight.toFixed(3)} s）</td></tr>
            <tr><td>Velocity Difference 球速差（B − A）</td><td colSpan={2}>出手 {m.releaseSpeedDiff >= 0 ? '+' : ''}{(m.releaseSpeedDiff / MPH).toFixed(1)} mph；進壘 {m.plateSpeedDiff >= 0 ? '+' : ''}{(m.plateSpeedDiff / MPH).toFixed(1)} mph</td></tr>
            <tr><td>Separation Growth Rate 間距成長率（共軌平面 → 本壘平均）</td><td>{(T.growthRate / IN).toFixed(1)} in/s</td><td>{((D.growthRate * FT) / IN).toFixed(2)} in/ft</td></tr>
            <tr><td>Tunneling Ratio 共軌比（本壘間距 ÷ 共軌間距）</td><td>{ratioText(T)}</td><td>{ratioText(D)}</td></tr>
            <tr><td>Visual Angular Separation 視角差（打者眼睛）</td>
              <td>共軌 {deg(T.angTunnel)}（{arcmin(T.angTunnel)}）；本壘 {deg(T.angPlate)}；最大 {deg(T.angMax)}</td>
              <td>共軌 {deg(D.angTunnel)}（{arcmin(D.angTunnel)}）；本壘 {deg(D.angPlate)}；最大 {deg(D.angMax)}</td></tr>
            {cfg.thresholds.map((thr, i) => (
              <tr key={i}><td>首次超過 {(thr / IN).toFixed(1)} in 的位置與時間</td><td>{crossText(T.crossings[i], 'time')}</td><td>{crossText(D.crossings[i], 'distance')}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <ExportBar sel={selected} analysis={selected.analysis} />
    </div>
  );
}

function ThresholdEditor() {
  const th = useLab((s) => s.thresholdsIn);
  const set = useLab((s) => s.setThresholdsIn);
  return (
    <span className="thr-edit">分離門檻
      {th.map((v, i) => (
        <span key={i} className="thr-item"><NumberInput value={v} step={0.5} width={50} onCommit={(x) => set(th.map((y, k) => (k === i ? Math.max(0.1, x) : y)))} /> in
          <button onClick={() => set(th.filter((_, k) => k !== i))} title="移除此門檻" aria-label="移除門檻">✕</button></span>
      ))}
      <button onClick={() => set([...th, Math.max(1, (th[th.length - 1] ?? 0) + 1)])} title="新增門檻">＋</button>
    </span>
  );
}

function EyeEditor() {
  const eye = useLab((s) => s.eye);
  const set = useLab((s) => s.setEye);
  return (
    <span className="thr-edit" title="打者眼睛位置：離本壘中線側向距離、眼睛高度（右打者在三壘側、左打者在一壘側）">眼睛
      側距 <NumberInput value={eye.offset / FT} step={0.05} width={52} onCommit={(v) => set({ offset: Math.max(0.1, v) * FT })} /> ft
      高 <NumberInput value={eye.height / FT} step={0.05} width={52} onCommit={(v) => set({ height: Math.max(2, v) * FT })} /> ft
    </span>
  );
}

function ExportBar({ sel, analysis }: { sel: PairEntry; analysis: PairAnalysis }) {
  const [busy, setBusy] = useState(false);
  const { allPairs, cfg } = useLabAnalysis();
  const nm = (p: PairEntry) => `${p.a.entry.name}|${p.b.entry.name}`;
  const pairRows = () => {
    const rows: (string | number)[][] = [['A', 'B', 'mode', 'release_sep [in]', 'tunnel_dist [ft]', 'tunnel_sep [in]', 'plate_sep [in]', 'post_tunnel_sep [in]', 'flight_time_diff_B-A [ms]', 'release_speed_diff_B-A [mph]',
      'growth_rate', 'growth_unit', 'tunneling_ratio', 'ratio_status', 'ang_tunnel [deg]', 'ang_plate [deg]', 'ang_max [deg]', ...cfg.thresholds.flatMap((t) => [`first_exceed_${(t / IN).toFixed(1)}in_dist_A [ft]`, `first_exceed_${(t / IN).toFixed(1)}in_tA [s]`])]];
    for (const p of allPairs) {
      const m = p.analysis.metrics;
      for (const mode of ['time', 'distance'] as const) {
        const q = m[mode];
        rows.push([p.a.entry.name, p.b.entry.name, mode, +(m.releaseSep / IN).toFixed(4), +(m.tunnelDist / FT).toFixed(2), +(q.tunnelSep / IN).toFixed(4), +(q.plateSep / IN).toFixed(4), +(q.postTunnelSep / IN).toFixed(4),
          +(m.flightTimeDiff * 1000).toFixed(3), +(m.releaseSpeedDiff / MPH).toFixed(3),
          mode === 'time' ? +(q.growthRate / IN).toFixed(4) : +((q.growthRate * FT) / IN).toFixed(5), mode === 'time' ? 'in/s' : 'in/ft',
          q.ratio.value === null ? '' : +q.ratio.value.toFixed(4), q.ratio.status, +((q.angTunnel * 180) / Math.PI).toFixed(5), +((q.angPlate * 180) / Math.PI).toFixed(5), +((q.angMax * 180) / Math.PI).toFixed(5),
          ...q.crossings.flatMap((c) => [c.found ? +(c.distA! / FT).toFixed(3) : '', c.found ? +c.tA!.toFixed(5) : ''])]);
      }
    }
    return toCSV(rows);
  };
  const seriesRows = () => {
    const rows: (string | number)[][] = [['pair', 'mode', 'coord [s or ft]', 'tA [s]', 'tB [s]', 'sep3d [in]', 'lateral_xz [in]', 'dx_B-A [in]', 'dz_B-A [in]', 'visual_angle [deg]']];
    for (const mode of ['time', 'distance'] as const) {
      const s = analysis.series[mode];
      s.x.forEach((x, i) => rows.push([`${sel.a.entry.name}|${sel.b.entry.name}`, mode, mode === 'time' ? +x.toFixed(5) : +(x / FT).toFixed(4), +s.tA[i].toFixed(5), +s.tB[i].toFixed(5),
        +(s.sep[i] / IN).toFixed(4), +(s.lateral[i] / IN).toFixed(4), +(s.dx[i] / IN).toFixed(4), +(s.dz[i] / IN).toFixed(4), +((s.ang[i] * 180) / Math.PI).toFixed(5)]));
    }
    return toCSV(rows);
  };
  void nm;
  return (
    <div className="toolbar">
      <button onClick={() => download('tunneling-pair-metrics.csv', pairRows(), 'text/csv;charset=utf-8')}>匯出所有配對指標 CSV</button>
      <button onClick={() => download('tunneling-pair-series.csv', seriesRows(), 'text/csv;charset=utf-8')}>匯出目前配對的間距序列 CSV</button>
      <button onClick={() => download('tunneling-lab.json', JSON.stringify(labToJSON(), null, 2), 'application/json')}>匯出共軌分析設定 JSON</button>
      <button disabled={busy} onClick={() => { setBusy(true); try { const url = sceneRef.current?.screenshot(); if (url) downloadDataUrl('tunneling-scene.png', url); } finally { setBusy(false); } }}>3D 場景 PNG</button>
      <label className="file-btn">匯入設定 JSON<input type="file" accept="application/json,.json" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        try { labFromJSON(await f.text()); useLab.getState().notify('已載入共軌分析設定'); } catch (err) { useLab.getState().notify(`匯入失敗：${(err as Error).message}`); }
        e.target.value = '';
      }} /></label>
    </div>
  );
}
