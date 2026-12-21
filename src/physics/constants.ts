import { FT, IN } from './units';

/** 重力加速度（標準值）m/s² */
export const G = 9.80665;

/** 投手板前緣到本壘板後尖角（Statcast 原點）的標準距離：60 ft 6 in */
export const RUBBER_TO_APEX = 60.5 * FT; // 18.4404 m
/** Statcast 舊制 plate_x/plate_z 的參考面：本壘板前緣（距後尖角 17 in） */
export const PLATE_FRONT_Y = 17 * IN; // 0.4318 m
/** 2026 年起 Statcast plate_x/plate_z 的參考面：本壘板中線（距後尖角 8.5 in，對應 ABS 好球帶） */
export const PLATE_MIDDLE_Y = 8.5 * IN; // 0.2159 m
/** 本壘板半寬 8.5 in */
export const PLATE_HALF_WIDTH = 8.5 * IN;
/** 投手丘高度（投手板處）10 in */
export const MOUND_HEIGHT = 10 * IN;
/** Statcast 速度/加速度擬合的參考位置 y = 50 ft */
export const STATCAST_REF_Y = 50 * FT;

/** 空氣的氣體常數 */
export const R_DRY = 287.058; // J/(kg·K)
export const R_VAPOR = 461.495;

/** 棒球規格（MLB 規則 3.01：重 5–5¼ oz，周長 9–9¼ in） */
export const BALL_MASS = 0.1417; // kg（≈5.0 oz）
export const BALL_DIAMETER = 2.9 * IN; // m（周長 9.1 in）

/** 打者揮棒/反應模型的預設值 */
export const DEFAULT_SWING_DURATION = 0.15; // s
export const REFERENCE_EXTENSION = 6.4 * FT; // Effective Velocity 基準延伸（以 2025-06-14 單日 Savant effective_speed 反推擬合約 6.41 ft）
