import { describe, expect, it } from 'vitest';
import { parseCSV, toCSV } from '../src/statcast/csv';
import { parseStatcastCSV } from '../src/statcast/parse';
import { makeSyntheticCSV } from '../src/statcast/synthetic';
import { impliedSpin, plateAtPlane, reconstructTrajectory, recordedPlateY } from '../src/statcast/reconstruct';
import { validateAgainstStatcast } from '../src/statcast/validate';
import { PLATE_FRONT_Y, PLATE_MIDDLE_Y } from '../src/physics/constants';
import { FT, IN } from '../src/physics/units';
import { norm } from '../src/physics/vec3';

describe('CSV 解析', () => {
  it('引號、逗號、換行、跳脫引號、BOM', () => {
    const t = '\ufeffa,b,c\r\n1,"x,y",3\n"he said ""hi""",,\n';
    expect(parseCSV(t)).toEqual([['a', 'b', 'c'], ['1', 'x,y', '3'], ['he said "hi"', '', '']]);
    expect(parseCSV(toCSV([['a', 'b,c'], [1, null]]))).toEqual([['a', 'b,c'], ['1', '']]);
  });
});

describe('Statcast 匯入檢查', () => {
  const csv = makeSyntheticCSV(40, 3, 2025);
  const { pitches, report } = parseStatcastCSV(csv);
  it('欄位偵測與可用列數', () => {
    expect(pitches.length).toBe(40);
    expect(report.missingCounts['pfx_x']).toBe(40);
    expect(report.usableReconstruction).toBe(40);
    expect(report.years).toEqual([2025]);
    expect(report.plateRefNotes[0]).toContain('前緣');
  });
  it('缺失值（空白/null/NA）轉為 null，不捏造', () => {
    const c = 'pitch_type,p_throws,release_speed,spin_axis,game_date\nFF,R,NA,,2024-04-01\nSL,L,null,85,2026-04-01\n';
    const r = parseStatcastCSV(c);
    expect(r.pitches[0].release_speed).toBeNull();
    expect(r.pitches[0].spin_axis).toBeNull();
    expect(r.pitches[1].spin_axis).toBe(85);
    expect(r.report.years).toEqual([2024, 2026]);
    expect(r.report.warnings.some((w) => w.includes('2026'))).toBe(true);
  });
  it('單位判斷：pfx 以 inch 提供時換算為 ft；欄位別名 release_spin', () => {
    const c = 'pitch_type,p_throws,release_spin,pfx_x,pfx_z,plate_x,plate_z\nFF,R,2300,-8.4,16.2,0.5,2.5\nFF,R,2310,-9.0,17.0,0.2,3.1\n';
    const r = parseStatcastCSV(c);
    expect(r.pitches[0].release_spin_rate).toBe(2300);
    expect(r.pitches[0].pfx_x).toBeCloseTo(-0.7, 6);
    expect(r.report.unitNotes.some((n) => n.includes('pfx_x'))).toBe(true);
    expect(r.report.aliasUsed.length).toBe(1);
  });
});

describe('2026 plate 參考面', () => {
  it('依年份選擇前緣或中線', () => {
    expect(recordedPlateY(2025)).toBe(PLATE_FRONT_Y);
    expect(recordedPlateY(2026)).toBe(PLATE_MIDDLE_Y);
    expect(recordedPlateY(null)).toBe(PLATE_FRONT_Y);
    expect(recordedPlateY(2026, 'front')).toBe(PLATE_FRONT_Y);
  });
  it('同一顆球在兩個平面的位置不同（中線較前緣更靠捕手，球更晚到）', () => {
    const { pitches } = parseStatcastCSV(makeSyntheticCSV(5, 9, 2025));
    const a = plateAtPlane(pitches[0], PLATE_FRONT_Y)!;
    const b = plateAtPlane(pitches[0], PLATE_MIDDLE_Y)!;
    expect(Math.abs(a.z - b.z)).toBeGreaterThan(1e-4);
    // 在記錄平面上應與 CSV 完全一致
    expect(a.x / FT).toBeCloseTo(pitches[0].plate_x!, 6);
    expect(a.z / FT).toBeCloseTo(pitches[0].plate_z!, 6);
  });
});

describe('Statcast Reconstruction', () => {
  const { pitches } = parseStatcastCSV(makeSyntheticCSV(30, 5, 2025));
  it('重建軌跡只使用量測加速度（無重力/Magnus 分力），且加速度為常數', () => {
    const tr = reconstructTrajectory(pitches[0], PLATE_FRONT_Y);
    expect(tr.kind).toBe('statcast');
    for (const s of tr.samples) {
      expect(norm(s.aG) + norm(s.aM) + norm(s.aD) + norm(s.aS)).toBe(0);
      expect(s.a).toEqual(tr.samples[0].a);
    }
    const end = tr.samples[tr.samples.length - 1];
    expect(end.p[1]).toBeCloseTo(PLATE_FRONT_Y, 9);
    // 自出手點出發
    expect(tr.samples[0].p[0] / FT).toBeCloseTo(pitches[0].release_pos_x!, 3);
    expect(tr.samples[0].p[2] / FT).toBeCloseTo(pitches[0].release_pos_z!, 3);
  });
  it('plate 錨定時軌跡通過記錄的 plate_x/plate_z', () => {
    const tr = reconstructTrajectory(pitches[1], PLATE_FRONT_Y, 'plate');
    const e = tr.samples[tr.samples.length - 1];
    expect(e.p[0] / FT).toBeCloseTo(pitches[1].plate_x!, 6);
    expect(e.p[2] / FT).toBeCloseTo(pitches[1].plate_z!, 6);
  });
  it('隱含有效旋轉：後旋佔優的四縫線速球 > 70%，且軸向與回報軸一致', () => {
    const ff = pitches.find((p) => p.pitch_type === 'FF' && p.p_throws === 'R');
    if (!ff) return;
    const s = impliedSpin(ff)!;
    expect(s.efficiency).toBeGreaterThan(0.7);
    const d = Math.abs(((s.impliedAxisDeg - ff.spin_axis! + 540) % 360) - 180);
    expect(d).toBeLessThan(8);
  });
});

describe('以資料驗證物理模擬（合成資料的流程驗證）', () => {
  it('模擬與「Statcast 式二次擬合」之 plate 位置誤差在公分量級以內', () => {
    const { pitches } = parseStatcastCSV(makeSyntheticCSV(60, 11, 2025));
    const v = validateAgainstStatcast(pitches);
    expect(v.n).toBe(60);
    // 合成資料來自同一引擎，唯一差異是「常數加速度擬合」近似與模型隱含有效旋轉；誤差應小
    expect(v.rms / IN).toBeLessThan(3);
    expect(v.median / IN).toBeLessThan(2);
    expect(v.recRms / IN).toBeLessThan(3);
  });
});
