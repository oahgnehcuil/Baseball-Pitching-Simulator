/**
 * 空氣動力模型。
 *
 * 阻力：F_D = −½ ρ C_D A |v_rel| v_rel
 * 升力（Magnus）：F_M = ½ ρ C_L A |v_rel|² · unit(ω × v_rel)
 *   C_L 以旋轉參數 S = r·ω_⊥/|v_rel| 表示（ω_⊥ 為垂直於相對氣流的角速度分量）。
 *
 * 係數依據：
 *  - C_D ≈ 0.35：投球速度範圍（Re ≈ 1.5–2.5×10⁵）的實驗值約 0.3–0.4
 *    （Nathan, "The effect of spin on the flight of a baseball", Am. J. Phys. 76, 119 (2008);
 *     Adair, "The Physics of Baseball"; Sawicki, Hubbard & Stronge, Am. J. Phys. 71, 1152 (2003)）。
 *  - C_L(S) = S/(0.4 + 2.32 S)：Nathan (2008) 對風洞與 PITCHf/x 資料的擬合形式。
 *    係數僅為經驗擬合，未宣稱「符合 Statcast」；可用 liftScale 或 constant 模式自行調整。
 */
export function nathanCL(S: number): number {
  return S / (0.4 + 2.32 * S);
}

/** 由 C_L 反求 S（Nathan 形式的反函數），用於由實測加速度推算有效旋轉 */
export function nathanSFromCL(cl: number): number {
  // cl = S/(0.4+2.32 S) → S = 0.4 cl / (1 − 2.32 cl)；cl 必須 < 1/2.32 ≈ 0.431
  const d = 1 - 2.32 * cl;
  return d > 1e-6 ? (0.4 * cl) / d : Infinity;
}
