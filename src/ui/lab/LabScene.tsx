import { useEffect, useMemo, useRef } from 'react';
import { initialSpin, planeY } from '../../physics/engine';
import { releasePoint } from '../../physics/tunnelLab';
import { SceneController, type SceneItem } from '../../render/SceneController';
import type { Layers } from '../../state/store';
import { useStore } from '../../state/store';
import { useLab, type LabView } from '../../state/lab';
import { FRAME, usePlayback } from '../../state/playback';
import { useCursor } from '../../state/cursor';
import { sceneRef } from '../sceneRef';
import { Segmented, Toggle, NumberInput } from '../widgets';
import { useLabRows, useTunnelConfig } from './hooks';

const VIEWS: { id: LabView; label: string; title: string }[] = [
  { id: 'batter', label: '打者視角', title: 'Batter\'s View：相機在打者眼睛，視野收窄' },
  { id: 'catcher', label: '捕手視角', title: 'Catcher\'s View' },
  { id: 'pitcher', label: '投手視角', title: 'Pitcher\'s View' },
  { id: 'side', label: '側面', title: 'Side View' },
  { id: 'top', label: '俯視', title: 'Top View' },
  { id: 'free', label: '自由 3D', title: '可旋轉、縮放、平移' },
];

/** Tunneling 場景只保留與球路有關的圖層（關閉力向量，避免遮擋） */
const LAB_LAYERS: Layers = {
  path: true, straight: false, spinless: false, spinAxis: false, gravity: false, drag: false, magnus: false, ssw: false,
  total: false, releasePoints: false, timeMarks: false, pitcher: true, zone: true, trail: true,
};

export function LabScene() {
  const hostRef = useRef<HTMLDivElement>(null);
  const rows = useLabRows();
  const lab = useLab();
  const cfg = useTunnelConfig();
  const { settings, theme, ballScale } = useStore();
  const setScales = useStore((s) => s.setScales);

  useEffect(() => {
    const c = new SceneController(hostRef.current!);
    sceneRef.current = c;
    return () => { c.dispose(); sceneRef.current = null; useCursor.getState().setCursor(null); };
  }, []);

  const items: SceneItem[] = useMemo(() => rows.map(({ entry, comp }) => ({
    id: entry.id, color: entry.color, visible: entry.visible, active: entry.id === lab.refId,
    traj: comp.traj, spinless: comp.spinless, params: entry.params, omega: initialSpin(entry.params),
  })), [rows, lab.refId]);

  useEffect(() => {
    const c = sceneRef.current;
    if (!c) return;
    const visible = rows.filter((r) => r.entry.visible);
    c.setLab({
      items: visible.map((r) => ({ id: r.entry.id, color: r.entry.color, traj: r.comp.traj })),
      refId: lab.refId, compareMode: lab.compareMode, tunnelDist: cfg.tunnelDist, showPlane: lab.showPlane, showPlate: lab.showPlate, showLabels: lab.showLabels,
      release: releasePoint(lab.shared), eye: cfg.eye, yPlane: planeY(settings.plateRef), theme,
    });
    c.setConfig({ layers: LAB_LAYERS, ballScale, vectorScale: 0.06, view: lab.view, batterHand: settings.batterHand, szTop: settings.szTop, szBot: settings.szBot, yPlane: planeY(settings.plateRef), theme });
    c.setItems(items);
    // setItems 會把播放長度設為最長飛行時間；距離基準以參考球為準
    if (lab.compareMode === 'distance') {
      const ref = visible.find((r) => r.entry.id === lab.refId) ?? visible[0];
      if (ref) usePlayback.getState().setDuration(Math.max(0.05, ref.comp.traj.tFlight));
    }
  }, [items, rows, lab.refId, lab.compareMode, lab.showPlane, lab.showPlate, lab.showLabels, lab.shared, lab.view, cfg, settings, theme, ballScale]);

  return (
    <div className="scene-wrap">
      <div className="scene-host" ref={hostRef} data-testid="lab-scene" />
      <div className="scene-top">
        <Segmented value={lab.view} options={VIEWS} onChange={(v) => { if (v === lab.view) sceneRef.current?.recenter(); lab.setView(v); }} />
        <details className="layer-menu">
          <summary>顯示選項</summary>
          <div className="layer-body">
            <Toggle label="共軌分析平面" checked={lab.showPlane} onChange={(v) => lab.setFlag('showPlane', v)} />
            <Toggle label="平面／本壘間距標示" checked={lab.showPlate} onChange={(v) => lab.setFlag('showPlate', v)} />
            <Toggle label="文字標籤" checked={lab.showLabels} onChange={(v) => lab.setFlag('showLabels', v)} />
            <label className="slider-inline">球放大 ×{ballScale.toFixed(1)}
              <input type="range" min={1} max={10} step={0.5} value={ballScale} onChange={(e) => setScales({ ballScale: Number(e.target.value) })} /></label>
          </div>
        </details>
      </div>
      <div className="scene-legend">
        {rows.map(({ entry }) => (
          <button key={entry.id} className={`legend-btn${entry.visible ? '' : ' off'}`} onClick={() => lab.toggleVisible(entry.id)} title="顯示／隱藏此球路">
            <i style={{ background: entry.color }} />{entry.name}
          </button>
        ))}
        <span className="legend-sep">座標：x→捕手右、y→投手丘、z→上</span>
      </div>
      <LabPlayback />
    </div>
  );
}

function LabPlayback() {
  const { t, duration, playing, speed, loop } = usePlayback();
  const pb = usePlayback.getState();
  const lab = useLab();
  const speeds = [0.01, 0.05, 0.1, 0.25, 0.5, 1];
  return (
    <div className="playback lab-playback" role="group" aria-label="播放控制">
      <Segmented value={lab.compareMode} onChange={lab.setCompareMode} title="同步方式" options={[
        { id: 'time', label: '時間基準', title: '比較出手後相同時間點的球位置' },
        { id: 'distance', label: '距離基準', title: '比較球抵達相同縱向距離（y）時的位置；快球先到、慢球後到' }]} />
      <button onClick={() => pb.step(-1)} title="上一格（1/240 秒）">⏮︎</button>
      <button className="primary" onClick={pb.toggle} title="播放 / 暫停">{playing ? '⏸ 暫停' : '▶ 播放'}</button>
      <button onClick={() => pb.step(1)} title="下一格（1/240 秒）">⏭︎</button>
      <button onClick={pb.replay} title="從頭重播">↻</button>
      <input className="scrub" type="range" min={0} max={duration} step={FRAME / 4} value={Math.min(t, duration)} onChange={(e) => pb.seek(Number(e.target.value))} aria-label="時間軸" />
      <span className="time">{Math.min(t, duration).toFixed(3)} / {duration.toFixed(3)} s</span>
      <select value={speed} onChange={(e) => pb.setSpeed(Number(e.target.value))} title="播放速度" aria-label="播放速度">
        {speeds.map((x) => <option key={x} value={x}>{x === 1 ? '1× 真實速度' : `${x}×`}</option>)}
        {!speeds.includes(speed) && <option value={speed}>{speed}×</option>}
      </select>
      <button className={speed <= 0.1 ? 'on' : ''} onClick={() => pb.setSpeed(speed <= 0.1 ? 1 : 0.1)} title="慢動作（0.1×）切換">🐢 慢動作</button>
      <Toggle label="循環" checked={loop} onChange={pb.setLoop} />
      <label className="inline tunnel-ctl" title="共軌分析平面距本壘的縱向距離（預設 23.8 ft，可調；並非所有打者固定的辨識時機）">
        共軌平面距本壘 <NumberInput value={lab.tunnelDistFt} step={0.1} width={58} onCommit={lab.setTunnelDistFt} /> ft
      </label>
      <input className="scrub short" type="range" min={5} max={55} step={0.1} value={lab.tunnelDistFt} onChange={(e) => lab.setTunnelDistFt(Number(e.target.value))} aria-label="移動共軌分析平面" />
    </div>
  );
}
