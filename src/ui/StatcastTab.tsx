import { useMemo, useRef, useState } from 'react';
import { parseStatcastCSV, COLUMN_UNITS, type StatcastPitch } from '../statcast/parse';
import { makeSyntheticCSV } from '../statcast/synthetic';
import { validateAgainstStatcast } from '../statcast/validate';
import { hasReconstructionData } from '../statcast/reconstruct';
import { useStore } from '../state/store';
import { IN } from '../physics/units';
import { PlotlyChart } from './PlotlyChart';
import { Segmented, NumberInput } from './widgets';

export function StatcastTab() {
  const sc = useStore((s) => s.statcast);
  const setSc = useStore((s) => s.setStatcast);
  const add = useStore((s) => s.addStatcastPitch);
  const active = useStore((s) => s.active());
  const fileRef = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState('');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [maxVal, setMaxVal] = useState(300);
  const [busy, setBusy] = useState(false);
  const [axisSrc, setAxisSrc] = useState<'reported' | 'implied'>('reported');

  const load = (text: string, name: string, synthetic = false) => {
    try {
      const { pitches, report } = parseStatcastCSV(text);
      setSc({ pitches, report, fileName: name, validation: null, isSynthetic: synthetic });
      setErr('');
    } catch (e) { setErr((e as Error).message); }
  };

  const types = useMemo(() => [...new Set(sc.pitches.map((p) => p.pitch_type).filter(Boolean))].sort(), [sc.pitches]);
  const filtered = useMemo(() => sc.pitches.filter((p) => (!type || p.pitch_type === type) && (!q || `${p.player_name} ${p.pitch_name}`.toLowerCase().includes(q.toLowerCase()))).slice(0, 300), [sc.pitches, type, q]);
  const r = sc.report;

  const runValidation = () => {
    setBusy(true);
    setTimeout(() => {
      try { setSc({ validation: validateAgainstStatcast(sc.pitches, active.params, { max: maxVal, axis: axisSrc }) }); } catch (e) { setErr((e as Error).message); }
      setBusy(false);
    }, 20);
  };
  const v = sc.validation;

  return (
    <div className="tab-body">
      <div className="statcast-top">
        <div className="card">
          <h4>匯入 Baseball Savant 逐球 CSV</h4>
          <p className="note">
            從 <a href="https://baseballsavant.mlb.com/statcast_search" target="_blank" rel="noreferrer">Statcast Search</a> 下載 CSV（欄位說明見 <a href="https://baseballsavant.mlb.com/csv-docs" target="_blank" rel="noreferrer">csv-docs</a>）。
            本程式不直接連線 Savant，也不內建任何真實球員資料；匯入的檔案只在你的瀏覽器中處理。
          </p>
          <div className="row">
            <button className="primary" onClick={() => fileRef.current?.click()}>選擇 CSV 檔…</button>
            <button onClick={() => load(makeSyntheticCSV(120, 2025, 2025), '合成示範資料.csv', true)} title="由本模擬器產生、格式與 Statcast 相同的「合成」資料，只用來示範流程">載入合成示範資料</button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) load(await f.text(), f.name); e.target.value = ''; }} />
          </div>
          {err && <p className="err">{err}</p>}
          {sc.isSynthetic && <p className="warn-box">⚠ 目前載入的是<b>合成資料</b>（player_name = SYNTHETIC），不是真實 MLB 投球。</p>}
        </div>
        <div className="card">
          <h4>重建設定</h4>
          <div className="row"><span className="inline">軌跡錨點</span>
            <Segmented value={sc.anchor} onChange={(a) => setSc({ anchor: a })} options={[{ id: 'release', label: '出手點', title: '軌跡通過 release_pos_x/y/z' }, { id: 'plate', label: 'plate_x/z', title: '軌跡通過記錄的 plate_x/plate_z' }]} /></div>
          <div className="row"><span className="inline">plate 參考面</span>
            <Segmented value={sc.plateOverride} onChange={(a) => setSc({ plateOverride: a })} options={[{ id: 'auto', label: '依年份' }, { id: 'front', label: '前緣' }, { id: 'middle', label: '中線' }]} /></div>
          <p className="note">重建模式使用 Statcast 擬合的 vx0..vz0、ax..az（y = 50 ft 參考）；實測加速度已含重力、阻力與 Magnus，因此重建時不再另外加入這些力。
            2026 年起 plate_x/plate_z 改在本壘板中線（8.5 in）而非前緣（17 in）；本程式依 game_year 自動判斷，並可換算到任一平面再比較。</p>
        </div>
      </div>

      {r && (
        <div className="report">
          <h4>匯入檢查 · {sc.fileName}</h4>
          <div className="report-grid">
            <div><b>{r.totalRows}</b> 列 · <b>{r.usableReconstruction}</b> 列可重建 · <b>{r.usablePhysics}</b> 列可建立物理參數</div>
            <div>年份：{r.years.length ? r.years.join('、') : '未知'}</div>
            {r.plateRefNotes.map((n) => <div key={n}>📐 {n}</div>)}
            {r.unitNotes.map((n) => <div key={n}>🔧 {n}</div>)}
            {r.aliasUsed.map((n) => <div key={n}>🔁 欄位別名：{n}</div>)}
            {r.warnings.map((n) => <div key={n} className="warn">⚠ {n}</div>)}
          </div>
          <details>
            <summary>欄位對照（{r.found.length} 個找到 / {r.missing.length} 個缺少）</summary>
            <table className="grid slim"><thead><tr><th>欄位</th><th>單位</th><th>狀態</th><th>缺失值數</th></tr></thead>
              <tbody>{[...r.found, ...r.missing].map((c) => (
                <tr key={c}><td>{c}</td><td>{COLUMN_UNITS[c] ?? ''}</td><td>{r.found.includes(c) ? '✓' : '✗ 缺少'}</td><td>{r.missingCounts[c] ?? 0}</td></tr>))}</tbody></table>
          </details>

          <h4>資料瀏覽</h4>
          <div className="toolbar">
            <label>球種 <select value={type} onChange={(e) => setType(e.target.value)}><option value="">全部</option>{types.map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>搜尋 <input className="text slim" value={q} onChange={(e) => setQ(e.target.value)} placeholder="球員 / 球種名稱" /></label>
            <span className="muted">顯示前 {filtered.length} 筆（共 {sc.pitches.length}）</span>
          </div>
          <div className="table-wrap tall">
            <table className="grid slim">
              <thead><tr><th>#</th><th>球種</th><th>手</th><th>球速</th><th>轉速</th><th>軸</th><th>延伸</th><th>pfx_x in</th><th>pfx_z in</th><th>plate_x</th><th>plate_z</th><th>加入</th></tr></thead>
              <tbody>
                {filtered.map((p) => <Row key={p.row} p={p} add={add} />)}
              </tbody>
            </table>
          </div>

          <h4>以真實資料驗證物理模型</h4>
          <div className="toolbar">
            <label>最多驗證 <NumberInput value={maxVal} step={50} width={64} onCommit={(x) => setMaxVal(Math.max(1, Math.round(x)))} /> 筆</label>
            <label>旋轉軸來源 <Segmented value={axisSrc} onChange={setAxisSrc} options={[{ id: 'reported', label: 'CSV 回報', title: '使用 spin_axis' }, { id: 'implied', label: '由加速度反推', title: '以實測 Magnus 加速度方向反推軸向；可吸收 SSW 等無法由旋轉軸解釋的作用' }]} /></label>
            <button className="primary" onClick={runValidation} disabled={busy || !r.usableReconstruction}>{busy ? '計算中…' : '執行驗證'}</button>
            <span className="muted">以 RK4 從每球的出手條件積分到該球 plate 的參考面，與 CSV 記錄的 plate_x / plate_z 比較。有效旋轉為由該球實測加速度反推的「模型隱含值」。</span>
          </div>
          {v && (
            <div className="validation">
              <div className="metric-grid six">
                <div className="metric"><span className="m-label">樣本數</span><span className="m-value">{v.n}<small> （略過 {v.skipped}）</small></span></div>
                <div className="metric"><span className="m-label">RMS 位置誤差</span><span className="m-value">{(v.rms / IN).toFixed(2)}<small> in</small></span></div>
                <div className="metric"><span className="m-label">中位數</span><span className="m-value">{(v.median / IN).toFixed(2)}<small> in</small></span></div>
                <div className="metric"><span className="m-label">95 百分位</span><span className="m-value">{(v.p95 / IN).toFixed(2)}<small> in</small></span></div>
                <div className="metric"><span className="m-label">平均偏差 (x, z)</span><span className="m-value">{(v.meanErrX / IN).toFixed(2)}, {(v.meanErrZ / IN).toFixed(2)}<small> in</small></span></div>
                <div className="metric"><span className="m-label">重建 vs 記錄 RMS</span><span className="m-value">{(v.recRms / IN).toFixed(2)}<small> in</small></span></div>
                <div className="metric" title="隱含有效旋轉 > 100% 的比例；偏高代表升力模型低估"><span className="m-label">隱含有效旋轉 &gt; 100%</span><span className="m-value">{(v.clippedFraction * 100).toFixed(1)}<small>%</small></span></div>
              </div>
              <PlotlyChart height={240} filename="validation-error-hist" title="進壘位置誤差分佈（in）"
                data={[histogram(v.perPitch.map((x) => x.err3 / IN))]} layout={{ xaxis: { title: '模擬 − 記錄（in，平面內距離）' }, yaxis: { title: '球數' } }} />
              <p className="note">旋轉軸來源：{v.axis === 'reported' ? 'CSV 的 spin_axis' : '由實測加速度方向反推'}。若「回報軸」誤差遠大於「由加速度反推」，代表該類球的實際運動含有旋轉軸無法解釋的成分（如接縫位移尾流 SSW）。</p>
              <table className="grid slim"><thead><tr><th>球種</th><th>n</th><th>RMS in</th><th>|回報軸 − 隱含軸| °</th></tr></thead><tbody>
                {Object.entries(v.byType).map(([k, b]) => <tr key={k}><td>{k}</td><td>{b.n}</td><td>{(b.rms / IN).toFixed(2)}</td><td>{b.axisAbs.toFixed(1)}</td></tr>)}</tbody></table>
            </div>
          )}
        </div>
      )}
      {!r && <p className="note">尚未匯入資料。投手搜尋、球季選擇等線上功能需要連線 Baseball Savant；在無法取得合法穩定的直接存取時，請改用上方 CSV 匯入（Savant 網站的 Statcast Search 可依投手與球季篩選後匯出 CSV）。</p>}
    </div>
  );
}

function Row({ p, add }: { p: StatcastPitch; add: (p: StatcastPitch, as: 'physics' | 'statcast') => void }) {
  const f = (v: number | null, d = 1) => (v === null ? '—' : v.toFixed(d));
  const ok = hasReconstructionData(p);
  return (
    <tr>
      <td>{p.row}</td><td>{p.pitch_type}</td><td>{p.p_throws}</td><td>{f(p.release_speed)}</td><td>{f(p.release_spin_rate, 0)}</td><td>{f(p.spin_axis, 0)}</td><td>{f(p.release_extension, 2)}</td>
      <td>{p.pfx_x === null ? '—' : (p.pfx_x * 12).toFixed(1)}</td><td>{p.pfx_z === null ? '—' : (p.pfx_z * 12).toFixed(1)}</td><td>{f(p.plate_x, 2)}</td><td>{f(p.plate_z, 2)}</td>
      <td className="nowrap"><button className="mini" onClick={() => add(p, 'physics')} disabled={p.release_pos_x === null}>物理</button> <button className="mini" onClick={() => add(p, 'statcast')} disabled={!ok}>重建</button></td>
    </tr>
  );
}

/** 手動分箱的長條圖（plotly basic 版本不含 histogram trace） */
function histogram(vals: number[], bins = 30) {
  const max = Math.max(1e-6, ...vals);
  const w = max / bins;
  const counts = new Array(bins).fill(0);
  for (const v of vals) counts[Math.min(bins - 1, Math.floor(v / w))]++;
  return { type: 'bar', x: counts.map((_, i) => (i + 0.5) * w), y: counts, width: w * 0.95, marker: { color: '#4cc9f0' }, hovertemplate: '%{x:.2f} in：%{y} 球<extra></extra>' };
}
