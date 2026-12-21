import { useEffect, useMemo, useRef } from 'react';
import { initialSpin, planeY } from '../physics/engine';
import { SceneController, type SceneItem } from '../render/SceneController';
import { FRAME, usePlayback } from '../state/playback';
import { useStore, type Layers, type ViewId } from '../state/store';
import { useRows } from './hooks';
import { sceneRef } from './sceneRef';
import { Segmented, Toggle } from './widgets';

const VIEWS: { id: ViewId; label: string; title: string }[] = [
  { id: 'pitcher', label: '投手視角', title: 'Pitcher\'s View' },
  { id: 'catcher', label: '捕手視角', title: 'Catcher\'s View' },
  { id: 'batter', label: '打者視角', title: 'Batter\'s View' },
  { id: 'side', label: '側面', title: 'Side View（投手在左、本壘在右）' },
  { id: 'top', label: '俯視', title: 'Top View（上方為投手丘）' },
  { id: 'free', label: '自由 3D', title: 'Free 3D View（可旋轉、縮放、平移）' },
];

const LAYER_LABELS: [keyof Layers, string, string?][] = [
  ['path', '球路'], ['trail', '已飛行軌跡'], ['straight', '直線參考路徑', '沿初速方向、無重力、無阻力、無旋轉'], ['spinless', '無旋轉球路', '相同初始條件，只受重力與空氣阻力'],
  ['spinAxis', '旋轉軸'], ['gravity', '重力向量'], ['drag', '阻力向量'], ['magnus', 'Magnus 力向量'], ['ssw', 'SSW/蝴蝶球力'], ['total', '總加速度（Statcast 實測）'],
  ['releasePoints', '出手點'], ['timeMarks', '時間刻度（50 ms）'], ['pitcher', '投手模型'], ['zone', '好球帶'],
];

export function Scene3D() {
  const hostRef = useRef<HTMLDivElement>(null);
  const rows = useRows();
  const activeId = useStore((s) => s.activeId);
  const { layers, ballScale, vectorScale, view, settings, theme } = useStore();
  const setView = useStore((s) => s.setView);
  const setLayer = useStore((s) => s.setLayer);
  const setScales = useStore((s) => s.setScales);

  useEffect(() => {
    const c = new SceneController(hostRef.current!);
    sceneRef.current = c;
    return () => { c.dispose(); sceneRef.current = null; };
  }, []);

  const items: SceneItem[] = useMemo(() => rows.map(({ entry, comp }) => ({
    id: entry.id, color: entry.color, visible: entry.visible, active: entry.id === activeId,
    traj: comp.traj, spinless: comp.spinless, params: entry.params, omega: initialSpin(entry.params),
  })), [rows, activeId]);

  useEffect(() => {
    const c = sceneRef.current;
    if (!c) return;
    c.setConfig({ layers, ballScale, vectorScale, view, batterHand: settings.batterHand, szTop: settings.szTop, szBot: settings.szBot, yPlane: planeY(settings.plateRef), theme });
    c.setItems(items);
  }, [items, layers, ballScale, vectorScale, view, settings, theme]);

  return (
    <div className="scene-wrap">
      <div className="scene-host" ref={hostRef} data-testid="scene" />
      <div className="scene-top">
        <Segmented value={view} options={VIEWS} onChange={(v) => { if (v === view) sceneRef.current?.recenter(); setView(v); }} />
        <details className="layer-menu">
          <summary>圖層 / 向量</summary>
          <div className="layer-body">
            {LAYER_LABELS.map(([k, label, title]) => <Toggle key={k} label={label} title={title} checked={layers[k]} onChange={(v) => setLayer(k, v)} />)}
            <label className="slider-inline">球放大 ×{ballScale.toFixed(1)}
              <input type="range" min={1} max={10} step={0.5} value={ballScale} onChange={(e) => setScales({ ballScale: Number(e.target.value) })} /></label>
            <label className="slider-inline">向量長度 ×{(vectorScale * 100).toFixed(0)}%
              <input type="range" min={0.01} max={0.2} step={0.01} value={vectorScale} onChange={(e) => setScales({ vectorScale: Number(e.target.value) })} /></label>
          </div>
        </details>
      </div>
      <div className="scene-legend">
        {rows.filter((r) => r.entry.visible).map(({ entry }) => (
          <span key={entry.id} className={entry.id === activeId ? 'active' : ''}><i style={{ background: entry.color }} />{entry.name}</span>
        ))}
        <span className="legend-sep">座標：x→捕手右、y→投手丘、z→上</span>
      </div>
      <PlaybackBar />
    </div>
  );
}

function PlaybackBar() {
  const { t, duration, playing, speed, loop } = usePlayback();
  const pb = usePlayback.getState();
  const speeds = [0.01, 0.05, 0.1, 0.25, 0.5, 1];
  return (
    <div className="playback" role="group" aria-label="播放控制">
      <button onClick={() => pb.step(-1)} title="上一格（1/240 秒）">⏮︎</button>
      <button className="primary" onClick={pb.toggle} title="播放 / 暫停">{playing ? '⏸ 暫停' : '▶ 播放'}</button>
      <button onClick={() => pb.step(1)} title="下一格（1/240 秒）">⏭︎</button>
      <button onClick={pb.replay} title="從頭重播">↻ 重播</button>
      <input className="scrub" type="range" min={0} max={duration} step={FRAME / 4} value={Math.min(t, duration)} onChange={(e) => pb.seek(Number(e.target.value))} aria-label="時間軸" />
      <span className="time">{Math.min(t, duration).toFixed(3)} / {duration.toFixed(3)} s</span>
      <select value={speed} onChange={(e) => pb.setSpeed(Number(e.target.value))} title="播放速度" aria-label="播放速度">
        {speeds.map((x) => <option key={x} value={x}>{x === 1 ? '1× 真實速度' : `${x}×`}</option>)}
        {!speeds.includes(speed) && <option value={speed}>{speed}×</option>}
      </select>
      <button className={speed <= 0.1 ? 'on' : ''} onClick={() => pb.setSpeed(speed <= 0.1 ? 1 : 0.1)} title="慢動作（0.1×）切換">🐢 慢動作</button>
      <Toggle label="循環" checked={loop} onChange={pb.setLoop} />
    </div>
  );
}
