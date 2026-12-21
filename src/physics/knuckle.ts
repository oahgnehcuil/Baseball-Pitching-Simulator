/**
 * 蝴蝶球近似模型（明確標示為近似，非第一原理）。
 *
 * 低轉速（約 0–2 圈/飛行）的球，縫線相對氣流的位置會讓尾流不對稱，產生隨球「旋轉相位」變化的側向力
 * （Watts & Sawyer 1975; Mehta 1985; Nathan 的蝴蝶球風洞資料顯示側向力可達重力量級的數分之一）。
 * 這裡以「旋轉相位 θ 的有限項傅立葉級數」近似橫向力係數：
 *     C_i(θ) = A · Σ_{n=1..3} a_n,i · sin(n θ + φ_n,i)
 * 相位與權重由種子決定（可重現），θ = ∫|ω|dt + θ0，再加上極慢的相位漂移模擬握法/氣流擾動。
 * 力的量級 = ½ρA|v|²·C_i / m，作用在垂直於 v 的 e1/e2 方向。
 */
export interface KnuckleModel {
  coeff(theta: number, t: number): [number, number];
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeKnuckleModel(seed: number, amplitude: number): KnuckleModel {
  const rnd = mulberry32(seed || 1);
  const terms: { a: number; phi: number; n: number; axis: 0 | 1 }[] = [];
  for (const axis of [0, 1] as const) {
    for (let n = 1; n <= 3; n++) {
      terms.push({ a: (rnd() * 0.8 + 0.2) / n, phi: rnd() * 2 * Math.PI, n, axis });
    }
  }
  const drift = [(rnd() - 0.5) * 2.0, (rnd() - 0.5) * 2.0]; // rad/s 的緩慢相位漂移
  const theta0 = rnd() * 2 * Math.PI;
  return {
    coeff(theta, t) {
      const c: [number, number] = [0, 0];
      for (const k of terms) {
        c[k.axis] += k.a * Math.sin(k.n * (theta + theta0) + k.phi + drift[k.axis] * t);
      }
      return [amplitude * c[0], amplitude * c[1]];
    },
  };
}
