import { useRef, useState } from 'react';
import { comparisonCSV, paramsCSV, trajectoryCSV } from '../physics/export';
import { useStore } from '../state/store';
import { useActiveRow, useRows } from './hooks';
import { sceneRef } from './sceneRef';
import { download, downloadDataUrl } from './widgets';

export function ExportTab() {
  const rows = useRows();
  const { entry, comp } = useActiveRow();
  const store = useStore();
  const [units, setUnits] = useState<'si' | 'imperial'>('si');
  const fileRef = useRef<HTMLInputElement>(null);
  const safe = (e: typeof entry) => `${e.params.typeId}-${Math.round(e.params.speed / 0.44704)}mph-${e.params.hand}`.replace(/[^\w-]+/g, '_');
  return (
    <div className="tab-body">
      <div className="export-grid">
        <div className="card">
          <h4>投球參數 CSV</h4>
          <p className="note">所有球路的完整參數（UI 單位）與主要結果。</p>
          <button onClick={() => download('pitch-parameters.csv', paramsCSV(rows.map((r) => ({ entry: r.entry, metrics: r.comp.metrics }))), 'text/csv;charset=utf-8')}>下載參數 CSV</button>
        </div>
        <div className="card">
          <h4>完整飛行軌跡 CSV</h4>
          <p className="note">目前選取球路：時間、三維位置、速度、加速度與各分力。</p>
          <label>單位 <select value={units} onChange={(e) => setUnits(e.target.value as 'si' | 'imperial')}><option value="si">SI（m, m/s, m/s²）</option><option value="imperial">英制（ft, ft/s, ft/s²）</option></select></label>
          <button onClick={() => download(`trajectory-${safe(entry)}.csv`, trajectoryCSV(comp.traj, units), 'text/csv;charset=utf-8')}>下載軌跡 CSV</button>
        </div>
        <div className="card">
          <h4>球種比較結果 CSV</h4>
          <p className="note">各球路的球速、位移、進壘位置等比較表。</p>
          <button onClick={() => download('pitch-comparison.csv', comparisonCSV(rows.map((r) => ({ entry: r.entry, metrics: r.comp.metrics }))), 'text/csv;charset=utf-8')}>下載比較 CSV</button>
        </div>
        <div className="card">
          <h4>圖片 PNG</h4>
          <p className="note">3D 場景畫面。各圖表右上角的「PNG」按鈕可下載該圖表；好球帶圖亦有 PNG 按鈕。</p>
          <button onClick={() => { const c = sceneRef.current; if (c) downloadDataUrl('scene-3d.png', c.screenshot()); }}>下載 3D 場景 PNG</button>
        </div>
        <div className="card">
          <h4>專案檔 JSON</h4>
          <p className="note">儲存所有球路、設定與顯示選項，之後可重新載入。瀏覽器也會自動儲存最近的專案。</p>
          <button onClick={() => download('pitching-project.json', JSON.stringify(store.toProject(), null, 2), 'application/json')}>儲存專案 JSON</button>
          <button onClick={() => fileRef.current?.click()}>載入專案 JSON…</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try { store.loadProject(await f.text()); store.notify(`已載入專案：${f.name}`); } catch (err) { store.notify(`載入失敗：${(err as Error).message}`); }
            e.target.value = '';
          }} />
          <button className="danger" onClick={() => { if (confirm('重設所有球路與設定？')) store.resetAll(); }}>重設全部</button>
        </div>
      </div>
    </div>
  );
}
