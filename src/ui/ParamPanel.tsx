import { useMemo } from 'react';
import { PITCH_PRESETS, PRESET_SOURCE } from '../physics/pitchTypes';
import { FIELD_MAP, toUI } from '../physics/params';
import { axisToClock, efficiencyFromGyro } from '../physics/spin';
import { resolveDensity } from '../physics/engine';
import { FT, IN } from '../physics/units';
import { useStore } from '../state/store';
import { useActiveRow } from './hooks';
import { Field, Note, NumberInput, Section, Segmented, Toggle } from './widgets';

export function ParamPanel() {
  const { entry, comp } = useActiveRow();
  const p = entry.params;
  const s = useStore();
  const preset = PITCH_PRESETS.find((x) => x.id === p.typeId);
  const rho = useMemo(() => resolveDensity(p.adv), [p.adv]);
  const aimErr = Math.hypot(comp.metrics.plateX - p.target.x, comp.metrics.plateZ - p.target.z);
  const isStatcast = entry.mode === 'statcast';

  return (
    <div className="panel-scroll">
      <Section title="球路與球種">
        <div className="row">
          <input className="text" value={entry.name} onChange={(e) => s.rename(entry.id, e.target.value)} aria-label="球路名稱" />
        </div>
        <div className="row">
          <label className="inline">球種預設</label>
          <select value={p.typeId} onChange={(e) => s.loadPreset(e.target.value)} aria-label="球種預設">
            {!PITCH_PRESETS.some((x) => x.id === p.typeId) && <option value={p.typeId}>{p.typeId}（Statcast）</option>}
            {PITCH_PRESETS.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.en}</option>)}
          </select>
        </div>
        <div className="row">
          <label className="inline">投手慣用手</label>
          <Segmented value={p.hand} onChange={s.setPitchHand} options={[{ id: 'R', label: '右投 R' }, { id: 'L', label: '左投 L' }]} title="切換時會鏡射出手位置與旋轉軸" />
        </div>
        {isStatcast && <Note>⚠ 這顆球目前為「Statcast 重建」。修改任何參數會轉為物理模擬。</Note>}
        {preset && <Note><b>{preset.name}</b>：{preset.note}。球種只載入初始球速、轉速、旋轉軸與有效旋轉，軌跡由物理引擎計算。<br /><i>{PRESET_SOURCE}</i></Note>}
      </Section>

      <Section title="基本投球參數">
        <Field k="speed" />
        <Field k="spinRate" />
        <Field k="spinAxis" note={<>Statcast 鐘面（tilt）≈ <b>{axisToClock(p.spinAxis)}</b>　· 180° = 純後旋、0°/360° = 純前旋</>} />
        <Field k="efficiency" note={<>有效轉速 {Math.round(toUI('spinRate', p.spinRate) * efficiencyFromGyro(p.gyroAngle))} rpm</>} />
        <Field k="gyroAngle" note={<>與有效旋轉互相連動：有效旋轉 = cos(陀螺角) = {(efficiencyFromGyro(p.gyroAngle) * 100).toFixed(1)}%</>} />
        <Field k="extension" note={<>縱向出手座標 y = 60.5 ft − 延伸 = {((60.5 * FT - p.extension) / FT).toFixed(2)} ft（由延伸推得，不重複計算）</>} />
      </Section>

      <Section title="出手位置與手臂角度">
        <div className="row">
          <Segmented value={p.armMode} onChange={s.setArmMode} options={[
            { id: 'linked', label: '連動（手臂角度→出手點）', title: '依肩膀高度與手臂長度，由 Arm Angle 推算出手高度與側向位置' },
            { id: 'manual', label: '手動（直接設定出手點）', title: '直接輸入出手高度與側向位置；Arm Angle 由幾何反推（僅顯示）' }]} />
        </div>
        <Field k="armAngle" disabled={p.armMode === 'manual'} note={p.armMode === 'manual' ? '手動模式：由出手點與肩膀位置反推' : undefined} />
        <Field k="releaseHeight" disabled={p.armMode === 'linked'} />
        <Field k="releaseSide" disabled={p.armMode === 'linked'} />
        <Section title="出手幾何（肩膀與手臂）" defaultOpen={false}>
          <Field k="shoulderHeight" />
          <Field k="shoulderOffset" />
          <Field k="armReach" />
          <Note>幾何：出手點 = 肩膀 + 手臂長度 × (cosθ 朝投球手側, sinθ 向上)。θ = Arm Angle。</Note>
        </Section>
      </Section>

      <Section title="投球控制">
        <div className="row">
          <Segmented value={p.aimMode} onChange={s.setAimMode} options={[
            { id: 'manual', label: '手動出手角', title: '固定出手角度，觀察進壘位置如何改變' },
            { id: 'target', label: '目標位置', title: '在好球帶圖點選目標，以數值求解反求出手角度' }]} />
        </div>
        <Field k="vAngle" disabled={p.aimMode === 'target'} />
        <Field k="hAngle" disabled={p.aimMode === 'target'} />
        {p.aimMode === 'target' ? (
          <div className="aim-box">
            <div>目標：x = <NumberInput value={p.target.x / FT} step={0.01} width={64} onCommit={(v) => s.setTarget(v * FT, p.target.z)} /> ft，
              z = <NumberInput value={p.target.z / FT} step={0.01} width={64} onCommit={(v) => s.setTarget(p.target.x, v * FT)} /> ft</div>
            <div className={aimErr < 5e-4 ? 'ok' : 'warn'}>求解殘差 {(aimErr / IN * 25.4).toFixed(2)} mm {aimErr < 5e-4 ? '✓ 已命中' : '⚠ 未收斂（目標可能無法抵達）'}</div>
            <Note>點選右側好球帶圖設定目標。程式只調整出手角度（牛頓法數值求解），軌跡仍由 RK4 積分得到。</Note>
            <button onClick={s.aimNow}>重新求解</button>
          </div>
        ) : <Note>手動模式：出手角度固定，改變球速、轉速等參數即可看到進壘位置的變化。</Note>}
      </Section>

      <Section title="進階物理參數" defaultOpen={false}>
        <div className="row">
          <label className="inline">空氣密度來源</label>
          <Segmented value={p.adv.densityMode} onChange={(m) => s.patchAdv({ densityMode: m, ...(m === 'manual' ? { airDensity: rho } : {}) })} options={[{ id: 'auto', label: '由 T/P/RH 計算' }, { id: 'manual', label: '手動' }]} />
        </div>
        <div className="readout">ρ = <b>{rho.toFixed(4)}</b> kg/m³ {p.adv.densityMode === 'auto' && '（濕空氣理想氣體模型）'}</div>
        {p.adv.densityMode === 'manual' ? <Field k="airDensity" /> : <>
          <Field k="temperature" /><Field k="pressure" /><Field k="humidity" /></>}
        <Field k="windSpeed" />
        <Field k="windDirection" />
        <Field k="dragCoeff" />
        <div className="row">
          <label className="inline">升力模型</label>
          <Segmented value={p.adv.liftMode} onChange={(m) => s.patchAdv({ liftMode: m })} options={[{ id: 'nathan', label: 'Nathan C_L(S)', title: 'C_L = S/(0.4+2.32S)，S = rω⊥/v' }, { id: 'constant', label: '固定 C_L' }]} />
        </div>
        {p.adv.liftMode === 'nathan' ? <Field k="liftScale" /> : <Field k="liftConstant" />}
        <Field k="spinDecay" />
        <Field k="mass" />
        <Field k="diameter" />
        <div className="readout">重力加速度 g = {p.adv.gravity} m/s²（固定標準值）</div>
        <Toggle label="啟用接縫位移尾流 SSW（近似）" checked={p.adv.sswEnabled} onChange={(v) => s.patchAdv({ sswEnabled: v })} />
        {p.adv.sswEnabled && <>
          <Field k="sswStrength" />
          <Field k="sswDirection" />
          <Toggle label="依陀螺比例（|ω·v̂|/|ω|）縮放" checked={p.adv.sswGyroScaled} onChange={(v) => s.patchAdv({ sswGyroScaled: v })} title="SSW 主要出現在陀螺成分較大的球" />
        </>}
        <Toggle label="蝴蝶球近似模型（隨旋轉相位的側向力）" checked={p.adv.knuckleModel} onChange={(v) => s.patchAdv({ knuckleModel: v })} />
        {p.adv.knuckleModel && <>
          <Field k="knuckleAmplitude" />
          <div className="row">
            <label className="inline">隨機種子</label>
            <NumberInput value={p.adv.knuckleSeed} step={1} width={80} onCommit={(v) => s.patchAdv({ knuckleSeed: Math.round(v) })} />
            <button onClick={() => s.patchAdv({ knuckleSeed: Math.floor(Math.random() * 1e6) })}>隨機</button>
          </div>
          <Note>蝴蝶球為獨立的經驗近似：以種子決定的傅立葉級數描述側向力隨旋轉相位的變化，並非第一原理；固定種子可重現。</Note>
        </>}
        <button onClick={() => s.patchAdv({ ...resetAdv() })}>重設進階參數為標準值</button>
      </Section>
    </div>
  );
}

import { defaultAdvanced } from '../physics/params';
function resetAdv() {
  const d = defaultAdvanced();
  // 保留蝴蝶球開關，重設其他
  return { ...d, knuckleModel: useStore.getState().active().params.adv.knuckleModel };
}
void FIELD_MAP;
