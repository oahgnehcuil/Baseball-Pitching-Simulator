import { useEffect, useState } from 'react';
import { PLATE_HALF_WIDTH } from '../../physics/constants';
import { FT, IN } from '../../physics/units';
import { resolveTimes, useCursor } from '../../state/cursor';
import { useLab } from '../../state/lab';
import { usePlayback } from '../../state/playback';
import { useStore } from '../../state/store';
import { sampleAt } from '../../physics/analysis';
import { BatterView2D } from './BatterView2D';
import { LabChartsTab } from './LabChartsTab';
import { LabMatrixTab } from './LabMatrixTab';
import { LabMetricsTab } from './LabMetricsTab';
import { LabOptimizerTab } from './LabOptimizerTab';
import { LabPitchEditor, LabPitchList, SharedReleasePanel } from './LabLeft';
import { LabScene } from './LabScene';
import { useLabAnalysis, useLabRows } from './hooks';

const TABS = [
  { id: 'metrics', label: '共軌指標', el: LabMetricsTab },
  { id: 'charts', label: '分離圖表', el: LabChartsTab },
  { id: 'matrix', label: '比較矩陣', el: LabMatrixTab },
  { id: 'opt', label: '最佳化', el: LabOptimizerTab },
] as const;

export function LabApp() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('metrics');
  const Cur = TABS.find((t) => t.id === tab)!.el;
  const message = useLab((s) => s.message);
  const notify = useLab((s) => s.notify);
  useEffect(() => { if (!message) return; const id = setTimeout(() => notify(null), 6000); return () => clearTimeout(id); }, [message, notify]);
  return (
    <>
      {message && <div className="toast" role="alert" onClick={() => notify(null)}>{message}</div>}
      <main className="layout lab-layout" data-testid="lab-app">
        <aside className="left card-pane">
          <div className="pane-title">投球共軌分析設定</div>
          <div className="panel-scroll">
            <SharedReleasePanel />
            <LabPitchList />
            <LabPitchEditor />
          </div>
        </aside>
        <section className="center"><LabScene /></section>
        <aside className="right card-pane">
          <div className="pane-title">打者視角與即時讀值</div>
          <BatterView2D />
          <LiveReadout />
          <TargetPlot />
        </aside>
        <section className="bottom-pane">
          <div className="bottom">
            <div className="tabs" role="tablist">
              {TABS.map((t) => <button key={t.id} role="tab" aria-selected={t.id === tab} className={t.id === tab ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>)}
            </div>
            <div className="tab-content" role="tabpanel"><Cur /></div>
          </div>
        </section>
      </main>
    </>
  );
}

/** 目前配對在播放時間（或圖表游標）下的即時間距與視角差 */
function LiveReadout() {
  const { selected, cfg } = useLabAnalysis();
  const lab = useLab();
  const t = usePlayback((s) => s.t);
  const cursor = useCursor((s) => s.cursor);
  if (!selected) return <p className="note">至少需要兩顆顯示中的球路。</p>;
  const trajs = [selected.a.comp.traj, selected.b.comp.traj];
  const refIdx = selected.a.entry.id === lab.refId ? 0 : selected.b.entry.id === lab.refId ? 1 : 0;
  const times = resolveTimes(trajs, refIdx, lab.compareMode, t, cursor);
  const pa = sampleAt(trajs[0], times[0]).p;
  const pb = sampleAt(trajs[1], times[1]).p;
  const mode = cursor?.mode ?? lab.compareMode;
  const dx = pb[0] - pa[0], dy = pb[1] - pa[1], dz = pb[2] - pa[2];
  const u = [pa[0] - cfg.eye[0], pa[1] - cfg.eye[1], pa[2] - cfg.eye[2]];
  const v = [pb[0] - cfg.eye[0], pb[1] - cfg.eye[1], pb[2] - cfg.eye[2]];
  const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const ang = Math.atan2(Math.hypot(cr[0], cr[1], cr[2]), u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) * 180 / Math.PI;
  return (
    <div className="readout live" data-testid="live-readout">
      <div><b>{selected.a.entry.name} ↔ {selected.b.entry.name}</b>　<span className="muted">{cursor ? '圖表游標' : '播放'}・{mode === 'time' ? '時間基準' : '距離基準'}</span></div>
      <div>tA = {times[0].toFixed(3)} s，tB = {times[1].toFixed(3)} s</div>
      <div>距本壘：A {((pa[1] - trajs[0].yPlane) / FT).toFixed(1)} ft，B {((pb[1] - trajs[1].yPlane) / FT).toFixed(1)} ft</div>
      <div>三維間距 <b>{(Math.hypot(dx, dy, dz) / IN).toFixed(2)} in</b>　x-z 間距 <b>{(Math.hypot(dx, dz) / IN).toFixed(2)} in</b></div>
      <div>Δx {(dx / IN).toFixed(2)} in，Δz {(dz / IN).toFixed(2)} in，視角差 <b>{ang.toFixed(3)}°</b></div>
    </div>
  );
}

/** 本壘板上的進壘分布（捕手視角）：點擊設定「目前編輯球路」的目標位置 */
function TargetPlot() {
  const rows = useLabRows();
  const lab = useLab();
  const settings = useStore((s) => s.settings);
  const X0 = -1.7, X1 = 1.7, Z0 = 0.4, Z1 = 4.4;
  const W = 340, H = (W * (Z1 - Z0)) / (X1 - X0);
  const px = (x: number) => ((x / FT - X0) / (X1 - X0)) * W;
  const pz = (z: number) => H - ((z / FT - Z0) / (Z1 - Z0)) * H;
  return (
    <div className="zone-panel">
      <div className="pane-sub">進壘位置（點擊 = 設定「{rows.find((r) => r.entry.id === lab.activeId)?.entry.name ?? ''}」的目標）</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="zone-svg" role="img" aria-label="進壘分布圖" data-testid="lab-zone"
        onClick={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = X0 + ((e.clientX - r.left) / r.width) * (X1 - X0);
          const z = Z1 - ((e.clientY - r.top) / r.height) * (Z1 - Z0);
          lab.setTarget(lab.activeId, x * FT, z * FT);
        }}>
        <rect x={px(-PLATE_HALF_WIDTH)} y={pz(settings.szTop)} width={px(PLATE_HALF_WIDTH) - px(-PLATE_HALF_WIDTH)} height={pz(settings.szBot) - pz(settings.szTop)} className="zone-rect" />
        {rows.filter((r) => r.entry.visible).map(({ entry, comp }) => (
          <g key={entry.id}>
            <circle cx={px(comp.metrics.plateX)} cy={pz(comp.metrics.plateZ)} r={entry.id === lab.activeId ? 7 : 5} fill={entry.color} stroke="#fff" strokeWidth={entry.id === lab.activeId ? 2 : 1}><title>{entry.name}</title></circle>
            {entry.params.aimMode === 'target' && <circle cx={px(entry.params.target.x)} cy={pz(entry.params.target.z)} r={10} fill="none" stroke={entry.color} strokeDasharray="3 3" />}
          </g>
        ))}
      </svg>
    </div>
  );
}
