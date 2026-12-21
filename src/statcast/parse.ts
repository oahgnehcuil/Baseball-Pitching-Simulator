import { parseCSV } from './csv';

export const NUMERIC_COLUMNS = [
  'release_speed', 'release_spin_rate', 'spin_axis', 'release_extension',
  'release_pos_x', 'release_pos_y', 'release_pos_z', 'effective_speed', 'arm_angle',
  'pfx_x', 'pfx_z', 'plate_x', 'plate_z', 'vx0', 'vy0', 'vz0', 'ax', 'ay', 'az', 'sz_top', 'sz_bot',
] as const;
export const TEXT_COLUMNS = ['pitch_type', 'pitch_name', 'p_throws'] as const;
export const OPTIONAL_COLUMNS = ['player_name', 'game_date', 'game_year', 'pitcher', 'stand'] as const;

/** Savant 欄位的單位（依官方 csv-docs；匯入時仍會依數值大小再驗證） */
export const COLUMN_UNITS: Record<string, string> = {
  release_speed: 'mph', release_spin_rate: 'rpm', spin_axis: '度', release_extension: 'ft',
  release_pos_x: 'ft', release_pos_y: 'ft', release_pos_z: 'ft', effective_speed: 'mph', arm_angle: '度',
  pfx_x: 'ft', pfx_z: 'ft', plate_x: 'ft', plate_z: 'ft', vx0: 'ft/s', vy0: 'ft/s', vz0: 'ft/s',
  ax: 'ft/s²', ay: 'ft/s²', az: 'ft/s²', sz_top: 'ft', sz_bot: 'ft',
};

const ALIASES: Record<string, string> = { release_spin: 'release_spin_rate', spin_rate: 'release_spin_rate' };

export interface StatcastPitch {
  row: number;
  pitch_type: string;
  pitch_name: string;
  p_throws: 'R' | 'L' | '';
  player_name: string;
  game_date: string;
  year: number | null;
  release_speed: number | null;
  release_spin_rate: number | null;
  spin_axis: number | null;
  release_extension: number | null;
  release_pos_x: number | null;
  release_pos_y: number | null;
  release_pos_z: number | null;
  effective_speed: number | null;
  arm_angle: number | null;
  pfx_x: number | null;
  pfx_z: number | null;
  plate_x: number | null;
  plate_z: number | null;
  vx0: number | null;
  vy0: number | null;
  vz0: number | null;
  ax: number | null;
  ay: number | null;
  az: number | null;
  sz_top: number | null;
  sz_bot: number | null;
}

export interface ImportReport {
  totalRows: number;
  columns: string[];
  found: string[];
  missing: string[];
  extra: string[];
  aliasUsed: string[];
  years: number[];
  missingCounts: Record<string, number>;
  usableReconstruction: number; // 具備 vx0..az 與出手點的列數
  usablePhysics: number; // 具備速度、轉速、軸向、出手點的列數
  unitNotes: string[];
  warnings: string[];
  plateRefNotes: string[];
}

const isNull = (s: string | undefined) => s === undefined || s === '' || /^(null|na|nan|none|\.)$/i.test(s.trim());
const num = (s: string | undefined): number | null => {
  if (isNull(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};

function median(a: number[]): number {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * 解析 Baseball Savant 逐球 CSV。
 * 會：對應欄位別名、處理缺失值（空白/null/NA）、檢查單位（以數值量級判斷 ft vs in、ft/s vs m/s）、
 * 偵測年份差異（2026 年起 plate_x/plate_z 改以本壘板中線為參考面）。不會編造任何缺失資料。
 */
export function parseStatcastCSV(text: string): { pitches: StatcastPitch[]; report: ImportReport } {
  const table = parseCSV(text);
  if (table.length < 2) throw new Error('CSV 沒有資料列');
  const header = table[0].map((h) => h.trim());
  const aliasUsed: string[] = [];
  const canon = header.map((h) => {
    const lower = h.toLowerCase();
    if (ALIASES[lower]) { aliasUsed.push(`${h} → ${ALIASES[lower]}`); return ALIASES[lower]; }
    return lower;
  });
  const idx: Record<string, number> = {};
  canon.forEach((h, i) => { if (!(h in idx)) idx[h] = i; });
  const wanted = [...TEXT_COLUMNS, ...NUMERIC_COLUMNS];
  const found = wanted.filter((c) => c in idx);
  const missing = wanted.filter((c) => !(c in idx));
  const extra = canon.filter((h) => !wanted.includes(h as never) && !(OPTIONAL_COLUMNS as readonly string[]).includes(h));
  const missingCounts: Record<string, number> = {};
  const pitches: StatcastPitch[] = [];
  const get = (r: string[], c: string) => (c in idx ? r[idx[c]] : undefined);

  for (let i = 1; i < table.length; i++) {
    const r = table[i];
    const date = (get(r, 'game_date') ?? '').trim();
    const yr = num(get(r, 'game_year')) ?? (date ? Number(date.slice(0, 4)) || null : null);
    const th = (get(r, 'p_throws') ?? '').trim().toUpperCase();
    const pt: StatcastPitch = {
      row: i,
      pitch_type: (get(r, 'pitch_type') ?? '').trim(),
      pitch_name: (get(r, 'pitch_name') ?? '').trim(),
      p_throws: th === 'R' || th === 'L' ? th : '',
      player_name: (get(r, 'player_name') ?? '').trim(),
      game_date: date,
      year: yr,
    } as StatcastPitch;
    for (const c of NUMERIC_COLUMNS) {
      const v = c in idx ? num(r[idx[c]]) : null;
      (pt as unknown as Record<string, number | null>)[c] = v;
      if (v === null) missingCounts[c] = (missingCounts[c] ?? 0) + 1;
    }
    // release_spin_rate 若缺，嘗試別名欄位已處理；仍缺則為 null
    pitches.push(pt);
  }

  const unitNotes: string[] = [];
  const warnings: string[] = [];
  const med = (k: keyof StatcastPitch) => median(pitches.map((p) => p[k] as number | null).filter((v): v is number => v !== null).map(Math.abs));

  // pfx / plate：Savant CSV 為 ft；若量級顯示為 inch 則換算
  for (const k of ['pfx_x', 'pfx_z', 'plate_x', 'plate_z'] as const) {
    const m = med(k);
    if (Number.isFinite(m) && m > (k.startsWith('pfx') ? 4 : 5)) {
      for (const p of pitches) if (p[k] !== null) (p[k] as number) /= 12;
      unitNotes.push(`${k} 中位數絕對值 ${m.toFixed(1)}，判斷為 inch，已換算為 ft（÷12）`);
    }
  }
  // 速度/加速度：ft/s；若 vy0 量級 < 60 視為 m/s
  const mvy = med('vy0');
  if (Number.isFinite(mvy) && mvy < 60) {
    for (const k of ['vx0', 'vy0', 'vz0', 'ax', 'ay', 'az'] as const)
      for (const p of pitches) if (p[k] !== null) (p[k] as number) *= 3.280839895;
    unitNotes.push(`vy0 中位數絕對值 ${mvy.toFixed(1)}，判斷為 m/s、m/s²，已換算為 ft/s、ft/s²`);
  }
  const mrs = med('release_speed');
  if (Number.isFinite(mrs) && mrs > 130) warnings.push(`release_speed 中位數 ${mrs.toFixed(0)}，可能為 km/h；本程式假設為 mph`);
  const mrp = med('release_pos_y');
  if (Number.isFinite(mrp) && (mrp < 45 || mrp > 60)) warnings.push(`release_pos_y 中位數 ${mrp.toFixed(1)} ft 不在預期範圍 (45–60)，請確認單位與座標`);
  const mext = med('release_extension');
  if (Number.isFinite(mext) && mext > 12) warnings.push(`release_extension 中位數 ${mext.toFixed(1)}，可能為 inch`);
  for (const c of missing) warnings.push(`缺少欄位 ${c}（${COLUMN_UNITS[c] ?? ''}）`);

  const years = [...new Set(pitches.map((p) => p.year).filter((y): y is number => y !== null))].sort();
  const plateRefNotes: string[] = [];
  if (years.length) {
    const legacy = years.filter((y) => y < 2026);
    const modern = years.filter((y) => y >= 2026);
    if (legacy.length) plateRefNotes.push(`${legacy.join('、')} 年：plate_x/plate_z 在本壘板前緣（y = 17 in）`);
    if (modern.length) plateRefNotes.push(`${modern.join('、')} 年：plate_x/plate_z 在本壘板中線（y = 8.5 in，ABS 對應）`);
    if (legacy.length && modern.length) warnings.push('資料同時含 2026 年前後：plate_x/plate_z 參考面不同，跨年比較時請用「重建」模式把位置換算到同一平面');
  } else warnings.push('找不到 game_year / game_date，無法判斷 plate_x/plate_z 的參考面；預設視為舊制（本壘板前緣）');

  const hasAll = (p: StatcastPitch, ks: (keyof StatcastPitch)[]) => ks.every((k) => p[k] !== null && p[k] !== '');
  const recKeys: (keyof StatcastPitch)[] = ['vx0', 'vy0', 'vz0', 'ax', 'ay', 'az', 'release_pos_x', 'release_pos_y', 'release_pos_z'];
  const phyKeys: (keyof StatcastPitch)[] = ['release_speed', 'release_spin_rate', 'spin_axis', 'release_pos_x', 'release_pos_z'];
  const report: ImportReport = {
    totalRows: pitches.length, columns: header, found, missing, extra, aliasUsed, years, missingCounts,
    usableReconstruction: pitches.filter((p) => hasAll(p, recKeys)).length,
    usablePhysics: pitches.filter((p) => hasAll(p, phyKeys) && p.p_throws !== '').length,
    unitNotes, warnings, plateRefNotes,
  };
  return { pitches, report };
}
