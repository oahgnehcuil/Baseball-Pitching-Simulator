import { ReactNode } from 'react';
import { plateAtPlane } from '../statcast/reconstruct';
import { planeY } from '../physics/engine';
import { FT, IN, MPH } from '../physics/units';
import { useStore } from '../state/store';
import { useActiveRow } from './hooks';

function M({ label, value, unit, hint, tone }: { label: string; value: ReactNode; unit?: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="metric" title={hint}>
      <span className="m-label">{label}</span>
      <span className={`m-value${tone ? ' ' + tone : ''}`}>{value}<small>{unit}</small></span>
    </div>
  );
}

export function AnalysisPanel() {
  const { entry, comp } = useActiveRow();
  const m = comp.metrics;
  const settings = useStore((s) => s.settings);
  const sign = (v: number, d = 1) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d);
  const side = entry.params.hand === 'R' ? ['臂側', '手套側'] : ['臂側', '手套側'];
  const hbLabel = m.hb === 0 ? '' : (m.hbArmSide > 0 ? side[0] : side[1]);
  const src = entry.source;
  const obs = src ? plateAtPlane(src, planeY(settings.plateRef)) : null;
  const dObs = obs ? Math.hypot(obs.x - m.plateX, obs.z - m.plateZ) : null;
  return (
    <div className="panel-scroll metrics" data-testid="analysis">
      <div className="metrics-title">
        <span className="chip" style={{ background: entry.color }} />
        <b>{entry.name}</b>
        <span className="tag">{comp.traj.kind === 'statcast' ? 'Statcast 重建' : '物理模擬'}</span>
      </div>
      {comp.traj.note && <p className="note">{comp.traj.note}</p>}
      <h4>速度與時間</h4>
      <div className="metric-grid">
        <M label="出手球速" value={(m.releaseSpeed / MPH).toFixed(1)} unit=" mph" />
        <M label="進壘球速" value={(m.plateSpeed / MPH).toFixed(1)} unit=" mph" hint="球心抵達參考面時的速率" />
        <M label="球速損失" value={(m.velocityLoss / MPH).toFixed(1)} unit=" mph" hint="出手球速 − 進壘球速（空氣阻力造成）" />
        <M label="有效球速" value={(m.effectiveSpeed / MPH).toFixed(1)} unit=" mph" hint="依延伸調整的體感球速：出手球速 × (55 ft 基準距離 ÷ 實際出手至本壘距離)；此為本程式的簡化定義，非 Statcast 專有演算法" />
        <M label="飛行時間" value={m.flightTime.toFixed(3)} unit=" s" />
        <M label="打者反應時間" value={m.reactionTime.toFixed(3)} unit=" s" hint={`飛行時間 − 揮棒時間 ${settings.swingDuration} s（簡化模型）`} />
      </div>
      <h4>位移（相對無旋轉球路）</h4>
      <div className="metric-grid">
        <M label="水平位移 HB" value={sign(m.hb / IN)} unit=" in" hint="有旋轉 − 無旋轉，於同一本壘參考面；正值 = 捕手右（一壘側）" />
        <M label="" value={<span className="side">{hbLabel}</span>} unit="" />
        <M label="誘導垂直位移 IVB" value={sign(m.ivb / IN)} unit=" in" hint="有旋轉 − 無旋轉（排除重力與阻力的共同影響）；正值 = 向上" />
        <M label="總下墜（含重力）" value={(m.totalDrop / IN).toFixed(1)} unit=" in" hint="自初速方向直線路徑到進壘點的垂直落差（包含重力）" />
        <M label="出手—進壘高度差" value={((m.heightDrop) / FT).toFixed(2)} unit=" ft" />
        <M label="無旋轉落點 z" value={(m.spinless.z / FT).toFixed(2)} unit=" ft" />
      </div>
      <h4>進壘</h4>
      <div className="metric-grid">
        <M label="VAA" value={m.vaa.toFixed(2)} unit="°" hint="垂直進壘角（負 = 向下）" />
        <M label="HAA" value={sign(m.haa, 2)} unit="°" hint="水平進壘角（正 = 朝 +x）" />
        <M label="Plate X" value={sign(m.plateX / FT, 3)} unit=" ft" hint="捕手視角，右為正" />
        <M label="Plate Z" value={(m.plateZ / FT).toFixed(3)} unit=" ft" />
      </div>
      <div className={`zone-badge ${m.zone.inZone ? 'strike' : 'ball'}`}>{m.zone.inZone ? '好球' : '壞球'} · {m.zone.label}</div>
      <h4>旋轉</h4>
      <div className="metric-grid">
        <M label="飛行中轉數" value={m.rotations.toFixed(1)} unit=" 圈" />
        <M label="有效旋轉" value={(m.spinInfo.efficiency * 100).toFixed(1)} unit="%" />
      </div>
      {obs && dObs !== null && (
        <div className="obs-box">
          <b>與 Statcast 記錄比較</b>
          <div>記錄位置（換算到目前參考面）：x {(obs.x / FT).toFixed(3)} ft，z {(obs.z / FT).toFixed(3)} ft</div>
          <div>目前軌跡與記錄的差距：<b>{(dObs / IN).toFixed(2)} in</b></div>
        </div>
      )}
      <p className="note">所有位移與進壘位置都在同一平面 y = {((planeY(settings.plateRef)) / IN).toFixed(1)} in（{settings.plateRef === 'front' ? '本壘板前緣' : '本壘板中線'}）上計算。</p>
    </div>
  );
}
