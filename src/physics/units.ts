// 單位轉換。引擎內部一律使用 SI（m, s, kg, rad, N）；只在介面層轉成 mph / rpm / ft / in。
export const FT = 0.3048; // m per ft
export const IN = 0.0254; // m per inch
export const MPH = 0.44704; // m/s per mph
export const RPM = (2 * Math.PI) / 60; // rad/s per rpm
export const DEG = Math.PI / 180;
export const LB = 0.45359237;
export const OZ = 0.028349523125;
export const INHG = 3386.389; // Pa per inHg

export const ftToM = (v: number) => v * FT;
export const mToFt = (v: number) => v / FT;
export const inToM = (v: number) => v * IN;
export const mToIn = (v: number) => v / IN;
export const mphToMs = (v: number) => v * MPH;
export const msToMph = (v: number) => v / MPH;
export const rpmToRads = (v: number) => v * RPM;
export const radsToRpm = (v: number) => v / RPM;
export const degToRad = (v: number) => v * DEG;
export const radToDeg = (v: number) => v / DEG;
export const fToC = (f: number) => ((f - 32) * 5) / 9;
export const cToF = (c: number) => (c * 9) / 5 + 32;

export const wrap360 = (a: number) => ((a % 360) + 360) % 360;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
