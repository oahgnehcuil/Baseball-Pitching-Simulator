import { useEffect, useState } from 'react';
import { AnalysisPanel } from './ui/AnalysisPanel';
import { BottomTabs } from './ui/BottomTabs';
import { ParamPanel } from './ui/ParamPanel';
import { Scene3D } from './ui/Scene3D';
import { StrikeZone } from './ui/StrikeZone';
import { Segmented } from './ui/widgets';
import { useStore } from './state/store';
import { useActiveRow } from './ui/hooks';
import { LabApp } from './ui/lab/LabApp';
import { useLab } from './state/lab';

export default function App() {
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const message = useStore((s) => s.message);
  const notify = useStore((s) => s.notify);
  const setMode = useStore((s) => s.setActiveMode);
  const { entry } = useActiveRow();
  const [about, setAbout] = useState(false);
  const appMode = useLab((s) => s.appMode);
  const setAppMode = useLab((s) => s.setAppMode);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { if (!message) return; const id = setTimeout(() => notify(null), 6000); return () => clearTimeout(id); }, [message, notify]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="logo">⚾</span><div><b>棒球投球物理模擬器</b><small>Baseball Pitching Simulator · RK4 · Magnus · Statcast</small></div></div>
        <div className="top-actions">
          <Segmented value={appMode} onChange={setAppMode} title="工作區" options={[
            { id: 'sim', label: '投球模擬器', title: '單球／多球模擬、Statcast、敏感度分析' },
            { id: 'lab', label: 'Pitch Tunneling 共軌分析', title: '共用出手點的多球路共軌效應分析' }]} />
          {appMode === 'sim' && <Segmented value={entry.mode} onChange={setMode} title="兩個獨立模式" options={[
            { id: 'physics', label: 'Physics Simulation', title: '依物理參數積分球路' },
            { id: 'statcast', label: 'Statcast Reconstruction', title: '用 Statcast 實測加速度重建球路' }]} />}
          <button onClick={() => setAbout(true)}>說明</button>
          <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="切換深淺色">{theme === 'dark' ? '☀ 淺色' : '🌙 深色'}</button>
        </div>
      </header>
      {message && <div className="toast" role="alert" onClick={() => notify(null)}>{message}</div>}
      {appMode === 'lab' ? <LabApp /> : <main className="layout">
        <aside className="left card-pane"><div className="pane-title">投球參數</div><ParamPanel /></aside>
        <section className="center"><Scene3D /></section>
        <aside className="right card-pane">
          <div className="pane-title">即時分析</div>
          <AnalysisPanel />
          <StrikeZone />
        </aside>
        <section className="bottom-pane"><BottomTabs /></section>
      </main>}
      {about && <About onClose={() => setAbout(false)} />}
    </div>
  );
}

function About({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <h3>使用說明</h3>
        <ul>
          <li><b>座標系</b>（Statcast）：原點在本壘板後尖角；x 向捕手右手邊（一壘側）為正；y 朝投手丘；z 向上。好球帶圖為捕手視角。</li>
          <li><b>旋轉軸</b>：180° = 純後旋；0°/360° = 純前旋；90° = 朝 +x 的側旋力。有效旋轉 = cos(陀螺角)。</li>
          <li><b>目標位置模式</b>：點擊右側好球帶，程式以牛頓法反求出手角度，軌跡仍由 RK4 積分。</li>
          <li><b>Statcast 重建</b>：以實測加速度重建，不重複加入重力或 Magnus。需先匯入 CSV 並加入球路。</li>
          <li><b>Pitch Tunneling 共軌分析</b>：頂端切換工作區；多顆球共用出手點，分別以時間／距離基準比較間距、視角差，並可自動最佳化。</li>
          <li><b>3D 場景</b>：左鍵旋轉、滾輪縮放、右鍵平移；上方可切換 6 種視角與圖層。</li>
        </ul>
        <p className="note">所有球種預設值皆為「模擬預設值」，非逐項查證之 MLB 統計；Drag/Lift 係數為 Nathan 等人的文獻經驗值，未宣稱符合 Statcast。詳見 README。</p>
        <button className="primary" onClick={onClose}>關閉</button>
      </div>
    </div>
  );
}
