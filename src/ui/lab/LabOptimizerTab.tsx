import { useEffect, useRef, useState } from 'react';
import { planeY } from '../../physics/engine';
import { efficiencyFromGyro } from '../../physics/spin';
import { defaultOptSettings, optimizeTunnel, summarizeParams, type OptResult } from '../../physics/tunnelOpt';
import { FT, IN, MPH, RPM } from '../../physics/units';
import { useLab } from '../../state/lab';
import { useStore } from '../../state/store';
import { Note, NumberInput, Toggle } from '../widgets';
import { useLabRows, useTunnelConfig } from './hooks';

type OptKey = import('../../physics/tunnelOpt').OptVarKey;
interface Rng { min: number; max: number; free: boolean }
interface UiBounds { speed: Rng; spinRate: Rng; spinAxis: Rng; efficiency: Rng }

const fmt = (v: number, d = 1) => v.toFixed(d);

/** 以球 B 目前參數為中心的預設界線（UI 單位：mph、rpm、°、%） */
function boundsFor(p: ReturnType<typeof useLabRows>[number]['entry']['params']): UiBounds {
  const eff = efficiencyFromGyro(p.gyroAngle) * 100;
  return {
    speed: { min: Math.max(50, p.speed / MPH - 6), max: Math.min(105, p.speed / MPH + 6), free: true },
    spinRate: { min: Math.max(0, p.spinRate / RPM - 500), max: Math.min(3500, p.spinRate / RPM + 500), free: true },
    spinAxis: { min: Math.max(0, p.spinAxis - 30), max: Math.min(360, p.spinAxis + 30), free: true },
    efficiency: { min: Math.max(0, eff - 25), max: Math.min(100, eff + 25), free: true },
  };
}

export function LabOptimizerTab() {
  const rows = useLabRows();
  const lab = useLab();
  const cfg = useTunnelConfig();
  const plateRef = useStore((s) => s.settings.plateRef);
  const ref = rows.find((r) => r.entry.id === lab.refId) ?? rows[0];
  const others = rows.filter((r) => r.entry.id !== ref.entry.id);
  const [candId, setCandId] = useState<string>('');
  const cand = others.find((r) => r.entry.id === candId) ?? others[0];

  const [region, setRegion] = useState({ x: 0.3, z: 1.8, w: 0.4, h: 0.3 }); // ft（中心與半寬／半高）
  const [bounds, setBounds] = useState<UiBounds | null>(null);
  const [angles, setAngles] = useState({ v0: -12, v1: 6, h0: -6, h1: 6 });
  const [w, setW] = useState({ tunnel: 1, plate: 1 });
  const [windowFt, setWindowFt] = useState(2);
  const [maxTunnelIn, setMaxTunnelIn] = useState(0);
  const [plateCapIn, setPlateCapIn] = useState(0);
  const [starts, setStarts] = useState(3);
  const [maxEvals, setMaxEvals] = useState(220);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState<{ res: OptResult; ms: number; candId: string } | null>(null);
  const cancelRef = useRef(false);

  // 換球路或球種時重設界線
  const candKey = cand ? `${cand.entry.id}|${cand.entry.params.typeId}` : '';
  useEffect(() => { if (cand) setBounds(boundsFor(cand.entry.params)); }, [candKey]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (cand) setRegion((r) => ({ ...r, x: cand.entry.params.target.x / FT, z: cand.entry.params.target.z / FT })); }, [candId]);  // eslint-disable-line react-hooks/exhaustive-deps

  if (!ref || !cand || !bounds) return <div className="tab-body"><p className="note">最佳化需要一顆參考球與至少一顆待最佳化的球（請新增球路）。</p></div>;

  const run = async () => {
    cancelRef.current = false;
    setRunning(true); setResult(null);
    const t0 = performance.now();
    try {
      const reg = { x: region.x * FT, z: region.z * FT, halfW: region.w * FT, halfH: region.h * FT };
      const s = defaultOptSettings(ref.entry.params, cand.entry.params, planeY(plateRef), reg);
      s.tunnelDist = cfg.tunnelDist; s.eye = cfg.eye; s.window = windowFt * FT;
      s.bounds.speed = { min: bounds.speed.min * MPH, max: bounds.speed.max * MPH, free: bounds.speed.free };
      s.bounds.spinRate = { min: bounds.spinRate.min * RPM, max: bounds.spinRate.max * RPM, free: bounds.spinRate.free };
      s.bounds.spinAxis = { ...bounds.spinAxis };
      s.bounds.efficiency = { min: bounds.efficiency.min / 100, max: bounds.efficiency.max / 100, free: bounds.efficiency.free };
      s.bounds.targetX = { min: reg.x - reg.halfW, max: reg.x + reg.halfW, free: reg.halfW > 0 };
      s.bounds.targetZ = { min: reg.z - reg.halfH, max: reg.z + reg.halfH, free: reg.halfH > 0 };
      s.vAngleRange = [angles.v0, angles.v1]; s.hAngleRange = [angles.h0, angles.h1];
      s.weights = w; s.maxTunnelSep = maxTunnelIn * IN; s.plateCap = plateCapIn > 0 ? plateCapIn * IN : Infinity;
      s.starts = starts; s.maxEvals = maxEvals;
      // 起始點：目標區域中心（球 B 的目標可能在區域外）
      s.start = { ...s.start, target: { x: reg.x, z: reg.z } };
      const res = await optimizeTunnel(s, {
        isCancelled: () => cancelRef.current,
        onProgress: (p) => setProgress(`起點 ${p.start}/${s.starts}　評估 ${p.evals} 次　目前最佳成本 ${p.best.toFixed(2)}`),
      });
      setResult({ res, ms: performance.now() - t0, candId: cand.entry.id });
    } catch (e) {
      setProgress(`最佳化失敗：${(e as Error).message}`);
    } finally { setRunning(false); }
  };

  const bnd = (k: keyof UiBounds, label: string, unit: string, step: number) => (
    <tr key={k}>
      <td><Toggle label={label} checked={bounds[k].free} onChange={(v) => setBounds({ ...bounds, [k]: { ...bounds[k], free: v } })} title="取消勾選 = 固定為目前值" /></td>
      <td><NumberInput value={bounds[k].min} step={step} width={64} onCommit={(v) => setBounds({ ...bounds, [k]: { ...bounds[k], min: v } })} /></td>
      <td><NumberInput value={bounds[k].max} step={step} width={64} onCommit={(v) => setBounds({ ...bounds, [k]: { ...bounds[k], max: v } })} /></td>
      <td>{unit}</td>
    </tr>
  );

  const r = result?.res;
  const before = r ? summarizeParams(r.initial.params) : null;
  const after = r ? summarizeParams(r.best.params) : null;
  const target = rows.find((x) => x.entry.id === result?.candId);

  return (
    <div className="tab-body">
      <div className="toolbar">
        <span>參考球（固定）：<b><i className="dot" style={{ background: ref.entry.color }} />{ref.entry.name}</b></span>
        <label>待最佳化的球 <select value={cand.entry.id} onChange={(e) => setCandId(e.target.value)}>{others.map((r2) => <option key={r2.entry.id} value={r2.entry.id}>{r2.entry.name}</option>)}</select></label>
        <span className="muted">球種／球速／轉速請先在左側編輯器設定為起始值（換球種會重設界線）。出手點為共用值，不是變數。</span>
      </div>
      <div className="opt-grid">
        <div>
          <h4>目標進壘區域（球 B，捕手視角，ft）</h4>
          <div className="row">中心 x <NumberInput value={region.x} step={0.05} width={60} onCommit={(v) => setRegion({ ...region, x: v })} />　z <NumberInput value={region.z} step={0.05} width={60} onCommit={(v) => setRegion({ ...region, z: v })} /></div>
          <div className="row">半寬 <NumberInput value={region.w} step={0.05} width={60} onCommit={(v) => setRegion({ ...region, w: Math.max(0, v) })} />　半高 <NumberInput value={region.h} step={0.05} width={60} onCommit={(v) => setRegion({ ...region, h: Math.max(0, v) })} />　<span className="muted">0 = 單一點</span></div>
          <h4>可調整的參數與界線</h4>
          <table className="grid"><thead><tr><th>變數</th><th>下限</th><th>上限</th><th>單位</th></tr></thead><tbody>
            {bnd('speed', '出手球速', 'mph', 0.5)}{bnd('spinRate', '轉速', 'rpm', 25)}{bnd('spinAxis', '旋轉軸', '°', 1)}{bnd('efficiency', '有效旋轉', '%', 1)}
          </tbody></table>
          <Note>出手角度由牛頓法求解以命中目標點；其允許範圍如下（超出會被懲罰）。</Note>
          <div className="row">垂直角 <NumberInput value={angles.v0} step={0.5} width={52} onCommit={(v) => setAngles({ ...angles, v0: v })} /> ~ <NumberInput value={angles.v1} step={0.5} width={52} onCommit={(v) => setAngles({ ...angles, v1: v })} />°　水平角 <NumberInput value={angles.h0} step={0.5} width={52} onCommit={(v) => setAngles({ ...angles, h0: v })} /> ~ <NumberInput value={angles.h1} step={0.5} width={52} onCommit={(v) => setAngles({ ...angles, h1: v })} />°</div>
        </div>
        <div>
          <h4>目標函數與演算法</h4>
          <Note>成本 = w₁·(共軌間距) − w₂·(本壘間距) + 懲罰。共軌間距 = 共軌平面 ±窗口內 5 個位置的間距均方根（距離基準）。</Note>
          <div className="row">共軌間距權重 w₁ <NumberInput value={w.tunnel} step={0.1} width={52} onCommit={(v) => setW({ ...w, tunnel: Math.max(0, v) })} />　本壘間距權重 w₂ <NumberInput value={w.plate} step={0.1} width={52} onCommit={(v) => setW({ ...w, plate: Math.max(0, v) })} /></div>
          <div className="row">共軌窗口 ± <NumberInput value={windowFt} step={0.5} width={52} onCommit={(v) => setWindowFt(Math.max(0, v))} /> ft（共軌平面距本壘 {(cfg.tunnelDist / FT).toFixed(1)} ft）</div>
          <div className="row">共軌間距上限 <NumberInput value={maxTunnelIn} step={0.5} width={52} onCommit={(v) => setMaxTunnelIn(Math.max(0, v))} /> in（0 = 不設限）　本壘間距報酬上限 <NumberInput value={plateCapIn} step={1} width={52} onCommit={(v) => setPlateCapIn(Math.max(0, v))} /> in（0 = 不設限）</div>
          <div className="row">起點數 <NumberInput value={starts} step={1} width={46} onCommit={(v) => setStarts(Math.max(1, Math.min(8, Math.round(v))))} />　每起點最大評估次數 <NumberInput value={maxEvals} step={20} width={60} onCommit={(v) => setMaxEvals(Math.max(30, Math.round(v)))} /></div>
          <div className="row">
            <button className="primary" disabled={running} onClick={run}>{running ? '最佳化中…' : '▶ 開始最佳化'}</button>
            <button disabled={!running} onClick={() => { cancelRef.current = true; }}>停止</button>
            <span className="muted">{progress}</span>
          </div>
          <Note>演算法：Nelder–Mead 單純形法（多起點、固定種子可重現）。每個候選解都以 RK4 物理引擎重新積分，並以牛頓法求解出手角度；不修改任何球路曲線。</Note>
        </div>
      </div>
      {r && before && after && target && (
        <div className="opt-result">
          <h4>結果（{(result!.ms / 1000).toFixed(1)} s，{r.evals} 次物理評估{r.cancelled ? '，已被中止' : ''}）</h4>
          <div className="table-wrap"><table className="grid">
            <thead><tr><th /><th>最佳化前</th><th>最佳化後</th></tr></thead>
            <tbody>
              <tr><td>共軌間距（窗口 RMS）</td><td>{fmt(r.initial.tunnelSep / IN, 2)} in</td><td><b>{fmt(r.best.tunnelSep / IN, 2)} in</b></td></tr>
              <tr><td>共軌平面上的間距</td><td>{fmt(r.initial.tunnelSepAtPlane / IN, 2)} in</td><td><b>{fmt(r.best.tunnelSepAtPlane / IN, 2)} in</b></td></tr>
              <tr><td>本壘間距</td><td>{fmt(r.initial.plateSep / IN, 2)} in</td><td><b>{fmt(r.best.plateSep / IN, 2)} in</b></td></tr>
              <tr><td>共軌後間距增加量</td><td>{fmt((r.initial.plateSep - r.initial.tunnelSepAtPlane) / IN, 2)} in</td><td><b>{fmt((r.best.plateSep - r.best.tunnelSepAtPlane) / IN, 2)} in</b></td></tr>
              <tr><td>球速</td><td>{fmt(before.speedMph)} mph</td><td>{fmt(after.speedMph)} mph</td></tr>
              <tr><td>轉速</td><td>{fmt(before.spinRpm, 0)} rpm</td><td>{fmt(after.spinRpm, 0)} rpm</td></tr>
              <tr><td>旋轉軸</td><td>{fmt(before.axis)}°</td><td>{fmt(after.axis)}°</td></tr>
              <tr><td>有效旋轉</td><td>{fmt(before.efficiency)}%</td><td>{fmt(after.efficiency)}%</td></tr>
              <tr><td>出手角（垂直／水平）</td><td>{fmt(before.vAngle, 2)}° / {fmt(before.hAngle, 2)}°</td><td>{fmt(after.vAngle, 2)}° / {fmt(after.hAngle, 2)}°</td></tr>
              <tr><td>目標點 (x, z)</td><td>({fmt(before.targetX, 2)}, {fmt(before.targetZ, 2)}) ft</td><td>({fmt(after.targetX, 2)}, {fmt(after.targetZ, 2)}) ft</td></tr>
              <tr><td>命中殘差</td><td>{fmt((r.initial.aimError / IN) * 25.4, 3)} mm</td><td>{fmt((r.best.aimError / IN) * 25.4, 3)} mm {r.best.aimConverged ? '✓' : '⚠ 未收斂'}</td></tr>
            </tbody></table></div>
          {r.atBound.length > 0 && <Note>⚠ 最佳解貼在界線上：{r.atBound.map((k: OptKey) => ({ speed: '球速', spinRate: '轉速', spinAxis: '旋轉軸', efficiency: '有效旋轉', targetX: '目標 x', targetZ: '目標 z' } as Record<string, string>)[k]).join('、')}。結果受限於你設定的範圍；放寬界線可能得到更好的解。</Note>}
          <div className="row">
            <button className="primary" onClick={() => { lab.replacePitch(target.entry.id, r.best.params); lab.notify(`已將最佳化參數套用到「${target.entry.name}」`); }}>套用到「{target.entry.name}」</button>
            <span className="muted">套用後 3D 場景、指標、圖表與矩陣會以實際積分結果更新。</span>
          </div>
        </div>
      )}
    </div>
  );
}
