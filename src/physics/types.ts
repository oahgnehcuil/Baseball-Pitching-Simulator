import type { Vec3 } from './vec3';

export type Hand = 'R' | 'L';
export type PlateRef = 'front' | 'middle';

/**
 * 所有物理量以 SI 儲存（m, m/s, rad/s, kg, Pa, °C）。角度以「度」儲存（僅為方便與 Statcast 對照）。
 *
 * 座標系（沿用 Statcast / PITCHf/x）：
 *   原點 = 本壘板後尖角（地面）；x = 捕手右手邊（一壘側）為正；y = 朝投手丘/center field 為正；z = 向上為正。
 *   投手出手時沿 −y 方向飛行。
 */
export interface AdvancedParams {
  densityMode: 'auto' | 'manual';
  airDensity: number; // kg/m³（densityMode = manual 時使用）
  temperature: number; // °C
  pressure: number; // Pa
  humidity: number; // 0–1
  windSpeed: number; // m/s
  windDirection: number; // 度；風「吹向」的方向，自 +y（center field）起算順時針（俯視）
  dragCoeff: number; // C_D
  liftMode: 'nathan' | 'constant';
  liftScale: number; // 乘在 Nathan C_L 上的倍率
  liftConstant: number; // liftMode = constant 時的 C_L
  sswEnabled: boolean;
  sswStrength: number; // 側向力係數 C_SSW（以 ½ρAv² 為單位）
  sswDirection: number; // 度；0=+x（捕手右/一壘側）, 90=上, 180=−x, 270=下
  sswGyroScaled: boolean; // 依陀螺比例（|ω·v̂|/|ω|）縮放
  spinDecay: number; // 1/s（ω(t) = ω0·exp(−k t)）
  mass: number; // kg
  diameter: number; // m
  knuckleModel: boolean;
  knuckleAmplitude: number; // 蝴蝶球側向力係數振幅
  knuckleSeed: number;
  gravity: number; // m/s²
}

export interface PitchParams {
  name: string;
  typeId: string; // 球種預設 id（僅記錄來源，不決定軌跡）
  hand: Hand;
  speed: number; // 出手球速 m/s
  spinRate: number; // 總轉速 rad/s
  spinAxis: number; // Statcast spin_axis 度（180 = 純後旋, 0/360 = 純前旋）
  gyroAngle: number; // 度，−90..90；有效旋轉比例 = cos(gyroAngle)
  extension: number; // m（自投手板前緣量起）
  releaseHeight: number; // m
  releaseSide: number; // m（捕手視角 x）
  armAngle: number; // 度（0 = 側投, 90 = 過頂, 負 = 下手）
  armMode: 'linked' | 'manual';
  shoulderHeight: number; // m（出手瞬間肩高）
  shoulderOffset: number; // m（肩膀距投手板中心線，往投球手側為正）
  armReach: number; // m（正面平面上肩到出手點的距離）
  vAngle: number; // 度，垂直出手角（水平為 0，向上為正）
  hAngle: number; // 度，水平出手角（朝 +x 為正）
  aimMode: 'manual' | 'target';
  target: { x: number; z: number }; // m
  adv: AdvancedParams;
}

export interface Settings {
  szTop: number; // m
  szBot: number; // m
  plateRef: PlateRef;
  batterHand: Hand;
  swingDuration: number; // s
  dt: number; // s 積分步長
}

export interface Sample {
  t: number;
  p: Vec3;
  v: Vec3;
  a: Vec3; // 總加速度
  aG: Vec3;
  aD: Vec3;
  aM: Vec3;
  aS: Vec3;
  aK: Vec3;
  w: number; // |ω| rad/s
  phase: number; // 累積旋轉角 rad
}

export interface Trajectory {
  kind: 'physics' | 'statcast';
  samples: Sample[];
  tFlight: number;
  yPlane: number;
  omega0: Vec3; // 初始角速度向量 rad/s（statcast 模式為由報告的 spin axis 建立的示意向量）
  rho: number;
  note?: string;
}
