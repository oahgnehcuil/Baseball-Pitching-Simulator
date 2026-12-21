import { toCSV } from '../statcast/csv';
import type { PitchMetrics } from './analysis';
import { FIELDS, toUI } from './params';
import type { PitchParams, Settings, Trajectory } from './types';
import { FT, MPH, IN, RPM } from './units';
import { efficiencyFromGyro } from './spin';

export interface ExportEntry {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  mode: 'physics' | 'statcast';
  params: PitchParams;
  source?: unknown;
}

const r = (v: number, d = 5) => Number(v.toFixed(d));

export function paramsCSV(entries: { entry: ExportEntry; metrics?: PitchMetrics }[]): string {
  const keys = FIELDS.filter((f) => f.key !== 'efficiency').map((f) => f.key);
  const header = ['name', 'mode', 'hand', 'type', ...FIELDS.map((f) => `${f.key} [${f.unit}]`), 'efficiency_calc [%]', 'armMode', 'aimMode', 'target_x [ft]', 'target_z [ft]',
    'release_speed [mph]', 'plate_speed [mph]', 'flight_time [s]', 'HB [in]', 'IVB [in]', 'plate_x [ft]', 'plate_z [ft]'];
  const rows: (string | number)[][] = [header];
  void keys;
  for (const { entry, metrics: m } of entries) {
    const p = entry.params;
    rows.push([
      entry.name, entry.mode, p.hand, p.typeId,
      ...FIELDS.map((f) => r(toUI(f.key, f.get(p)))),
      r(efficiencyFromGyro(p.gyroAngle) * 100), p.armMode, p.aimMode, r(p.target.x / FT), r(p.target.z / FT),
      ...(m ? [r(m.releaseSpeed / MPH, 3), r(m.plateSpeed / MPH, 3), r(m.flightTime, 5), r(m.hb / IN, 3), r(m.ivb / IN, 3), r(m.plateX / FT, 4), r(m.plateZ / FT, 4)] : ['', '', '', '', '', '', '']),
    ]);
  }
  return toCSV(rows);
}

export function trajectoryCSV(tr: Trajectory, units: 'si' | 'imperial'): string {
  const L = units === 'si' ? 1 : 1 / FT;
  const lu = units === 'si' ? 'm' : 'ft';
  const header = ['t [s]', `x [${lu}]`, `y [${lu}]`, `z [${lu}]`, `vx [${lu}/s]`, `vy [${lu}/s]`, `vz [${lu}/s]`, `ax [${lu}/s2]`, `ay [${lu}/s2]`, `az [${lu}/s2]`,
    `a_gravity_z [${lu}/s2]`, `a_drag_x [${lu}/s2]`, `a_drag_y [${lu}/s2]`, `a_drag_z [${lu}/s2]`, `a_magnus_x [${lu}/s2]`, `a_magnus_y [${lu}/s2]`, `a_magnus_z [${lu}/s2]`, 'spin [rpm]', 'rotations'];
  const rows: (string | number)[][] = [header];
  for (const s of tr.samples) {
    rows.push([r(s.t, 6), ...s.p.map((v) => r(v * L, 6)), ...s.v.map((v) => r(v * L, 6)), ...s.a.map((v) => r(v * L, 6)),
      r(s.aG[2] * L, 6), ...s.aD.map((v) => r(v * L, 6)), ...s.aM.map((v) => r(v * L, 6)), r(s.w / RPM, 2), r(s.phase / (2 * Math.PI), 5)]);
  }
  return toCSV(rows);
}

export function comparisonCSV(entries: { entry: ExportEntry; metrics: PitchMetrics }[]): string {
  const header = ['name', 'type', 'hand', 'release_speed [mph]', 'plate_speed [mph]', 'velocity_loss [mph]', 'effective_speed [mph]', 'flight_time [s]', 'reaction_time [s]',
    'HB [in]', 'IVB [in]', 'total_drop [in]', 'VAA [deg]', 'HAA [deg]', 'plate_x [ft]', 'plate_z [ft]', 'zone', 'rotations', 'release_x [ft]', 'release_y [ft]', 'release_z [ft]'];
  const rows: (string | number)[][] = [header];
  for (const { entry, metrics: m } of entries) {
    rows.push([entry.name, entry.params.typeId, entry.params.hand, r(m.releaseSpeed / MPH, 3), r(m.plateSpeed / MPH, 3), r(m.velocityLoss / MPH, 3), r(m.effectiveSpeed / MPH, 3),
      r(m.flightTime, 5), r(m.reactionTime, 5), r(m.hb / IN, 3), r(m.ivb / IN, 3), r(m.totalDrop / IN, 3), r(m.vaa, 3), r(m.haa, 3), r(m.plateX / FT, 4), r(m.plateZ / FT, 4),
      m.zone.zone, r(m.rotations, 3), r(m.releasePos[0] / FT, 4), r(m.releasePos[1] / FT, 4), r(m.releasePos[2] / FT, 4)]);
  }
  return toCSV(rows);
}

export interface ProjectFile {
  app: 'baseball-pitching-simulator';
  version: 1;
  savedAt: string;
  settings: Settings;
  pitches: ExportEntry[];
  activeId: string;
  ui?: Record<string, unknown>;
}

export function parseProject(text: string): ProjectFile {
  const j = JSON.parse(text);
  if (j?.app !== 'baseball-pitching-simulator' || !Array.isArray(j.pitches) || !j.settings) throw new Error('不是有效的投球模擬器專案檔');
  if (j.version !== 1) throw new Error(`不支援的專案檔版本：${j.version}`);
  for (const e of j.pitches) {
    if (!e?.params?.adv || typeof e.params.speed !== 'number') throw new Error('專案檔中的球路資料不完整');
  }
  return j as ProjectFile;
}
