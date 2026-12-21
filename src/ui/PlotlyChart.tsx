import { useEffect, useRef } from 'react';
import Plotly from 'plotly.js-basic-dist-min';
import { useStore } from '../state/store';

export interface ChartProps {
  data: any[];
  layout?: Record<string, any>;
  filename: string;
  height?: number;
  title?: string;
}

const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

export function themedLayout(extra: Record<string, any> = {}) {
  const text = css('--text') || '#e6edf3';
  const grid = css('--grid') || '#30363d';
  const bg = css('--bg-panel') || '#161b22';
  const axis = { gridcolor: grid, zerolinecolor: grid, linecolor: grid, tickfont: { color: text }, titlefont: { color: text }, automargin: true };
  return {
    paper_bgcolor: bg, plot_bgcolor: bg, font: { color: text, family: 'system-ui, "Noto Sans TC", sans-serif', size: 12 },
    margin: { l: 56, r: 56, t: 34, b: 48 }, legend: { orientation: 'h', y: -0.22, font: { color: text } },
    xaxis: { ...axis, ...(extra.xaxis ?? {}) }, yaxis: { ...axis, ...(extra.yaxis ?? {}) },
    ...(extra.yaxis2 ? { yaxis2: { ...axis, overlaying: 'y', side: 'right', showgrid: false, ...extra.yaxis2 } } : {}),
    ...Object.fromEntries(Object.entries(extra).filter(([k]) => !['xaxis', 'yaxis', 'yaxis2'].includes(k))),
  };
}

/** 薄封裝：Plotly.react + 主題色 + PNG 下載（Plotly.downloadImage） */
export function PlotlyChart({ data, layout, filename, height = 300, title }: ChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const theme = useStore((s) => s.theme);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // 等 CSS 變數更新後再繪圖
    const id = requestAnimationFrame(() => {
      Plotly.react(el, data, themedLayout({ title: title ? { text: title, font: { size: 13 } } : undefined, ...(layout ?? {}) }), { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['sendDataToCloud', 'lasso2d', 'select2d'] });
    });
    return () => cancelAnimationFrame(id);
  }, [data, layout, theme, title]);
  useEffect(() => {
    const el = ref.current;
    return () => { if (el) Plotly.purge(el); };
  }, []);
  return (
    <div className="chart-card">
      <button className="chart-png" onClick={() => ref.current && Plotly.downloadImage(ref.current, { format: 'png', filename, width: 1200, height: Math.round(height * 1.5), scale: 2 })} title="下載圖表 PNG">PNG</button>
      <div ref={ref} style={{ width: '100%', height }} data-chart={filename} />
    </div>
  );
}
