import { describe, expect, it } from 'vitest';
import { defaultPitch, setHand, setParam } from '../src/physics/params';
import { applyPreset } from '../src/physics/pitchTypes';
import { simulate, planeY } from '../src/physics/engine';
import { solveAim } from '../src/physics/solver';
import { releaseY } from '../src/physics/release';
import {
  analyzePair, applyShared, DEFAULT_THRESHOLDS, DEFAULT_TUNNEL_DIST, eyePosition, pairMatrix, pairSeries, sharedFromParams, syncPoint,
  timeAtDistance, tunnelingRatio, visualAngle, type TunnelConfig,
} from '../src/physics/tunnelLab';
import { defaultOptSettings, evaluateCandidate, optimizeTunnel } from '../src/physics/tunnelOpt';
import { resolveTimes } from '../src/state/cursor';
import { sampleAt } from '../src/physics/analysis';
import { FT, IN, MPH } from '../src/physics/units';
import type { PitchParams } from '../src/physics/types';

const y = planeY('front');
const shared = sharedFromParams(defaultPitch());
const eye = eyePosition('R');
const cfg: TunnelConfig = { tunnelDist: DEFAULT_TUNNEL_DIST, thresholds: DEFAULT_THRESHOLDS, eye };

function mk(id: string, tx: number, tz: number, s = shared): PitchParams {
  let p = applyShared(applyPreset(defaultPitch(), id), s);
  p = { ...p, aimMode: 'target', target: { x: tx * FT, z: tz * FT } };
  const r = solveAim(p, p.target, y);
  return { ...p, vAngle: r.vAngle, hAngle: r.hAngle };
}
const traj = (p: PitchParams) => simulate(p, { yPlane: y });

describe('共用出手點', () => {
  it('不同球種套用同一出手點後，三維出手位置完全相同；出手角度各自不同', () => {
    const ps = [mk('FF', 0, 2.6), mk('CH', 0.3, 1.8), mk('SL', -0.5, 1.5)];
    const t = ps.map(traj);
    for (const tr of t) {
      expect(tr.samples[0].p[0]).toBeCloseTo(shared.side, 12);
      expect(tr.samples[0].p[1]).toBeCloseTo(releaseY(shared.extension), 12);
      expect(tr.samples[0].p[2]).toBeCloseTo(shared.height, 12);
    }
    // 出手角度不同（相同出手點 ≠ 相同投射角）
    expect(new Set(ps.map((p) => p.vAngle.toFixed(3))).size).toBe(3);
    const m = analyzePair(t[0], t[1], cfg).metrics;
    expect(m.releaseSep).toBe(0);
  });
  it('applyShared 只改出手點，不動球速／轉速／旋轉軸／出手角', () => {
    const p = mk('CU', 0, 2);
    const q = applyShared(p, { ...shared, height: 5.5 * FT, side: -1.5 * FT, extension: 7 * FT });
    expect(q.releaseHeight).toBeCloseTo(5.5 * FT, 12);
    expect(q.extension).toBeCloseTo(7 * FT, 12);
    expect(q.armMode).toBe('manual');
    expect(q.speed).toBe(p.speed); expect(q.spinRate).toBe(p.spinRate); expect(q.spinAxis).toBe(p.spinAxis);
    expect(q.vAngle).toBe(p.vAngle); expect(q.hAngle).toBe(p.hAngle);
  });
  it('左投手：鏡射後共用出手點仍一致，軌跡與右投手互為鏡像', () => {
    const R = mk('SL', 0.3, 1.6);
    const L = setHand(R, 'L');
    const tr = traj(R), tl = traj(L);
    expect(tl.samples[0].p[0]).toBeCloseTo(-tr.samples[0].p[0], 10);
    const er = tr.samples[tr.samples.length - 1].p, el = tl.samples[tl.samples.length - 1].p;
    expect(el[0]).toBeCloseTo(-er[0], 6);
    expect(el[2]).toBeCloseTo(er[2], 6);
  });
});

describe('同步方式：時間基準與距離基準分開計算', () => {
  const a = traj(mk('FF', 0, 2.6));
  const b = traj(mk('CH', 0.3, 1.8)); // 慢球
  it('時間基準：兩球取樣時間相同，但縱向位置不同（慢球落後）', () => {
    const s = syncPoint(a, b, 'time', 0.25, eye);
    expect(s.tA).toBeCloseTo(0.25, 12);
    expect(s.tB).toBeCloseTo(0.25, 12);
    expect(s.dy).toBeGreaterThan(0.5); // 變速球還在較後（y 較大）；FF 已前進
    expect(s.sep).toBeGreaterThan(s.lateral);
  });
  it('距離基準：兩球在同一 y 平面（Δy = 0），但時間不同，且慢球較晚到', () => {
    for (const d of [40 * FT, 23.8 * FT, 10 * FT, 0]) {
      const s = syncPoint(a, b, 'distance', d, eye);
      expect(Math.abs(s.dy)).toBeLessThan(1e-7);
      expect(s.pA[1]).toBeCloseTo(a.yPlane + d, 6);
      expect(s.sep).toBeCloseTo(s.lateral, 9);
      if (d < 50 * FT) expect(s.tB).toBeGreaterThan(s.tA);
    }
  });
  it('距離基準的本壘端點 = 各自的飛行時間與 plateX/plateZ', () => {
    const s = syncPoint(a, b, 'distance', 0, eye);
    expect(s.tA).toBeCloseTo(a.tFlight, 9);
    expect(s.tB).toBeCloseTo(b.tFlight, 9);
    const ea = a.samples[a.samples.length - 1].p, eb = b.samples[b.samples.length - 1].p;
    expect(s.dx).toBeCloseTo(eb[0] - ea[0], 9);
    expect(s.dz).toBeCloseTo(eb[2] - ea[2], 9);
  });
  it('兩種方式在共軌平面得到的間距通常不同（確實分開計算）', () => {
    const m = analyzePair(a, b, cfg).metrics;
    expect(Math.abs(m.time.tunnelSep - m.distance.tunnelSep)).toBeGreaterThan(1 * IN);
    expect(m.flightTimeDiff).toBeGreaterThan(0.03);
    expect(m.releaseSpeedDiff / MPH).toBeLessThan(-5);
  });
  it('共軌平面位於距本壘 23.8 ft（可調），並正確夾在合理範圍', () => {
    const m = analyzePair(a, b, cfg).metrics;
    expect(m.tunnelDist / FT).toBeCloseTo(23.8, 9);
    expect(m.distance.tunnel.pA[1]).toBeCloseTo(a.yPlane + 23.8 * FT, 6);
    const m2 = analyzePair(a, b, { ...cfg, tunnelDist: 100 * FT }).metrics;
    expect(m2.tunnelDist).toBeLessThan(60 * FT);
  });
  it('resolveTimes：距離基準以參考球的位置決定各球時間；游標優先', () => {
    const ts = resolveTimes([a, b], 0, 'distance', 0.2, null);
    expect(ts[0]).toBeCloseTo(0.2, 9);
    expect(sampleAt(b, ts[1]).p[1]).toBeCloseTo(sampleAt(a, 0.2).p[1], 6);
    const tc = resolveTimes([a, b], 0, 'distance', 0.2, { mode: 'time', coord: 0.1 });
    expect(tc[0]).toBeCloseTo(0.1, 12); expect(tc[1]).toBeCloseTo(0.1, 12);
    const tt = resolveTimes([a, b], 0, 'time', 9, null);
    expect(tt[0]).toBeCloseTo(a.tFlight, 12); expect(tt[1]).toBeCloseTo(b.tFlight, 12);
  });
});

describe('Tunneling 指標', () => {
  it('完全相同的兩顆球：所有間距、視角差皆為 0；Tunneling Ratio 以 undef 處理', () => {
    const p = mk('FF', 0, 2.6);
    const m = analyzePair(traj(p), traj(p), cfg).metrics;
    for (const k of ['time', 'distance'] as const) {
      expect(m[k].tunnelSep).toBeLessThan(1e-9);
      expect(m[k].plateSep).toBeLessThan(1e-9);
      expect(m[k].angMax).toBeLessThan(1e-9);
      expect(m[k].ratio.status).toBe('undef');
      expect(m[k].crossings.every((c) => !c.found)).toBe(true);
    }
    expect(m.flightTimeDiff).toBe(0);
  });
  it('Tunneling Ratio：分母趨近 0 時不除零', () => {
    expect(tunnelingRatio(6 * IN, 3 * IN)).toEqual({ value: 2, status: 'ok' });
    expect(tunnelingRatio(6 * IN, 0).status).toBe('inf');
    expect(tunnelingRatio(6 * IN, 1e-9).status).toBe('inf');
    expect(tunnelingRatio(0, 0).status).toBe('undef');
    expect(Number.isFinite(tunnelingRatio(1, 0).value ?? 0)).toBe(true);
  });
  it('Post-Tunnel = 本壘間距 − 共軌間距；成長率 = 增量 ÷ 跨度', () => {
    const a = traj(mk('FF', 0, 2.6)), b = traj(mk('SL', -0.6, 1.5));
    const m = analyzePair(a, b, cfg).metrics;
    expect(m.distance.postTunnelSep).toBeCloseTo(m.distance.plateSep - m.distance.tunnelSep, 12);
    expect(m.distance.growthRate).toBeCloseTo(m.distance.postTunnelSep / m.tunnelDist, 12);
    const span = m.time.plate.tA - m.time.tunnel.tA;
    expect(m.time.growthRate).toBeCloseTo(m.time.postTunnelSep / span, 9);
    expect(m.distance.ratio.value!).toBeCloseTo(m.distance.plateSep / m.distance.tunnelSep, 12);
  });
  it('視角差：已知幾何', () => {
    const e: [number, number, number] = [0, 0, 0];
    expect(visualAngle(e, [0, 10, 0], [0, 10, 0])).toBe(0);
    expect(visualAngle(e, [1, 10, 0], [-1, 10, 0])).toBeCloseTo(2 * Math.atan(0.1), 12);
    expect(visualAngle(e, [10, 0, 0], [0, 10, 0])).toBeCloseTo(Math.PI / 2, 12);
    // 距離越遠，相同的橫向間距對應的視角越小
    expect(visualAngle(e, [0.1, 30, 0], [0, 30, 0])).toBeLessThan(visualAngle(e, [0.1, 10, 0], [0, 10, 0]));
  });
  it('首次超過門檻：位置的間距恰等於門檻，且之前都不超過', () => {
    const a = traj(mk('FF', 0, 2.6)), b = traj(mk('CH', 0.3, 1.8));
    const an = analyzePair(a, b, cfg);
    for (const mode of ['distance', 'time'] as const) {
      const ser = an.series[mode];
      an.metrics[mode].crossings.forEach((c, i) => {
        expect(c.found).toBe(true);
        const s = syncPoint(a, b, mode, c.coord!, eye);
        expect(s.sep).toBeCloseTo(cfg.thresholds[i], 6);
        const before = ser.x.map((x, k) => ({ x, d: ser.sep[k] })).filter((q) => (mode === 'distance' ? q.x > c.coord! : q.x < c.coord!));
        expect(before.every((q) => q.d <= cfg.thresholds[i] + 1e-9)).toBe(true);
      });
      // 較大的門檻不可能更早超過（距離基準：距本壘更遠 = 更早）
      const ds = an.metrics[mode].crossings.map((c) => c.distA!);
      for (let i = 1; i < ds.length; i++) expect(ds[i]).toBeLessThanOrEqual(ds[i - 1] + 1e-9);
    }
  });
  it('序列與指標一致：距離序列最後一點 = 本壘間距；時間序列最後一點 = 較快球抵達本壘', () => {
    const a = traj(mk('FF', 0, 2.6)), b = traj(mk('SL', -0.6, 1.5));
    const an = analyzePair(a, b, cfg);
    const sd = an.series.distance, st = an.series.time;
    expect(sd.x[sd.x.length - 1]).toBeCloseTo(0, 12);
    expect(sd.sep[sd.sep.length - 1]).toBeCloseTo(an.metrics.distance.plateSep, 9);
    expect(st.x[st.x.length - 1]).toBeCloseTo(Math.min(a.tFlight, b.tFlight), 12);
    expect(st.sep[st.sep.length - 1]).toBeCloseTo(an.metrics.time.plateSep, 9);
  });
  it('配對矩陣：對稱（i<j 各一格）、與直接計算一致；順序反轉僅改變有號量', () => {
    const t = [mk('FF', 0, 2.6), mk('CH', 0.3, 1.8), mk('SL', -0.6, 1.5), mk('CU', 0, 1.2)].map(traj);
    const cells = pairMatrix(t, cfg);
    expect(cells).toHaveLength(6);
    const direct = analyzePair(t[1], t[2], cfg).metrics;
    const cell = cells.find((c) => c.i === 1 && c.j === 2)!;
    expect(cell.metrics.distance.plateSep).toBeCloseTo(direct.distance.plateSep, 12);
    const rev = analyzePair(t[2], t[1], cfg).metrics;
    expect(rev.distance.plateSep).toBeCloseTo(direct.distance.plateSep, 9);
    expect(rev.distance.tunnelSep).toBeCloseTo(direct.distance.tunnelSep, 9);
    expect(rev.time.tunnelSep).toBeCloseTo(direct.time.tunnelSep, 9);
    expect(rev.distance.angPlate).toBeCloseTo(direct.distance.angPlate, 9);
    expect(rev.flightTimeDiff).toBeCloseTo(-direct.flightTimeDiff, 12);
  });
  it('不共用出手點時，Release Separation 為出手點的實際三維距離', () => {
    const a = traj(mk('FF', 0, 2.6));
    const b = traj(mk('FF', 0, 2.6, { ...shared, height: shared.height + 0.1 }));
    const m = analyzePair(a, b, cfg).metrics;
    expect(m.releaseSep).toBeCloseTo(0.1, 12);
  });
  it('timeAtDistance 與 sampleAt 互逆', () => {
    const a = traj(mk('FF', 0, 2.6));
    for (const d of [50 * FT, 30 * FT, 5 * FT]) {
      const t = timeAtDistance(a, d);
      expect(sampleAt(a, t).p[1] - a.yPlane).toBeCloseTo(d, 8);
    }
    expect(timeAtDistance(a, 0)).toBeCloseTo(a.tFlight, 12);
    expect(pairSeries(a, a, 'time', eye).sep.every((v) => v === 0)).toBe(true);
  });
  it('手動出手角度改變不影響出手點，但改變共軌指標', () => {
    const p = mk('FF', 0, 2.6);
    const q = setParam(p, 'vAngle', p.vAngle + 0.8);
    const m = analyzePair(traj(p), traj({ ...q, aimMode: 'manual' }), cfg).metrics;
    expect(m.releaseSep).toBe(0);
    expect(m.distance.plateSep).toBeGreaterThan(5 * IN);
  });
});

describe('Pitch Tunneling 最佳化', () => {
  const ref = mk('FF', 0, 2.6);
  const start = mk('CH', 0.3, 1.8);
  const region = { x: 0.3 * FT, z: 1.8 * FT, halfW: 0.35 * FT, halfH: 0.25 * FT };
  const base = () => { const s = defaultOptSettings(ref, start, y, region); s.maxEvals = 120; s.starts = 2; return s; };

  it('結果優於（或等於）起始解，目標落在區域內，所有參數在界線內，出手點維持共用', async () => {
    const s = base();
    const r = await optimizeTunnel(s);
    expect(r.best.cost).toBeLessThanOrEqual(r.initial.cost);
    expect(r.best.aimConverged).toBe(true);
    expect(r.best.aimError).toBeLessThan(5e-5);
    const p = r.best.params;
    expect(p.speed).toBeGreaterThanOrEqual(s.bounds.speed.min - 1e-9); expect(p.speed).toBeLessThanOrEqual(s.bounds.speed.max + 1e-9);
    expect(p.spinRate).toBeGreaterThanOrEqual(s.bounds.spinRate.min - 1e-9); expect(p.spinRate).toBeLessThanOrEqual(s.bounds.spinRate.max + 1e-9);
    expect(p.spinAxis).toBeGreaterThanOrEqual(s.bounds.spinAxis.min - 1e-9); expect(p.spinAxis).toBeLessThanOrEqual(s.bounds.spinAxis.max + 1e-9);
    expect(r.best.target.x).toBeGreaterThanOrEqual(region.x - region.halfW - 1e-9); expect(r.best.target.x).toBeLessThanOrEqual(region.x + region.halfW + 1e-9);
    expect(r.best.target.z).toBeGreaterThanOrEqual(region.z - region.halfH - 1e-9); expect(r.best.target.z).toBeLessThanOrEqual(region.z + region.halfH + 1e-9);
    expect([p.releaseSide, p.releaseHeight, p.extension]).toEqual([start.releaseSide, start.releaseHeight, start.extension]);
    // 以引擎獨立重新積分驗證：進壘位置確實命中最佳化回報的目標點，且間距與回報一致
    const tb = simulate(p, { dt: s.dt, yPlane: y });
    const e = tb.samples[tb.samples.length - 1].p;
    expect(Math.hypot(e[0] - r.best.target.x, e[2] - r.best.target.z)).toBeLessThan(1e-4);
    const ta = simulate(ref, { dt: s.dt, yPlane: y });
    expect(syncPoint(ta, tb, 'distance', 0, s.eye).sep).toBeCloseTo(r.best.plateSep, 9);
    expect(syncPoint(ta, tb, 'distance', s.tunnelDist, s.eye).sep).toBeCloseTo(r.best.tunnelSepAtPlane, 9);
  }, 60000);

  it('固定種子可重現；全部變數固定時直接回傳起始解', async () => {
    const s = base(); s.starts = 1; s.maxEvals = 40;
    const r1 = await optimizeTunnel(s);
    const r2 = await optimizeTunnel(s);
    expect(r1.best.cost).toBe(r2.best.cost);
    const fixed = base();
    for (const k of Object.keys(fixed.bounds) as (keyof typeof fixed.bounds)[]) fixed.bounds[k] = { ...fixed.bounds[k], free: false };
    const r3 = await optimizeTunnel(fixed);
    expect(r3.evals).toBe(1);
    expect(r3.best.cost).toBe(r3.initial.cost);
  }, 60000);

  it('權重改變目標：只要求本壘間距最大時，本壘間距不小於只要求共軌最小的解', async () => {
    const a = base(); a.weights = { tunnel: 0, plate: 1 }; a.starts = 1; a.maxEvals = 80;
    const b = base(); b.weights = { tunnel: 1, plate: 0 }; b.starts = 1; b.maxEvals = 80;
    const ra = await optimizeTunnel(a), rb = await optimizeTunnel(b);
    expect(ra.best.plateSep).toBeGreaterThanOrEqual(rb.best.plateSep - 1e-6);
    expect(rb.best.tunnelSep).toBeLessThanOrEqual(ra.best.tunnelSep + 1e-6);
  }, 60000);

  it('evaluateCandidate 只透過物理引擎：改變球速即改變結果；未收斂時有懲罰', () => {
    const s = base();
    const t0 = simulate(ref, { dt: s.dt, yPlane: y });
    const v0 = { speed: start.speed, spinRate: start.spinRate, spinAxis: start.spinAxis, efficiency: 0.88, targetX: region.x, targetZ: region.z };
    const e0 = evaluateCandidate(s, t0, v0);
    const e1 = evaluateCandidate(s, t0, { ...v0, speed: v0.speed + 4 * MPH });
    // 目標點固定時本壘位置由求解器決定（相同）；球速改變的是飛行過程，因此共軌間距改變
    expect(e1.plateSep).toBeCloseTo(e0.plateSep, 6);
    expect(Math.abs(e1.tunnelSepAtPlane - e0.tunnelSepAtPlane)).toBeGreaterThan(1e-3);
    expect(e1.params.vAngle).not.toBeCloseTo(e0.params.vAngle, 3);
    const bad = evaluateCandidate(s, t0, { ...v0, targetZ: 30 * FT });
    expect(bad.penalty).toBeGreaterThan(100);
  });
});
