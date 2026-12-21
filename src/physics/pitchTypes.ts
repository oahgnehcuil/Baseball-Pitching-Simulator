import type { PitchParams } from './types';
import { setParam, syncRelease } from './params';

/**
 * 球種預設值。
 *
 * 重要：以下數值是「模擬預設值」（simulator defaults），取自對 MLB Statcast 近年（約 2023–2025 球季）
 * 各球種聯盟平均「量級」的概略整理，並依本模擬器的物理模型微調以產生合理球路；
 * 並非逐項查證的官方統計，也不代表任何特定球員。
 * 想使用真實資料，請到 Baseball Savant 下載逐球 CSV 後在「Statcast 資料」分頁匯入。
 * 參考頁面：https://baseballsavant.mlb.com/pitch-movement 、/leaderboard/active-spin 、/leaderboard/spin-direction-pitches
 *
 * spinAxis 為右投手的 Statcast spin_axis（左投手載入時自動鏡射）。
 * efficiency 為有效旋轉比例（0–1）。
 */
export interface PitchPreset {
  id: string;
  name: string;
  en: string;
  mph: number;
  rpm: number;
  axis: number;
  efficiency: number;
  armAngle: number;
  note: string;
  knuckle?: boolean;
}

export const PRESET_SOURCE =
  '模擬預設值（參考 2023–2025 年 MLB Statcast 聯盟平均的大致量級，非官方逐項統計；請以 CSV 匯入取得實測資料）';

export const PITCH_PRESETS: PitchPreset[] = [
  { id: 'FF', name: '四縫線速球', en: 'Four-Seam Fastball', mph: 94.5, rpm: 2300, axis: 210, efficiency: 0.92, armAngle: 40, note: '高有效旋轉、強烈後旋，垂直「上浮」最明顯' },
  { id: 'SI', name: '兩縫線速球', en: 'Two-Seam Fastball', mph: 93.5, rpm: 2150, axis: 230, efficiency: 0.88, armAngle: 35, note: '軸向偏側旋，臂側跑位較大' },
  { id: 'SNK', name: '伸卡球', en: 'Sinker', mph: 93.0, rpm: 2100, axis: 240, efficiency: 0.86, armAngle: 28, note: '更低的手臂角度與更大的側旋成分，下沉＋臂側跑位' },
  { id: 'FC', name: '卡特球', en: 'Cutter', mph: 89.0, rpm: 2450, axis: 185, efficiency: 0.3, armAngle: 40, note: '部分陀螺旋轉，小幅度手套側位移' },
  { id: 'SL', name: '滑球', en: 'Slider', mph: 85.5, rpm: 2450, axis: 75, efficiency: 0.36, armAngle: 40, note: '大量陀螺旋轉、手套側橫移並下墜' },
  { id: 'ST', name: '橫掃滑球', en: 'Sweeper', mph: 82.5, rpm: 2500, axis: 85, efficiency: 0.65, armAngle: 38, note: '較高有效旋轉，大幅手套側橫向位移' },
  { id: 'CU', name: '曲球', en: 'Curveball', mph: 79.5, rpm: 2550, axis: 40, efficiency: 0.6, armAngle: 45, note: '前旋為主，明顯下墜' },
  { id: 'KC', name: '彈指曲球', en: 'Knuckle Curve', mph: 81.5, rpm: 2500, axis: 35, efficiency: 0.58, armAngle: 48, note: '握法不同，物理上與曲球同屬前旋＋少量側旋' },
  { id: 'CH', name: '變速球', en: 'Changeup', mph: 85.0, rpm: 1800, axis: 235, efficiency: 0.88, armAngle: 38, note: '球速較低、轉速較低，臂側跑位＋下沉' },
  { id: 'FS', name: '指叉球', en: 'Splitter', mph: 86.0, rpm: 1400, axis: 215, efficiency: 0.7, armAngle: 40, note: '低轉速，Magnus 升力小，下墜明顯' },
  { id: 'FO', name: '叉指球', en: 'Forkball', mph: 82.0, rpm: 1100, axis: 200, efficiency: 0.6, armAngle: 45, note: '比指叉球更低轉速，下墜大' },
  { id: 'SV', name: '滑曲球', en: 'Slurve', mph: 80.5, rpm: 2500, axis: 55, efficiency: 0.62, armAngle: 40, note: '介於滑球與曲球之間，兼具橫移與下墜' },
  { id: 'SC', name: '螺旋球', en: 'Screwball', mph: 81.0, rpm: 2000, axis: 320, efficiency: 0.8, armAngle: 45, note: '右投手的反向（臂側）變化；現代 MLB 幾乎不見，為示範用' },
  { id: 'KN', name: '蝴蝶球', en: 'Knuckleball', mph: 67.0, rpm: 90, axis: 180, efficiency: 0.9, armAngle: 45, knuckle: true, note: '近乎無旋轉，改用獨立的「蝴蝶球近似模型」（非第一原理），結果為示意' },
  { id: 'CUS', name: '自訂球種', en: 'Custom Pitch', mph: 90, rpm: 2200, axis: 200, efficiency: 0.8, armAngle: 40, note: '手動調整所有參數' },
];

/**
 * 載入球種預設：只設定初始球速、轉速、旋轉軸與有效旋轉（及預設手臂角度與蝴蝶球模型開關）。
 * 不決定任何飛行曲線；最終軌跡一律由物理引擎計算。
 * 左投手會自動鏡射旋轉軸（α → 360° − α）。
 */
export function applyPreset(p: PitchParams, presetId: string): PitchParams {
  const pr = PITCH_PRESETS.find((x) => x.id === presetId);
  if (!pr) return p;
  const mirror = p.hand === 'L';
  let q: PitchParams = { ...p, typeId: pr.id, name: `${pr.name} ${Math.round(pr.mph)} mph` };
  q = setParam(q, 'speed', pr.mph);
  q = setParam(q, 'spinRate', pr.rpm);
  q = setParam(q, 'spinAxis', mirror ? 360 - pr.axis : pr.axis);
  q = setParam(q, 'efficiency', pr.efficiency * 100);
  if (mirror) q = { ...q, gyroAngle: -Math.abs(q.gyroAngle) };
  else q = { ...q, gyroAngle: Math.abs(q.gyroAngle) };
  q = { ...q, armMode: 'linked' };
  q = setParam(q, 'armAngle', pr.armAngle);
  q = { ...q, adv: { ...q.adv, knuckleModel: !!pr.knuckle } };
  return syncRelease(q);
}
