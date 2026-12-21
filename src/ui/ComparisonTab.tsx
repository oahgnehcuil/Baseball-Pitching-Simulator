import { FT, IN, MPH } from '../physics/units';
import { useStore } from '../state/store';
import { useRows } from './hooks';

export function ComparisonTab() {
  const rows = useRows();
  const s = useStore();
  const ref = rows.find((r) => r.entry.id === s.activeId) ?? rows[0];
  const d = (a: number, b: number, scale: number, dec = 1) => { const v = (a - b) / scale; return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(dec)}`; };
  return (
    <div className="tab-body">
      <div className="toolbar">
        <button className="primary" onClick={() => s.addPitch('new')}>＋ 新增球路</button>
        <button onClick={() => s.addPitch('copy')} title="複製目前選取的球路">⎘ 複製目前球路</button>
        <button onClick={() => s.removePitch(s.activeId)} title="刪除目前選取的球路">🗑 刪除目前球路</button>
        <span className="muted">點選列以編輯該球路（左側參數面板）。「Δ」欄位為相對於目前選取球路的差異。</span>
      </div>
      <div className="table-wrap">
        <table className="grid" data-testid="comparison-table">
          <thead>
            <tr>
              <th>顯示</th><th>顏色</th><th>名稱</th><th>手</th><th>來源</th>
              <th>出手球速 mph</th><th>進壘球速 mph</th><th>飛行 s</th><th>HB in</th><th>IVB in</th>
              <th>VAA °</th><th>HAA °</th><th>Plate X ft</th><th>Plate Z ft</th><th>延伸 ft</th><th>出手 x,z ft</th><th>區域</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ entry, comp }) => {
              const m = comp.metrics;
              const isRef = entry.id === ref.entry.id;
              return (
                <tr key={entry.id} className={isRef ? 'sel' : ''} onClick={() => s.setActive(entry.id)}>
                  <td><input type="checkbox" checked={entry.visible} onClick={(e) => e.stopPropagation()} onChange={() => s.toggleVisible(entry.id)} aria-label={`顯示 ${entry.name}`} /></td>
                  <td><input type="color" value={entry.color} onClick={(e) => e.stopPropagation()} onChange={(e) => s.setColor(entry.id, e.target.value)} aria-label="顏色" /></td>
                  <td><input className="text slim" value={entry.name} onClick={(e) => e.stopPropagation()} onChange={(e) => s.rename(entry.id, e.target.value)} /></td>
                  <td>{entry.params.hand}</td>
                  <td>{comp.traj.kind === 'statcast' ? 'Statcast' : '物理'}</td>
                  <td>{(m.releaseSpeed / MPH).toFixed(1)}{!isRef && <em>{d(m.releaseSpeed, ref.comp.metrics.releaseSpeed, MPH)}</em>}</td>
                  <td>{(m.plateSpeed / MPH).toFixed(1)}{!isRef && <em>{d(m.plateSpeed, ref.comp.metrics.plateSpeed, MPH)}</em>}</td>
                  <td>{m.flightTime.toFixed(3)}{!isRef && <em>{d(m.flightTime, ref.comp.metrics.flightTime, 0.001, 0)} ms</em>}</td>
                  <td>{(m.hb / IN).toFixed(1)}{!isRef && <em>{d(m.hb, ref.comp.metrics.hb, IN)}</em>}</td>
                  <td>{(m.ivb / IN).toFixed(1)}{!isRef && <em>{d(m.ivb, ref.comp.metrics.ivb, IN)}</em>}</td>
                  <td>{m.vaa.toFixed(2)}{!isRef && <em>{d(m.vaa, ref.comp.metrics.vaa, 1, 2)}</em>}</td>
                  <td>{m.haa.toFixed(2)}{!isRef && <em>{d(m.haa, ref.comp.metrics.haa, 1, 2)}</em>}</td>
                  <td>{(m.plateX / FT).toFixed(2)}</td>
                  <td>{(m.plateZ / FT).toFixed(2)}</td>
                  <td>{(entry.params.extension / FT).toFixed(2)}</td>
                  <td>{(m.releasePos[0] / FT).toFixed(2)}, {(m.releasePos[2] / FT).toFixed(2)}</td>
                  <td>{m.zone.zone}{m.zone.inZone ? '' : '✗'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note">範例：新增一顆 95 mph 四縫線速球後按「複製」，把副本的「有效旋轉」調成 70%，即可比較有效旋轉比例對 IVB / HB 的影響；所有球路會同步在 3D 場景與好球帶圖中播放。</p>
    </div>
  );
}
