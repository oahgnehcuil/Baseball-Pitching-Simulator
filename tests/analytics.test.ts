import { describe, expect, it } from 'vitest';
import { defaultPitch, defaultSettings, setParam } from '../src/physics/params';
import { planeY, simulate } from '../src/physics/engine';
import { analyze } from '../src/physics/analysis';
import { runSweep } from '../src/physics/sensitivity';
import { analyzeTunnel } from '../src/physics/tunneling';
import { applyPreset, PITCH_PRESETS } from '../src/physics/pitchTypes';
import { solveAim } from '../src/physics/solver';
import { comparisonCSV, paramsCSV, parseProject, trajectoryCSV } from '../src/physics/export';
import { parseCSV } from '../src/statcast/csv';
import { FT, IN, MPH } from '../src/physics/units';

const set = defaultSettings();
const y = planeY(set.plateRef);
const aimed = (p = defaultPitch()) => { const r = solveAim(p, p.target, y); return { ...p, vAngle: r.vAngle, hAngle: r.hAngle }; };

describe('球種預設', () => {
  it('每個預設都能載入並產生合理的物理結果（飛行時間 0.3–0.7 s，球速損失 > 0）', () => {
    for (const pr of PITCH_PRESETS) {
      const p = aimed(applyPreset(defaultPitch(), pr.id));
      const m = analyze(p, simulate(p, { yPlane: y }), set);
      expect(m.flightTime, pr.id).toBeGreaterThan(0.3);
      expect(m.flightTime, pr.id).toBeLessThan(0.7);
      expect(m.velocityLoss, pr.id).toBeGreaterThan(0);
      expect(Math.abs(m.plateX - p.target.x), pr.id).toBeLessThan(1e-3);
    }
  });
  it('球種預設不決定曲線：同一球種換球速 → 軌跡由物理改變', () => {
    const a = applyPreset(defaultPitch(), 'CU');
    const b = setParam(a, 'speed', 70);
    const ea = simulate(a).tFlight, eb = simulate(b).tFlight;
    expect(eb).toBeGreaterThan(ea);
  });
  it('各球種的位移方向符合物理：曲球下墜（IVB<0）、四縫上浮（IVB>0）、滑球手套側', () => {
    const m = (id: string) => { const p = aimed(applyPreset(defaultPitch(), id)); return analyze(p, simulate(p, { yPlane: y }), set); };
    expect(m('FF').ivb).toBeGreaterThan(0);
    expect(m('CU').ivb).toBeLessThan(0);
    expect(m('SL').hb).toBeGreaterThan(0); // 右投手套側 = +x
    expect(m('SI').hb).toBeLessThan(0); // 臂側
    expect(m('FF').ivb).toBeGreaterThan(m('SI').ivb);
  });
});

describe('敏感度分析', () => {
  it('轉速 ↑ → IVB 單調上升；樣本數與範圍正確', () => {
    const r = runSweep(aimed(), set, { key: 'spinRate', from: 1000, to: 3000, samples: 9, outputs: ['ivb'], reaim: false });
    expect(r.x.length).toBe(9);
    expect(r.x[0]).toBe(1000);
    expect(r.x[8]).toBe(3000);
    for (let i = 1; i < 9; i++) expect(r.series.ivb[i]).toBeGreaterThan(r.series.ivb[i - 1]);
  });
  it('延伸 ↑ → 飛行時間 ↓；球速 ↑ → 總下墜 ↓', () => {
    const e = runSweep(aimed(), set, { key: 'extension', from: 5, to: 8, samples: 7, outputs: ['flight'], reaim: false });
    for (let i = 1; i < 7; i++) expect(e.series.flight[i]).toBeLessThan(e.series.flight[i - 1]);
    const v = runSweep(aimed(), set, { key: 'speed', from: 70, to: 100, samples: 7, outputs: ['drop'], reaim: false });
    for (let i = 1; i < 7; i++) expect(v.series.drop[i]).toBeLessThan(v.series.drop[i - 1]);
  });
  it('每點重新瞄準時，Plate 位置維持在目標', () => {
    const r = runSweep(aimed(), set, { key: 'spinRate', from: 1200, to: 3000, samples: 5, outputs: ['plateZ', 'plateX'], reaim: true });
    expect(r.failed).toBe(0);
    for (const z of r.series.plateZ) expect(z).toBeCloseTo(2.5, 2);
    for (const x of r.series.plateX) expect(x).toBeCloseTo(0, 2);
  });
  it('Arm Angle 掃描在連動模式下改變出手點，進而改變進壘位置', () => {
    const r = runSweep(aimed(), set, { key: 'armAngle', from: 0, to: 80, samples: 5, outputs: ['plateZ'], reaim: false });
    expect(Math.abs(r.series.plateZ[4] - r.series.plateZ[0])).toBeGreaterThan(0.5);
  });
});

describe('Pitch Tunneling', () => {
  it('相同球路間距為 0；不同球種間距隨接近本壘而增大', () => {
    const ff = aimed(applyPreset(defaultPitch(), 'FF'));
    const cuBase = applyPreset(defaultPitch(), 'CU');
    const cu = aimed({ ...cuBase, target: { x: 0.15, z: 1.5 * FT } });
    const a = simulate(ff, { yPlane: y }), b = simulate(cu, { yPlane: y });
    const same = analyzeTunnel(a, a, 3 * IN, 23.8 * FT);
    expect(Math.max(...same.series.d)).toBeLessThan(1e-9);
    const t = analyzeTunnel(a, b, 3 * IN, 23.8 * FT);
    expect(t.plateSeparation).toBeGreaterThan(0.2);
    // 預設手臂角度不同 → 出手點不同；差異應等於兩出手點的三維距離
    expect(t.releaseSeparation).toBeCloseTo(Math.hypot(...a.samples[0].p.map((v, i) => v - b.samples[0].p[i])), 12);
    expect(t.tunnelDistance).not.toBeNull();
    expect(t.tunnelDistance!).toBeGreaterThan(t.series.dist[t.series.dist.length - 1]);
    // 決策點前的間距小於進壘間距
    expect(t.decisionSeparation!).toBeLessThan(t.plateSeparation);
    // 較大延伸與出手點改變 → 出手點差異被量化
    const far = aimed(setParam(ff, 'extension', 7.5));
    const t2 = analyzeTunnel(a, simulate(far, { yPlane: y }), 3 * IN, 23.8 * FT);
    expect(t2.releaseDy).toBeCloseTo(-1 * FT, 6);
  });
});

describe('參考平面與其他分析', () => {
  it('參考面改為本壘板中線 → 飛行距離與時間增加', () => {
    const p = aimed();
    const f = simulate(p, { yPlane: planeY('front') }).tFlight;
    const m = simulate(p, { yPlane: planeY('middle') }).tFlight;
    expect(m).toBeGreaterThan(f);
  });
  it('有效球速隨延伸增加；打者反應時間 = 飛行時間 − 揮棒時間', () => {
    const lo = analyze(setParam(defaultPitch(), 'extension', 6.4), simulate(setParam(defaultPitch(), 'extension', 6.4)), set);
    const hi = analyze(setParam(defaultPitch(), 'extension', 7), simulate(setParam(defaultPitch(), 'extension', 7)), set);
    expect(hi.effectiveSpeed).toBeGreaterThan(lo.effectiveSpeed);
    expect(hi.reactionTime).toBeCloseTo(hi.flightTime - set.swingDuration, 12);
    // 6.4 ft 延伸（基準）→ 有效球速 = 出手球速（基準）
    expect(lo.effectiveSpeed / MPH).toBeCloseTo(95, 1);
  });
  it('好球帶判定：中心、邊緣（球擦邊）、帶外', () => {
    const p = aimed();
    const mk = (x: number, z: number) => { const q = { ...p, target: { x, z } }; const r = solveAim(q, q.target, y); const qq = { ...q, vAngle: r.vAngle, hAngle: r.hAngle }; return analyze(qq, simulate(qq, { yPlane: y }), set).zone; };
    expect(mk(0, 2.5 * FT).centerInside).toBe(true);
    expect(mk(0, 2.5 * FT).zone).toBe(5);
    const edge = mk(8.5 * IN + 0.02, 2.5 * FT);
    expect(edge.centerInside).toBe(false);
    expect(edge.inZone).toBe(true);
    expect(mk(1.5 * FT, 2.5 * FT).inZone).toBe(false);
  });
});

describe('匯出與專案檔', () => {
  it('軌跡 CSV 的列數 = 取樣數 + 表頭，包含時間、位置、速度、加速度', () => {
    const tr = simulate(defaultPitch());
    const rows = parseCSV(trajectoryCSV(tr, 'si'));
    expect(rows.length).toBe(tr.samples.length + 1);
    expect(rows[0].slice(0, 10).join('|')).toContain('t [s]');
    expect(rows[0].join('|')).toMatch(/ax .*ay .*az/);
    expect(Number(rows[1][0])).toBe(0);
    const imp = parseCSV(trajectoryCSV(tr, 'imperial'));
    expect(Number(imp[1][3])).toBeCloseTo(defaultPitch().releaseHeight / FT, 4);
  });
  it('參數/比較 CSV 與專案 JSON 可往返', () => {
    const p = aimed();
    const entry = { id: 'a', name: 'x', color: '#fff', visible: true, mode: 'physics' as const, params: p };
    const m = analyze(p, simulate(p), set);
    expect(parseCSV(paramsCSV([{ entry, metrics: m }])).length).toBe(2);
    expect(parseCSV(comparisonCSV([{ entry, metrics: m }])).length).toBe(2);
    const json = JSON.stringify({ app: 'baseball-pitching-simulator', version: 1, savedAt: '', settings: set, pitches: [entry], activeId: 'a' });
    const back = parseProject(json);
    expect(back.pitches[0].params).toEqual(p);
    expect(() => parseProject('{"a":1}')).toThrow();
    expect(() => parseProject(json.replace('"version":1', '"version":9'))).toThrow(/版本/);
  });
});
