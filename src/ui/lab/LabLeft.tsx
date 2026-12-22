import { PITCH_PRESETS } from '../../physics/pitchTypes';
import { FIELD_MAP, toUI } from '../../physics/params';
import { efficiencyFromGyro, axisToClock } from '../../physics/spin';
import { releaseY } from '../../physics/release';
import { FT, IN } from '../../physics/units';
import { useLab } from '../../state/lab';
import { useStore } from '../../state/store';
import { NumberInput, Note, Section, Segmented } from '../widgets';
import { useLabRows } from './hooks';

function SharedField({ label, value, unit, min, max, step, onChange, hint }: {
  label: string; value: number; unit: string; min: number; max: number; step: number; onChange: (v: number) => void; hint?: string;
}) {
  return (
    <div className="field">
      <div className="field-head">
        <label title={hint}>{label}</label>
        <span className="field-input"><NumberInput value={value} step={step} min={min} max={max} onCommit={onChange} /><span className="unit">{unit}</span></span>
      </div>
      <input type="range" min={min} max={max} step={step} value={Math.min(max, Math.max(min, value))} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function SharedReleasePanel() {
  const shared = useLab((s) => s.shared);
  const set = useLab((s) => s.setShared);
  const y = releaseY(shared.extension);
  return (
    <Section title="共用出手點 Shared Release Point" badge="全部球路同步">
      <div className="row">
        <label className="inline">投手慣用手</label>
        <Segmented value={shared.hand} onChange={(h) => set({ hand: h })} options={[{ id: 'R', label: '右投 R' }, { id: 'L', label: '左投 L' }]} title="切換時所有球路一併鏡射（旋轉軸、目標、出手側向位置）" />
      </div>
      <SharedField label="出手高度 Release Height" value={shared.height / FT} unit="ft" min={FIELD_MAP.releaseHeight.min} max={FIELD_MAP.releaseHeight.max} step={0.05} onChange={(v) => set({ height: v * FT })} />
      <SharedField label="出手側向位置 Release Side" value={shared.side / FT} unit="ft" min={-5} max={5} step={0.05} onChange={(v) => set({ side: v * FT })} hint="捕手視角：右側（一壘側）為正" />
      <SharedField label="延伸 Release Extension" value={shared.extension / FT} unit="ft" min={3} max={9} step={0.05} onChange={(v) => set({ extension: v * FT })} />
      <div className="readout">出手點 (x, y, z) = <b>({(shared.side / FT).toFixed(2)}, {(y / FT).toFixed(2)}, {(shared.height / FT).toFixed(2)}) ft</b>　y = 60.5 ft − 延伸</div>
      <Note>修改後會同步套用到所有球路並重新求解目標出手角。相同出手點不代表相同初始投射角：每顆球仍有各自的垂直／水平出手角。</Note>
    </Section>
  );
}

export function LabPitchList() {
  const rows = useLabRows();
  const s = useLab();
  return (
    <Section title={`球路（${rows.length}）`} badge="新增 / 刪除 / 複製">
      <div className="pitch-list">
        {rows.map(({ entry }) => (
          <div key={entry.id} className={`pitch-row${entry.id === s.activeId ? ' active' : ''}`} onClick={() => s.setActive(entry.id)}>
            <input type="checkbox" checked={entry.visible} onChange={() => s.toggleVisible(entry.id)} onClick={(e) => e.stopPropagation()} aria-label={`顯示 ${entry.name}`} title="顯示／隱藏球路" />
            <input type="color" value={entry.color} onChange={(e) => s.setColor(entry.id, e.target.value)} onClick={(e) => e.stopPropagation()} aria-label="顏色" />
            <span className="pname" title={entry.name}>{entry.name}</span>
            {entry.id === s.refId && <span className="badge" title="參考球路">參考</span>}
            <button onClick={(e) => { e.stopPropagation(); s.copyPitch(entry.id); }} title="複製球路" aria-label="複製球路">⧉</button>
            <button onClick={(e) => { e.stopPropagation(); s.removePitch(entry.id); }} title="刪除球路" aria-label="刪除球路">✕</button>
          </div>
        ))}
      </div>
      <div className="row">
        <button className="primary" onClick={() => s.addPitch('CH')}>＋ 新增球路</button>
        <label className="inline">參考球路</label>
        <select value={s.refId} onChange={(e) => s.setRef(e.target.value)} aria-label="參考球路">
          {rows.map(({ entry }) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </div>
    </Section>
  );
}

function LField({ id, k, disabled, note }: { id: string; k: string; disabled?: boolean; note?: React.ReactNode }) {
  const def = FIELD_MAP[k];
  const entry = useLab((s) => s.pitches.find((p) => p.id === id));
  const update = useLab((s) => s.updateParam);
  if (!entry) return null;
  const v = toUI(k, def.get(entry.params));
  return (
    <div className={`field${disabled ? ' disabled' : ''}`}>
      <div className="field-head">
        <label title={def.hint}>{def.label}</label>
        <span className="field-input">
          <NumberInput value={v} step={def.step} min={def.min} max={def.max} disabled={disabled} onCommit={(x) => update(id, k, x)} />
          <span className="unit">{def.unit}</span>
        </span>
      </div>
      <input type="range" min={def.min} max={def.max} step={def.step} value={Math.min(def.max, Math.max(def.min, v))} disabled={disabled} onChange={(e) => update(id, k, Number(e.target.value))} />
      {note && <div className="field-note">{note}</div>}
    </div>
  );
}

export function LabPitchEditor() {
  const rows = useLabRows();
  const s = useLab();
  const row = rows.find((r) => r.entry.id === s.activeId) ?? rows[0];
  const { entry, comp } = row;
  const p = entry.params;
  const err = Math.hypot(comp.metrics.plateX - p.target.x, comp.metrics.plateZ - p.target.z);
  const plateRef = useStore((st) => st.settings.plateRef);
  return (
    <Section title={`編輯球路：${entry.name}`}>
      <div className="row"><input className="text" value={entry.name} onChange={(e) => s.rename(entry.id, e.target.value)} aria-label="球路名稱" /></div>
      <div className="row">
        <label className="inline">球種 Pitch Type</label>
        <select value={p.typeId} onChange={(e) => s.loadPreset(entry.id, e.target.value)} aria-label="球種預設">
          {PITCH_PRESETS.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.en}</option>)}
        </select>
      </div>
      <Note>換球種只載入球速、轉速、旋轉軸與有效旋轉的「模擬預設值」；出手點維持共用值，出手角度重新求解。</Note>
      <LField id={entry.id} k="speed" />
      <LField id={entry.id} k="spinRate" />
      <LField id={entry.id} k="spinAxis" note={<>鐘面 ≈ <b>{axisToClock(p.spinAxis)}</b></>} />
      <LField id={entry.id} k="efficiency" note={`= cos(陀螺角) = ${(efficiencyFromGyro(p.gyroAngle) * 100).toFixed(1)}%`} />
      <LField id={entry.id} k="gyroAngle" />
      <div className="row">
        <Segmented value={p.aimMode} onChange={(m) => s.setAimMode(entry.id, m)} options={[
          { id: 'target', label: '目標位置', title: '指定進壘位置，由牛頓法反求出手角' },
          { id: 'manual', label: '手動出手角' }]} />
      </div>
      <LField id={entry.id} k="vAngle" disabled={p.aimMode === 'target'} />
      <LField id={entry.id} k="hAngle" disabled={p.aimMode === 'target'} />
      {p.aimMode === 'target' ? (
        <div className="aim-box">
          <div>目標 Target Location：x = <NumberInput value={p.target.x / FT} step={0.01} width={64} onCommit={(v) => s.setTarget(entry.id, v * FT, p.target.z)} /> ft，
            z = <NumberInput value={p.target.z / FT} step={0.01} width={64} onCommit={(v) => s.setTarget(entry.id, p.target.x, v * FT)} /> ft</div>
          <div className={err < 5e-4 ? 'ok' : 'warn'}>求解殘差 {(err / IN * 25.4).toFixed(2)} mm {err < 5e-4 ? '✓ 已命中' : '⚠ 未收斂'}（參考面：{plateRef === 'front' ? '本壘板前緣' : '板中線'}）</div>
          <Note>也可在「球路面板」的進壘分布圖上點選，直接設定此球的目標。</Note>
        </div>
      ) : <Note>手動模式：固定出手角，改變其他參數觀察進壘位置變化。</Note>}
    </Section>
  );
}
