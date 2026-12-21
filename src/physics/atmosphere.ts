import { R_DRY, R_VAPOR } from './constants';

/** 飽和水汽壓（Pa），Buck (1981) 公式；T 單位 °C */
export function saturationVaporPressure(tC: number): number {
  return 611.21 * Math.exp((18.678 - tC / 234.5) * (tC / (257.14 + tC)));
}

/**
 * 濕空氣密度（kg/m³）。
 * @param tC 氣溫 °C
 * @param pPa 大氣（總）壓力 Pa
 * @param rh 相對濕度 0–1
 */
export function airDensity(tC: number, pPa: number, rh: number): number {
  const T = tC + 273.15;
  const pv = Math.max(0, Math.min(1, rh)) * saturationVaporPressure(tC);
  const pd = Math.max(0, pPa - pv);
  return pd / (R_DRY * T) + pv / (R_VAPOR * T);
}

/** 動力黏滯度 Sutherland（僅供顯示 Reynolds 數） */
export function dynamicViscosity(tC: number): number {
  const T = tC + 273.15;
  return 1.716e-5 * Math.pow(T / 273.15, 1.5) * (273.15 + 110.4) / (T + 110.4);
}
