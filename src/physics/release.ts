import { DEG, FT } from './units';
import { RUBBER_TO_APEX } from './constants';
import type { Hand, PitchParams } from './types';

/** 手臂向外（投球手側）在 x 軸上的方向：右投 = −x（捕手左），左投 = +x */
export const outwardSign = (hand: Hand) => (hand === 'R' ? -1 : 1);

/** 縱向出手座標只由 Extension 決定，避免重複計算：y_release = 60.5 ft − extension */
export const releaseY = (extension: number) => RUBBER_TO_APEX - extension;

/**
 * 連動模式：由 Arm Angle 推算出手高度與側向位置。
 * 幾何：在捕手視角的正面平面內，肩膀 (x_sh, z_sh) 到出手點的連線與水平線夾角為 Arm Angle，長度為 armReach。
 *   x_rel = x_sh + out·L·cosθ,  z_rel = z_sh + L·sinθ
 */
export function releaseFromArm(p: Pick<PitchParams, 'hand' | 'armAngle' | 'shoulderHeight' | 'shoulderOffset' | 'armReach'>) {
  const out = outwardSign(p.hand);
  const th = p.armAngle * DEG;
  return {
    x: out * p.shoulderOffset + out * p.armReach * Math.cos(th),
    z: p.shoulderHeight + p.armReach * Math.sin(th),
  };
}

/** 手動模式：由出手點反推 Arm Angle（度，介於 −90 與 90；出手點在肩膀內側時折返） */
export function armFromRelease(p: Pick<PitchParams, 'hand' | 'releaseHeight' | 'releaseSide' | 'shoulderHeight' | 'shoulderOffset'>): number {
  const out = outwardSign(p.hand);
  const xSh = out * p.shoulderOffset;
  const horizontal = out * (p.releaseSide - xSh);
  const vertical = p.releaseHeight - p.shoulderHeight;
  const ang = Math.atan2(vertical, Math.abs(horizontal)) / DEG;
  return Math.max(-90, Math.min(90, ang));
}

export const DEFAULT_SHOULDER_HEIGHT = 4.4 * FT;
export const DEFAULT_SHOULDER_OFFSET = 0.15 * FT;
export const DEFAULT_ARM_REACH = 2.6 * FT;
