import { useMemo } from 'react';
import { eyeAngles, timeAtDistance, visualAngle } from '../../physics/tunnelLab';
import { sampleAt } from '../../physics/analysis';
import { FT } from '../../physics/units';
import { useCursor, resolveTimes } from '../../state/cursor';
import { useLab } from '../../state/lab';
import { usePlayback } from '../../state/playback';
import { NumberInput } from '../widgets';
import { useLabAnalysis } from './hooks';
import { useState } from 'react';

const W = 360, H = 300, PAD = 34;
const RAD = 180 / Math.PI;

/**
 * 打者視角（角度圖）：把每顆球在打者眼睛看出去的方位角（水平）與仰角（垂直）畫成軌跡。
 * 飛行初期各球路的角度軌跡重疊 → 看起來相似；接近本壘時軌跡分開。
 * 為避免球靠近眼睛時角度暴增，只畫到距本壘 endFt 為止（可調）。
 */
export function BatterView2D() {
  const { visible, cfg } = useLabAnalysis();
  const lab = useLab();
  const t = usePlayback((s) => s.t);
  const cursor = useCursor((s) => s.cursor);
  const [endFt, setEndFt] = useState(10);

  const trajs = useMemo(() => visible.map((r) => r.comp.traj), [visible]);
  const tracks = useMemo(() => visible.map((r) => {
    const tr = r.comp.traj;
    const tEnd = timeAtDistance(tr, endFt * FT);
    const pts: { az: number; el: number; t: number }[] = [];
    const n = 120;
    for (let i = 0; i <= n; i++) {
      const tt = (tEnd * i) / n;
      const a = eyeAngles(cfg.eye, sampleAt(tr, tt).p);
      pts.push({ az: a.az * RAD, el: a.el * RAD, t: tt });
    }
    return pts;
  }), [visible, cfg.eye, endFt]);
  const tunnelPts = useMemo(() => trajs.map((tr) => { const a = eyeAngles(cfg.eye, sampleAt(tr, timeAtDistance(tr, cfg.tunnelDist)).p); return { az: a.az * RAD, el: a.el * RAD }; }), [trajs, cfg]);

  const all = [...tracks.flat(), ...tunnelPts];
  if (visible.length < 1 || !all.length) return null;
  const refIdx = Math.max(0, visible.findIndex((r) => r.entry.id === lab.refId));
  const times = resolveTimes(trajs, refIdx, lab.compareMode, t, cursor);
  const nowPts = trajs.map((tr, i) => { const p = sampleAt(tr, times[i]).p; const a = eyeAngles(cfg.eye, p); return { az: a.az * RAD, el: a.el * RAD, p }; });

  // 等比例座標（1° 水平 = 1° 垂直）
  const azs = all.map((p) => p.az);
  const els = all.map((p) => p.el);
  const cx = (Math.min(...azs) + Math.max(...azs)) / 2, cy = (Math.min(...els) + Math.max(...els)) / 2;
  const span = Math.max(1, Math.max(...azs) - Math.min(...azs), Math.max(...els) - Math.min(...els)) * 1.18;
  const sc = (Math.min(W, H) - 2 * PAD) / span;
  const X = (az: number) => W / 2 + (az - cx) * sc;
  const Y = (el: number) => H / 2 - (el - cy) * sc;
  const step = span > 20 ? 5 : span > 8 ? 2 : span > 3 ? 1 : 0.5;
  const ticksX: number[] = []; const ticksY: number[] = [];
  for (let v = Math.ceil((cx - span / 2) / step) * step; v <= cx + span / 2; v += step) ticksX.push(+v.toFixed(3));
  for (let v = Math.ceil((cy - span / 2) / step) * step; v <= cy + span / 2; v += step) ticksY.push(+v.toFixed(3));

  const sel = nowPts.length >= 2 ? { a: nowPts[refIdx], b: nowPts[refIdx === 0 ? 1 : 0] } : null;
  const angNow = sel ? (visualAngle(cfg.eye, sel.a.p, sel.b.p) * RAD) : null;

  return (
    <div className="batter2d" data-testid="batter-view-2d">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="打者視角角度圖">
        <rect x={PAD / 2} y={PAD / 2} width={W - PAD} height={H - PAD} className="b2d-frame" />
        {ticksX.map((v) => <g key={`x${v}`}><line x1={X(v)} x2={X(v)} y1={PAD / 2} y2={H - PAD / 2} className="b2d-grid" /><text x={X(v)} y={H - 6} textAnchor="middle" className="b2d-tick">{v}°</text></g>)}
        {ticksY.map((v) => <g key={`y${v}`}><line y1={Y(v)} y2={Y(v)} x1={PAD / 2} x2={W - PAD / 2} className="b2d-grid" /><text x={4} y={Y(v) + 3} className="b2d-tick">{v}°</text></g>)}
        {tracks.map((tk, i) => (
          <polyline key={visible[i].entry.id} fill="none" stroke={visible[i].entry.color} strokeWidth={2} opacity={0.85}
            points={tk.map((p) => `${X(p.az).toFixed(1)},${Y(p.el).toFixed(1)}`).join(' ')} />
        ))}
        {tunnelPts.map((p, i) => <circle key={`t${i}`} cx={X(p.az)} cy={Y(p.el)} r={6} fill="none" stroke={visible[i].entry.color} strokeWidth={1.5} strokeDasharray="2 2"><title>共軌平面位置</title></circle>)}
        {sel && [sel.a, sel.b].every((q) => Math.abs(X(q.az) - W / 2) <= W / 2 - PAD / 2 && Math.abs(Y(q.el) - H / 2) <= H / 2 - PAD / 2) && <line x1={X(sel.a.az)} y1={Y(sel.a.el)} x2={X(sel.b.az)} y2={Y(sel.b.el)} className="b2d-link" />}
        {nowPts.map((p, i) => (Math.abs(X(p.az) - W / 2) > W / 2 - PAD / 2 || Math.abs(Y(p.el) - H / 2) > H / 2 - PAD / 2) ? null : <circle key={`n${i}`} cx={X(p.az)} cy={Y(p.el)} r={5} fill={visible[i].entry.color} stroke="#fff" strokeWidth={1}><title>{visible[i].entry.name}</title></circle>)}
        <text x={W / 2} y={12} textAnchor="middle" className="b2d-tick">橫軸：方位角（向捕手右為正）　縱軸：仰角</text>
      </svg>
      <div className="b2d-info">
        {angNow !== null && sel && <span>目前 {visible[refIdx].entry.name} ↔ {visible[refIdx === 0 ? 1 : 0].entry.name}：視角差 <b>{angNow.toFixed(3)}°</b>（{(angNow * 60).toFixed(1)}′）</span>}
        <label className="inline">軌跡畫到距本壘 <NumberInput value={endFt} step={1} width={46} onCommit={(v) => setEndFt(Math.max(1, Math.min(55, v)))} /> ft</label>
        <span className="muted">虛線圓圈 = 球通過共軌平面時的位置；實心圓 = 目前位置（超出畫面時不顯示）。{cursor ? '（游標同步中）' : ''}</span>
      </div>
    </div>
  );
}
