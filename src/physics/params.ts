import { BALL_DIAMETER, BALL_MASS, G } from './constants';
import { armFromRelease, releaseFromArm, DEFAULT_ARM_REACH, DEFAULT_SHOULDER_HEIGHT, DEFAULT_SHOULDER_OFFSET } from './release';
import { efficiencyFromGyro, gyroFromEfficiency } from './spin';
import { FT, INHG, MPH, RPM, IN, clamp, wrap360 } from './units';
import type { AdvancedParams, Hand, PitchParams, Settings } from './types';

export const defaultAdvanced = (): AdvancedParams => ({
  densityMode: 'auto',
  airDensity: 1.2,
  temperature: 20,
  pressure: 101325,
  humidity: 0.5,
  windSpeed: 0,
  windDirection: 0,
  dragCoeff: 0.35,
  liftMode: 'nathan',
  liftScale: 1,
  liftConstant: 0.25,
  sswEnabled: false,
  sswStrength: 0.05,
  sswDirection: 0,
  sswGyroScaled: false,
  spinDecay: 0.04,
  mass: BALL_MASS,
  diameter: BALL_DIAMETER,
  knuckleModel: false,
  knuckleAmplitude: 0.25,
  knuckleSeed: 7,
  gravity: G,
});

export const defaultSettings = (): Settings => ({
  szTop: 3.5 * FT,
  szBot: 1.5 * FT,
  plateRef: 'front',
  batterHand: 'R',
  swingDuration: 0.15,
  dt: 0.001,
});

export function defaultPitch(): PitchParams {
  const p: PitchParams = {
    name: '四縫線速球 95 mph',
    typeId: 'FF',
    hand: 'R',
    speed: 95 * MPH,
    spinRate: 2300 * RPM,
    spinAxis: 210,
    gyroAngle: 23,
    extension: 6.5 * FT,
    releaseHeight: 6 * FT,
    releaseSide: -2 * FT,
    armAngle: 40,
    armMode: 'linked',
    shoulderHeight: DEFAULT_SHOULDER_HEIGHT,
    shoulderOffset: DEFAULT_SHOULDER_OFFSET,
    armReach: DEFAULT_ARM_REACH,
    vAngle: -1.5,
    hAngle: 1.2,
    aimMode: 'target',
    target: { x: 0, z: 2.5 * FT },
    adv: defaultAdvanced(),
  };
  return syncRelease(p);
}

/** 連動模式下，依 Arm Angle 重新計算出手點；手動模式下，依出手點重新計算 Arm Angle（僅顯示用） */
export function syncRelease(p: PitchParams): PitchParams {
  if (p.armMode === 'linked') {
    const r = releaseFromArm(p);
    return { ...p, releaseSide: r.x, releaseHeight: r.z };
  }
  return { ...p, armAngle: armFromRelease(p) };
}

/** 鏡射投手慣用手：得到 x → −x 的鏡像球路（軸向量為 pseudo-vector，故 α → 360−α、陀螺角變號） */
export function setHand(p: PitchParams, hand: Hand): PitchParams {
  if (p.hand === hand) return p;
  return {
    ...p,
    hand,
    releaseSide: -p.releaseSide,
    spinAxis: wrap360(360 - p.spinAxis),
    gyroAngle: -p.gyroAngle,
    hAngle: -p.hAngle,
    target: { x: -p.target.x, z: p.target.z },
    adv: { ...p.adv, sswDirection: wrap360(180 - p.adv.sswDirection), windDirection: wrap360(-p.adv.windDirection) },
  };
}

// ---------------------------------------------------------------------------
// 欄位登錄表：UI 單位 ↔ SI 的轉換、範圍、步進，供介面、敏感度分析與匯出共用
// ---------------------------------------------------------------------------

export interface FieldDef {
  key: string;
  label: string;
  unit: string; // UI 單位
  min: number;
  max: number;
  step: number;
  /** UI 值 = SI 值 / scale（角度與無因次量 scale = 1） */
  scale: number;
  group: 'basic' | 'advanced';
  get: (p: PitchParams) => number;
  hint?: string;
}

const f = (d: Omit<FieldDef, 'group'> & { group?: FieldDef['group'] }): FieldDef => ({ group: 'basic', ...d });

export const FIELDS: FieldDef[] = [
  f({ key: 'speed', label: '出手球速', unit: 'mph', min: 50, max: 110, step: 0.1, scale: MPH, get: (p) => p.speed }),
  f({ key: 'spinRate', label: '轉速', unit: 'rpm', min: 0, max: 4000, step: 10, scale: RPM, get: (p) => p.spinRate }),
  f({ key: 'spinAxis', label: '旋轉軸 Spin Axis', unit: '°', min: 0, max: 360, step: 1, scale: 1, get: (p) => p.spinAxis, hint: '180° = 純後旋；0°/360° = 純前旋' }),
  f({ key: 'efficiency', label: '有效旋轉 Active Spin', unit: '%', min: 0, max: 100, step: 0.5, scale: 0.01, get: (p) => efficiencyFromGyro(p.gyroAngle), hint: '= cos(陀螺角)' }),
  f({ key: 'gyroAngle', label: '陀螺角 Gyro Angle', unit: '°', min: -90, max: 90, step: 0.5, scale: 1, get: (p) => p.gyroAngle, hint: '正值 = 旋轉軸朝飛行方向傾斜' }),
  f({ key: 'extension', label: '延伸 Extension', unit: 'ft', min: 3, max: 9, step: 0.05, scale: FT, get: (p) => p.extension }),
  f({ key: 'releaseHeight', label: '出手高度', unit: 'ft', min: 0.5, max: 8, step: 0.05, scale: FT, get: (p) => p.releaseHeight }),
  f({ key: 'releaseSide', label: '出手側向位置', unit: 'ft', min: -5, max: 5, step: 0.05, scale: FT, get: (p) => p.releaseSide, hint: '捕手視角：右側（一壘側）為正' }),
  f({ key: 'armAngle', label: '手臂角度 Arm Angle', unit: '°', min: -90, max: 90, step: 1, scale: 1, get: (p) => p.armAngle, hint: '0° = 側投；90° = 過頂；負值 = 下手' }),
  f({ key: 'vAngle', label: '垂直出手角', unit: '°', min: -15, max: 10, step: 0.05, scale: 1, get: (p) => p.vAngle, hint: '水平為 0，向上為正' }),
  f({ key: 'hAngle', label: '水平出手角', unit: '°', min: -10, max: 10, step: 0.05, scale: 1, get: (p) => p.hAngle, hint: '朝 +x（捕手右/一壘側）為正' }),
  f({ key: 'shoulderHeight', label: '肩膀高度', unit: 'ft', min: 2, max: 6, step: 0.05, scale: FT, get: (p) => p.shoulderHeight, group: 'advanced' }),
  f({ key: 'shoulderOffset', label: '肩膀側偏（投球手側）', unit: 'ft', min: -1, max: 2, step: 0.05, scale: FT, get: (p) => p.shoulderOffset, group: 'advanced' }),
  f({ key: 'armReach', label: '手臂長度（正面投影）', unit: 'ft', min: 1.5, max: 4, step: 0.05, scale: FT, get: (p) => p.armReach, group: 'advanced' }),
  // 進階物理
  f({ key: 'airDensity', label: '空氣密度', unit: 'kg/m³', min: 0.8, max: 1.4, step: 0.005, scale: 1, get: (p) => p.adv.airDensity, group: 'advanced' }),
  f({ key: 'temperature', label: '氣溫', unit: '°C', min: -10, max: 45, step: 0.5, scale: 1, get: (p) => p.adv.temperature, group: 'advanced' }),
  f({ key: 'pressure', label: '大氣壓力', unit: 'inHg', min: 24, max: 31, step: 0.05, scale: INHG, get: (p) => p.adv.pressure, group: 'advanced' }),
  f({ key: 'humidity', label: '相對濕度', unit: '%', min: 0, max: 100, step: 1, scale: 0.01, get: (p) => p.adv.humidity, group: 'advanced' }),
  f({ key: 'windSpeed', label: '風速', unit: 'mph', min: 0, max: 40, step: 0.5, scale: MPH, get: (p) => p.adv.windSpeed, group: 'advanced' }),
  f({ key: 'windDirection', label: '風向（吹向）', unit: '°', min: 0, max: 360, step: 1, scale: 1, get: (p) => p.adv.windDirection, group: 'advanced', hint: '0° = 吹向 center field（對投球為逆風）；180° = 吹向本壘（順風）；90° = 吹向一壘側' }),
  f({ key: 'dragCoeff', label: '阻力係數 C_D', unit: '', min: 0, max: 0.8, step: 0.005, scale: 1, get: (p) => p.adv.dragCoeff, group: 'advanced' }),
  f({ key: 'liftScale', label: 'Magnus 升力倍率', unit: '×', min: 0, max: 2, step: 0.01, scale: 1, get: (p) => p.adv.liftScale, group: 'advanced' }),
  f({ key: 'liftConstant', label: '固定 C_L（常數模式）', unit: '', min: 0, max: 0.43, step: 0.005, scale: 1, get: (p) => p.adv.liftConstant, group: 'advanced' }),
  f({ key: 'sswStrength', label: 'SSW 強度 C_SSW', unit: '', min: 0, max: 0.2, step: 0.005, scale: 1, get: (p) => p.adv.sswStrength, group: 'advanced' }),
  f({ key: 'sswDirection', label: 'SSW 方向', unit: '°', min: 0, max: 360, step: 1, scale: 1, get: (p) => p.adv.sswDirection, group: 'advanced', hint: '0° = +x（一壘側）、90° = 向上、180° = −x、270° = 向下' }),
  f({ key: 'spinDecay', label: '轉速衰減率', unit: '1/s', min: 0, max: 0.3, step: 0.005, scale: 1, get: (p) => p.adv.spinDecay, group: 'advanced' }),
  f({ key: 'mass', label: '棒球質量', unit: 'oz', min: 4.5, max: 5.5, step: 0.01, scale: 0.028349523125, get: (p) => p.adv.mass, group: 'advanced' }),
  f({ key: 'diameter', label: '棒球直徑', unit: 'in', min: 2.7, max: 3.1, step: 0.01, scale: IN, get: (p) => p.adv.diameter, group: 'advanced' }),
  f({ key: 'knuckleAmplitude', label: '蝴蝶球側向力振幅', unit: '', min: 0, max: 0.4, step: 0.005, scale: 1, get: (p) => p.adv.knuckleAmplitude, group: 'advanced' }),
];

export const FIELD_MAP: Record<string, FieldDef> = Object.fromEntries(FIELDS.map((d) => [d.key, d]));

export const toUI = (key: string, si: number) => si / FIELD_MAP[key].scale;
export const fromUI = (key: string, ui: number) => ui * FIELD_MAP[key].scale;

/**
 * Pitch Parameter Manager：以「UI 單位值」設定單一參數，並維持各參數間的一致性：
 *  - 有效旋轉 ↔ 陀螺角：e = cos γ
 *  - 連動模式：Arm Angle 驅動出手高度與側向位置；手動模式：出手點驅動 Arm Angle（僅顯示）
 *  - 延伸只儲存一次；縱向出手座標由 60.5 ft − Extension 推得
 */
export function setParam(p: PitchParams, key: string, uiValue: number, opts: { clamp?: boolean } = {}): PitchParams {
  const def = FIELD_MAP[key];
  let v = uiValue;
  if (def && opts.clamp) v = clamp(v, def.min, def.max);
  const si = def ? v * def.scale : v;
  let q: PitchParams = p;
  switch (key) {
    case 'speed': q = { ...p, speed: si }; break;
    case 'spinRate': q = { ...p, spinRate: si }; break;
    case 'spinAxis': q = { ...p, spinAxis: wrap360(si) }; break;
    case 'efficiency': q = { ...p, gyroAngle: gyroFromEfficiency(clamp(si, 0, 1), p.gyroAngle) }; break;
    case 'gyroAngle': q = { ...p, gyroAngle: clamp(si, -90, 90) }; break;
    case 'extension': q = { ...p, extension: si }; break;
    case 'releaseHeight': q = syncRelease({ ...p, releaseHeight: si, armMode: 'manual' }); break;
    case 'releaseSide': q = syncRelease({ ...p, releaseSide: si, armMode: 'manual' }); break;
    case 'armAngle': q = syncRelease({ ...p, armAngle: clamp(si, -90, 90), armMode: 'linked' }); break;
    case 'shoulderHeight': case 'shoulderOffset': case 'armReach': q = syncRelease({ ...p, [key]: si }); break;
    case 'vAngle': q = { ...p, vAngle: si }; break;
    case 'hAngle': q = { ...p, hAngle: si }; break;
    case 'airDensity': q = { ...p, adv: { ...p.adv, airDensity: si, densityMode: 'manual' } }; break;
    case 'temperature': case 'pressure': case 'humidity':
      q = { ...p, adv: { ...p.adv, [key]: si, densityMode: 'auto' } }; break;
    default:
      if (key in p.adv) q = { ...p, adv: { ...p.adv, [key]: si } };
      else throw new Error(`未知參數：${key}`);
  }
  return q;
}
