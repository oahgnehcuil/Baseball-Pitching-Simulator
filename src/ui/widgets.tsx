import { ReactNode, useEffect, useState } from 'react';
import { FIELD_MAP, toUI } from '../physics/params';
import { useStore } from '../state/store';

export function decimals(step: number) {
  const s = String(step);
  return s.includes('.') ? s.split('.')[1].length : 0;
}

export function NumberInput({ value, onCommit, step, min, max, disabled, width = 74, title }: {
  value: number; onCommit: (v: number) => void; step: number; min?: number; max?: number; disabled?: boolean; width?: number; title?: string;
}) {
  const d = decimals(step);
  const fmt = (v: number) => (Number.isFinite(v) ? v.toFixed(d) : '');
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => { setDraft(null); }, [value]);
  const out = (min !== undefined && value < min - 1e-9) || (max !== undefined && value > max + 1e-9);
  return (
    <input
      className={`num${out ? ' out' : ''}`}
      style={{ width }}
      type="text"
      inputMode="decimal"
      disabled={disabled}
      title={out ? '超出建議操作範圍（仍會依物理模型計算）' : title}
      value={draft ?? fmt(value)}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value.trim() !== '' && Number.isFinite(v)) onCommit(v);
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          onCommit(+(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)).toFixed(d + 2));
        }
      }}
    />
  );
}

/** 滑桿 + 數值輸入框（同一個參數，兩者同步） */
export function Field({ k, disabled, note, label }: { k: string; disabled?: boolean; note?: ReactNode; label?: string }) {
  const def = FIELD_MAP[k];
  const entry = useStore((s) => s.pitches.find((p) => p.id === s.activeId) ?? s.pitches[0]);
  const update = useStore((s) => s.updateParam);
  const v = toUI(k, def.get(entry.params));
  const sliderV = Math.min(def.max, Math.max(def.min, v));
  return (
    <div className={`field${disabled ? ' disabled' : ''}`}>
      <div className="field-head">
        <label title={def.hint}>{label ?? def.label}</label>
        <span className="field-input">
          <NumberInput value={v} step={def.step} min={def.min} max={def.max} disabled={disabled} onCommit={(x) => update(k, x)} />
          <span className="unit">{def.unit}</span>
        </span>
      </div>
      <input type="range" min={def.min} max={def.max} step={def.step} value={sliderV} disabled={disabled} onChange={(e) => update(k, Number(e.target.value))} />
      {note && <div className="field-note">{note}</div>}
    </div>
  );
}

export function Section({ title, children, defaultOpen = true, badge }: { title: string; children: ReactNode; defaultOpen?: boolean; badge?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="section">
      <button className="section-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`chev${open ? ' open' : ''}`}>▸</span>
        <span>{title}</span>
        {badge && <span className="badge">{badge}</span>}
      </button>
      {open && <div className="section-body">{children}</div>}
    </section>
  );
}

export function Toggle({ label, checked, onChange, title, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; title?: string; disabled?: boolean }) {
  return (
    <label className="toggle" title={title}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, title }: { value: T; options: { id: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; title?: string }) {
  return (
    <div className="segmented" role="group" title={title}>
      {options.map((o) => (
        <button key={o.id} className={o.id === value ? 'on' : ''} title={o.title} onClick={() => onChange(o.id)} aria-pressed={o.id === value}>{o.label}</button>
      ))}
    </div>
  );
}

export function download(filename: string, content: string | Blob, mime = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDataUrl(filename: string, dataUrl: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export const Note = ({ children }: { children: ReactNode }) => <p className="note">{children}</p>;
