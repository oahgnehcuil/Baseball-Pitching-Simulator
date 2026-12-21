import { useRef } from 'react';
import { FT, IN } from '../physics/units';
import { PLATE_HALF_WIDTH } from '../physics/constants';
import { useStore } from '../state/store';
import { useRows } from './hooks';
import { NumberInput, Segmented, downloadDataUrl } from './widgets';
import { svgToPngDataUrl } from './svgExport';

const X0 = -1.75, X1 = 1.75, Z0 = 0.4, Z1 = 4.6; // ft（捕手視角）

export function StrikeZone() {
  const rows = useRows();
  const activeId = useStore((s) => s.activeId);
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const setTarget = useStore((s) => s.setTarget);
  const setAimMode = useStore((s) => s.setAimMode);
  const ref = useRef<SVGSVGElement>(null);
  const active = rows.find((r) => r.entry.id === activeId) ?? rows[0];
  const hw = PLATE_HALF_WIDTH / FT;
  const top = settings.szTop / FT, bot = settings.szBot / FT;
  const r = 1.45 / 12; // 球半徑 ft

  const onClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = ref.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = svg.getScreenCTM()!.inverse();
    const q = pt.matrixTransform(m);
    const x = Math.max(X0, Math.min(X1, q.x));
    const z = Math.max(Z0, Math.min(Z1, Z1 + Z0 - q.y)); // y 軸翻轉
    if (active.entry.params.aimMode !== 'target') setAimMode('target');
    setTarget(x * FT, z * FT);
  };

  const gx = (i: number) => -hw + (2 * hw * i) / 3;
  const gz = (i: number) => top - ((top - bot) * i) / 3;
  const Y = (z: number) => Z1 + Z0 - z;

  return (
    <div className="zone-panel">
      <div className="zone-title">
        <b>好球帶（捕手視角）</b>
        <button onClick={async () => downloadDataUrl('strike-zone.png', await svgToPngDataUrl(ref.current!, 3))} title="下載 PNG">PNG</button>
      </div>
      <svg ref={ref} viewBox={`${X0} ${Z0} ${X1 - X0} ${Z1 - Z0}`} className="zone-svg" onClick={onClick} data-testid="zone-svg"
        style={{ aspectRatio: `${X1 - X0} / ${Z1 - Z0}` }} role="img" aria-label="好球帶，點擊設定目標位置">
        <rect x={X0} y={Z0} width={X1 - X0} height={Z1 - Z0} className="zone-bg" />
        {/* 地面與網格 */}
        {[-1, 0, 1].map((x) => <line key={x} x1={x} x2={x} y1={Z0} y2={Z1} className="zone-grid" />)}
        {[1, 2, 3, 4].map((z) => <line key={z} y1={Y(z)} y2={Y(z)} x1={X0} x2={X1} className="zone-grid" />)}
        {[1, 2, 3, 4].map((z) => <text key={z} x={X0 + 0.04} y={Y(z) - 0.04} className="zone-tick">{z} ft</text>)}
        {/* 球擦邊（Shadow）區 */}
        <rect x={-hw - r} y={Y(top + r)} width={2 * (hw + r)} height={top - bot + 2 * r} className="zone-shadow" />
        <rect x={-hw} y={Y(top)} width={2 * hw} height={top - bot} className="zone-box" />
        {[1, 2].map((i) => <line key={`v${i}`} x1={gx(i)} x2={gx(i)} y1={Y(top)} y2={Y(bot)} className="zone-cell" />)}
        {[1, 2].map((i) => <line key={`h${i}`} y1={Y(gz(i))} y2={Y(gz(i))} x1={-hw} x2={hw} className="zone-cell" />)}
        {[0, 1, 2].map((rw) => [0, 1, 2].map((c) => (
          <text key={`${rw}${c}`} x={gx(c) + hw / 3} y={Y(gz(rw) - (top - bot) / 6) + 0.05} className="zone-num" textAnchor="middle">{rw * 3 + c + 1}</text>
        )))}
        {/* 本壘板（俯視圖形，置於好球帶下方供參考） */}
        <polygon className="zone-plate" points={`${-hw},${Y(0.55)} ${hw},${Y(0.55)} ${hw},${Y(0.72)} 0,${Y(0.95)} ${-hw},${Y(0.72)}`} />
        {/* 目標 */}
        {active.entry.params.aimMode === 'target' && (() => {
          const tx = active.entry.params.target.x / FT, tz = active.entry.params.target.z / FT;
          return <g className="zone-target"><circle cx={tx} cy={Y(tz)} r={0.16} /><line x1={tx - 0.24} x2={tx + 0.24} y1={Y(tz)} y2={Y(tz)} /><line y1={Y(tz) - 0.24} y2={Y(tz) + 0.24} x1={tx} x2={tx} /></g>;
        })()}
        {/* 各球進壘位置（真實球徑） */}
        {rows.filter((q) => q.entry.visible).map(({ entry, comp }) => {
          const x = comp.metrics.plateX / FT, z = comp.metrics.plateZ / FT;
          const act = entry.id === activeId;
          return (
            <g key={entry.id}>
              <circle cx={x} cy={Y(z)} r={entry.params.adv.diameter / 2 / FT} fill={entry.color} fillOpacity={0.85} stroke={act ? '#fff' : 'none'} strokeWidth={0.025} />
              {act && <circle cx={x} cy={Y(z)} r={entry.params.adv.diameter / 2 / FT + 0.07} fill="none" stroke={entry.color} strokeWidth={0.02} />}
            </g>
          );
        })}
        <text x={X0 + 0.05} y={Z0 + 0.2} className="zone-side">← 三壘側</text>
        <text x={X1 - 0.05} y={Z0 + 0.2} className="zone-side" textAnchor="end">一壘側 →</text>
      </svg>
      <div className="zone-ctl">
        <label>好球帶上緣 <NumberInput value={top} step={0.05} width={58} onCommit={(v) => setSettings({ szTop: Math.max(bot + 0.5, v) * FT })} /> ft</label>
        <label>下緣 <NumberInput value={bot} step={0.05} width={58} onCommit={(v) => setSettings({ szBot: Math.min(top - 0.5, v) * FT })} /> ft</label>
        <div className="row">
          <span className="inline">位置參考面</span>
          <Segmented value={settings.plateRef} onChange={(v) => setSettings({ plateRef: v })} options={[
            { id: 'front', label: '前緣 17 in', title: 'Statcast 2025 以前 plate_x/z 的參考面' },
            { id: 'middle', label: '中線 8.5 in', title: 'Statcast 2026 起（ABS 對應）plate_x/z 的參考面' }]} />
        </div>
        <div className="row">
          <span className="inline">打者</span>
          <Segmented value={settings.batterHand} onChange={(v) => setSettings({ batterHand: v })} options={[{ id: 'R', label: '右打' }, { id: 'L', label: '左打' }]} />
        </div>
        <div className="muted">點擊好球帶可設定目標位置（自動切換到「目標位置」模式）。圓圈為真實球徑 {(2.9).toFixed(1)} in。預設上下緣 3.5 / 1.5 ft 為示範值（實際為依打者而定）。</div>
      </div>
    </div>
  );
}
void IN;
