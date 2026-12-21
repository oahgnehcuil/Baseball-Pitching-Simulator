import * as THREE from 'three';

/**
 * 棒球縫線曲線（標準的棒球/網球縫線參數式）：
 *   θ(t) = π/2 − (π/2 − b)·cos t，   φ(t) = t/2 + a·sin 2t，t ∈ [0, 4π]
 */
export function seamPoints(radius: number, n = 240, a = 0.4, b = 0.4): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 4 * Math.PI;
    const th = Math.PI / 2 - (Math.PI / 2 - b) * Math.cos(t);
    const ph = t / 2 + a * Math.sin(2 * t);
    pts.push(new THREE.Vector3(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)).multiplyScalar(radius * 1.004));
  }
  return pts;
}

export interface BallHandle {
  group: THREE.Group; // 位置
  spin: THREE.Group; // 旋轉
  setColor: (hex: string) => void;
  dispose: () => void;
}

const sharedSphere = new THREE.SphereGeometry(1, 40, 28);
const seamCurve = new THREE.CatmullRomCurve3(seamPoints(1), true);
const seamGeo = new THREE.TubeGeometry(seamCurve, 400, 0.028, 6, true);
const ballMat = new THREE.MeshStandardMaterial({ color: 0xf6f3ea, roughness: 0.7 });
const seamMat = new THREE.MeshStandardMaterial({ color: 0xc1272d, roughness: 0.6 });

/** 單位半徑的棒球（外層以 scale 調整實際大小）；縫線為 3D tube，隨 spin 群組旋轉 */
export function createBall(): BallHandle {
  const group = new THREE.Group();
  const spin = new THREE.Group();
  const ball = new THREE.Mesh(sharedSphere, ballMat);
  const seam = new THREE.Mesh(seamGeo, seamMat);
  spin.add(ball, seam);
  group.add(spin);
  // 彩色外環標示球路顏色
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.35, 1.6, 40), ringMat);
  ring.name = 'ring';
  group.add(ring);
  return {
    group, spin,
    setColor: (hex) => ringMat.color.set(hex),
    dispose: () => ringMat.dispose(),
  };
}
