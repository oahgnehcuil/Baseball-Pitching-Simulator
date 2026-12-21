import { analyze, type PitchMetrics } from './analysis';
import { planeY, simulate } from './engine';
import { FIELD_MAP, setParam } from './params';
import { solveAim } from './solver';
import type { PitchParams, Settings } from './types';
import { FT, IN, MPH } from './units';

export interface OutputDef {
  key: string;
  label: string;
  unit: string;
  get: (m: PitchMetrics) => number;
}

export const OUTPUTS: OutputDef[] = [
  { key: 'ivb', label: '誘導垂直位移 IVB', unit: 'in', get: (m) => m.ivb / IN },
  { key: 'hb', label: '水平位移 HB（+ = 捕手右）', unit: 'in', get: (m) => m.hb / IN },
  { key: 'hbArm', label: '水平位移（臂側為正）', unit: 'in', get: (m) => m.hbArmSide / IN },
  { key: 'move', label: '總位移 √(HB²+IVB²)', unit: 'in', get: (m) => Math.hypot(m.hb, m.ivb) / IN },
  { key: 'drop', label: '總下墜（含重力）', unit: 'in', get: (m) => m.totalDrop / IN },
  { key: 'flight', label: '飛行時間', unit: 's', get: (m) => m.flightTime },
  { key: 'plateSpeed', label: '進壘球速', unit: 'mph', get: (m) => m.plateSpeed / MPH },
  { key: 'loss', label: '球速損失', unit: 'mph', get: (m) => m.velocityLoss / MPH },
  { key: 'effSpeed', label: '有效球速', unit: 'mph', get: (m) => m.effectiveSpeed / MPH },
  { key: 'vaa', label: 'VAA', unit: '°', get: (m) => m.vaa },
  { key: 'haa', label: 'HAA', unit: '°', get: (m) => m.haa },
  { key: 'plateX', label: 'Plate X（捕手視角）', unit: 'ft', get: (m) => m.plateX / FT },
  { key: 'plateZ', label: 'Plate Z', unit: 'ft', get: (m) => m.plateZ / FT },
  { key: 'rotations', label: '飛行中轉數', unit: 'rev', get: (m) => m.rotations },
];

export const OUTPUT_MAP: Record<string, OutputDef> = Object.fromEntries(OUTPUTS.map((o) => [o.key, o]));

export interface SweepSpec {
  key: string; // FIELD_MAP 的 key（UI 單位）
  from: number;
  to: number;
  samples: number; // 取樣點數（≥ 2）
  outputs: string[];
  /** true：每一點都重新求解瞄準角度（需要 target）；false：固定基準球的出手角度，觀察位置如何改變 */
  reaim: boolean;
}

export interface SweepResult {
  x: number[];
  series: Record<string, number[]>;
  xLabel: string;
  xUnit: string;
  failed: number;
}

export function runSweep(base: PitchParams, set: Settings, spec: SweepSpec): SweepResult {
  const def = FIELD_MAP[spec.key];
  if (!def) throw new Error(`未知的自變數 ${spec.key}`);
  const n = Math.max(2, Math.min(2000, Math.round(spec.samples)));
  const yPlane = planeY(set.plateRef);
  const x: number[] = [];
  const series: Record<string, number[]> = Object.fromEntries(spec.outputs.map((o) => [o, [] as number[]]));
  let failed = 0;
  for (let i = 0; i < n; i++) {
    const v = spec.from + ((spec.to - spec.from) * i) / (n - 1);
    let p = setParam(base, spec.key, v);
    if (spec.reaim) {
      const r = solveAim(p, p.target, yPlane, 0.002);
      if (!r.converged) failed++;
      p = { ...p, vAngle: r.vAngle, hAngle: r.hAngle };
    }
    const tr = simulate(p, { dt: 0.002, yPlane });
    const m = analyze(p, tr, set, simulate({ ...p, spinRate: 0, adv: { ...p.adv, sswEnabled: false, knuckleModel: false } }, { dt: 0.002, yPlane }));
    x.push(v);
    for (const o of spec.outputs) series[o].push(OUTPUT_MAP[o].get(m));
  }
  return { x, series, xLabel: def.label, xUnit: def.unit, failed };
}
