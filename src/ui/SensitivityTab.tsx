import { useEffect, useMemo, useState } from 'react';
import { OUTPUTS, OUTPUT_MAP, runSweep, type SweepResult, type SweepSpec } from '../physics/sensitivity';
import { FIELDS, FIELD_MAP, toUI } from '../physics/params';
import { toCSV } from '../statcast/csv';
import { useStore } from '../state/store';
import { useActiveRow } from './hooks';
import { PlotlyChart } from './PlotlyChart';
import { NumberInput, Toggle, download } from './widgets';

const VARS = FIELDS.filter((f) => !['efficiency'].includes(f.key) || true);

const EXAMPLES: { label: string; key: string; from: number; to: number; outs: [string, string?]; reaim?: boolean }[] = [
  { label: 'Spin Rate vs. IVB', key: 'spinRate', from: 1000, to: 3200, outs: ['ivb'] },
  { label: 'Active Spin vs. Horizontal Break', key: 'efficiency', from: 0, to: 100, outs: ['hb'] },
  { label: 'Extension vs. Flight Time', key: 'extension', from: 5, to: 8, outs: ['flight'] },
  { label: 'Velocity vs. Vertical Drop', key: 'speed', from: 70, to: 105, outs: ['drop'] },
  { label: 'Spin Axis vs. Pitch Movement', key: 'spinAxis', from: 0, to: 360, outs: ['hb', 'ivb'] },
  { label: 'Arm Angle vs. Pitch Location', key: 'armAngle', from: -20, to: 85, outs: ['plateZ', 'plateX'] },
];

export function SensitivityTab() {
  const { entry } = useActiveRow();
  const settings = useStore((s) => s.settings);
  const [key, setKey] = useState('spinRate');
  const [from, setFrom] = useState(1000);
  const [to, setTo] = useState(3200);
  const [n, setN] = useState(23);
  const [o1, setO1] = useState('ivb');
  const [o2, setO2] = useState('');
  const [reaim, setReaim] = useState(false);
  const [auto, setAuto] = useState(true);
  const [res, setRes] = useState<SweepResult | null>(null);
  const [busy, setBusy] = useState(false);

  const def = FIELD_MAP[key];
  const step = n > 1 ? (to - from) / (n - 1) : 0;
  const spec: SweepSpec = { key, from, to, samples: n, outputs: [o1, ...(o2 && o2 !== o1 ? [o2] : [])], reaim };

  const run = () => {
    setBusy(true);
    setTimeout(() => {
      try { setRes(runSweep(entry.params, settings, spec)); } catch (e) { useStore.getState().notify(`敏感度分析失敗：${(e as Error).message}`); }
      setBusy(false);
    }, 10);
  };
  useEffect(() => {
    if (!auto) return;
    const id = setTimeout(run, 200);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, entry.params, settings, key, from, to, n, o1, o2, reaim]);

  const pickVar = (k: string) => { const d = FIELD_MAP[k]; setKey(k); setFrom(d.min); setTo(d.max); };
  const current = toUI(key, def.get(entry.params));

  const data = useMemo(() => {
    if (!res) return [];
    const tr: any[] = [];
    const a = OUTPUT_MAP[o1];
    tr.push({ type: 'scatter', mode: 'lines+markers', name: `${a.label} (${a.unit})`, x: res.x, y: res.series[o1], line: { width: 2.5, color: entry.color }, marker: { size: 6 } });
    if (o2 && o2 !== o1 && res.series[o2]) {
      const b = OUTPUT_MAP[o2];
      tr.push({ type: 'scatter', mode: 'lines+markers', name: `${b.label} (${b.unit})`, x: res.x, y: res.series[o2], yaxis: 'y2', line: { width: 2.5, color: '#ffb703', dash: 'dot' }, marker: { size: 6, symbol: 'square' } });
    }
    return tr;
  }, [res, o1, o2, entry.color]);

  const layout = useMemo(() => ({
    xaxis: { title: `${def.label}（${def.unit || '無因次'}）` },
    yaxis: { title: `${OUTPUT_MAP[o1].label}（${OUTPUT_MAP[o1].unit}）` },
    ...(o2 && o2 !== o1 ? { yaxis2: { title: `${OUTPUT_MAP[o2].label}（${OUTPUT_MAP[o2].unit}）` } } : {}),
    shapes: [{ type: 'line', yref: 'paper', y0: 0, y1: 1, x0: current, x1: current, line: { color: 'rgba(150,150,150,0.8)', dash: 'dot' } }],
    annotations: [{ x: current, yref: 'paper', y: 1, text: '目前值', showarrow: false, yanchor: 'bottom', font: { size: 10 } }],
  }), [def, o1, o2, current]);

  const exportCsv = () => {
    if (!res) return;
    const hdr = [`${def.label} [${def.unit}]`, ...spec.outputs.map((o) => `${OUTPUT_MAP[o].label} [${OUTPUT_MAP[o].unit}]`)];
    download('sensitivity.csv', toCSV([hdr, ...res.x.map((x, i) => [x, ...spec.outputs.map((o) => res.series[o][i])])]), 'text/csv;charset=utf-8');
  };

  return (
    <div className="tab-body">
      <div className="toolbar wrap">
        <label>範例
          <select value="" onChange={(e) => { const ex = EXAMPLES[Number(e.target.value)]; if (!ex) return; setKey(ex.key); setFrom(ex.from); setTo(ex.to); setO1(ex.outs[0]); setO2(ex.outs[1] ?? ''); setReaim(false); }}>
            <option value="">選擇範例…</option>{EXAMPLES.map((x, i) => <option key={x.label} value={i}>{x.label}</option>)}
          </select></label>
        <label>自變數
          <select value={key} onChange={(e) => pickVar(e.target.value)} aria-label="自變數">
            {VARS.map((f) => <option key={f.key} value={f.key}>{f.label}（{f.unit || '–'}）</option>)}
          </select></label>
        <label>起點 <NumberInput value={from} step={def.step} width={70} onCommit={setFrom} /></label>
        <label>終點 <NumberInput value={to} step={def.step} width={70} onCommit={setTo} /></label>
        <label>樣本數 <NumberInput value={n} step={1} width={56} onCommit={(v) => setN(Math.max(2, Math.min(400, Math.round(v))))} /></label>
        <label>步長 <NumberInput value={+step.toFixed(4)} step={def.step} width={70} onCommit={(v) => { if (v !== 0) setN(Math.max(2, Math.min(400, Math.round(Math.abs(to - from) / Math.abs(v)) + 1))); }} /></label>
        <label>Y 軸 <select value={o1} onChange={(e) => setO1(e.target.value)} aria-label="輸出一">{OUTPUTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
        <label>次 Y 軸 <select value={o2} onChange={(e) => setO2(e.target.value)} aria-label="輸出二"><option value="">（無）</option>{OUTPUTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
        <Toggle label="每點重新瞄準目標" checked={reaim} onChange={setReaim} title="啟用時，每個樣本會重新求解出手角度以命中目標；關閉時固定基準球的出手角度，觀察位置如何改變" />
        <Toggle label="自動更新" checked={auto} onChange={setAuto} />
        <button className="primary" onClick={run} disabled={busy}>{busy ? '計算中…' : '執行'}</button>
        <button onClick={exportCsv} disabled={!res}>匯出 CSV</button>
      </div>
      <p className="note">以目前選取的球路為基準，只改變自變數，其餘參數固定（含出手角度，除非勾選「每點重新瞄準」）。{def.hint ? `提示：${def.hint}` : ''}{res && res.failed > 0 ? `　⚠ ${res.failed} 點未能收斂到目標。` : ''}</p>
      <PlotlyChart data={data} layout={layout} filename={`sensitivity-${key}-${o1}`} height={340} title={`${OUTPUT_MAP[o1].label} vs. ${def.label}`} />
    </div>
  );
}
