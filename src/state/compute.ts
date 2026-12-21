import { analyze, type PitchMetrics } from '../physics/analysis';
import { planeY, simulate, spinlessParams } from '../physics/engine';
import type { PitchParams, Settings, Trajectory } from '../physics/types';
import { reconstructTrajectory, type Anchor } from '../statcast/reconstruct';
import type { StatcastPitch } from '../statcast/parse';

export interface PitchEntry {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  mode: 'physics' | 'statcast';
  params: PitchParams;
  /** Statcast 重建模式使用的原始資料列 */
  source?: StatcastPitch;
  anchor?: Anchor;
}

export interface Computed {
  traj: Trajectory;
  spinless: Trajectory;
  metrics: PitchMetrics;
  error?: string;
}

const cache = new WeakMap<PitchEntry, { key: string; value: Computed }>();

/** 依參數物件的 identity 快取（參數不可變，變更時會產生新物件） */
export function computeEntry(e: PitchEntry, s: Settings): Computed {
  const key = `${s.plateRef}|${s.dt}|${s.szTop}|${s.szBot}|${s.swingDuration}`;
  const hit = cache.get(e);
  if (hit && hit.key === key) return hit.value;
  const yPlane = planeY(s.plateRef);
  const spinless = simulate(spinlessParams(e.params), { dt: s.dt, yPlane });
  let traj: Trajectory;
  if (e.mode === 'statcast' && e.source) traj = reconstructTrajectory(e.source, yPlane, e.anchor ?? 'release');
  else traj = simulate(e.params, { dt: s.dt, yPlane });
  const value: Computed = { traj, spinless, metrics: analyze(e.params, traj, s, spinless) };
  cache.set(e, { key, value });
  return value;
}
