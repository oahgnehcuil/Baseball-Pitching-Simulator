import * as THREE from 'three';
import { FT, IN } from '../physics/units';
import { MOUND_HEIGHT, RUBBER_TO_APEX } from '../physics/constants';

/** Statcast (x,y,z) → three.js (X=x, Y=z, Z=−y)，為保持右手系的剛體旋轉 */
export const toThree = (p: ArrayLike<number>): THREE.Vector3 => new THREE.Vector3(p[0], p[2], -p[1]);

export interface FieldColors {
  grass: number;
  dirt: number;
  line: number;
  bg: number;
}
export const FIELD_COLORS: Record<'dark' | 'light', FieldColors> = {
  dark: { grass: 0x1c3b2a, dirt: 0x5b4636, line: 0xe8e8e8, bg: 0x0d1117 },
  light: { grass: 0x6fb36f, dirt: 0xc2a07a, line: 0xffffff, bg: 0xdfe8f2 },
};

/** 本壘板五邊形（Statcast 座標：原點在後尖角，單位 m）：前緣在 y = 17 in */
export function plateShape(): THREE.Shape {
  const w = 8.5 * IN;
  const yShoulder = Math.sqrt(12 * 12 - 8.5 * 8.5) * IN;
  const s = new THREE.Shape();
  // shape 的 (x, y) 對應 three 的 (X, −Z) 平面（之後會旋轉到水平）
  s.moveTo(0, 0);
  s.lineTo(w, yShoulder);
  s.lineTo(w, 17 * IN);
  s.lineTo(-w, 17 * IN);
  s.lineTo(-w, yShoulder);
  s.closePath();
  return s;
}

function flat(geo: THREE.BufferGeometry, y: number) {
  // ShapeGeometry 位於 XY 平面；映射 (x, y_stat) → three (X, Y=height, Z=−y_stat)
  geo.rotateX(-Math.PI / 2); // (x, y, 0) → (x, 0, −y)
  geo.translate(0, y, 0);
  return geo;
}

export interface FieldHandle {
  group: THREE.Group;
  setTheme: (t: 'dark' | 'light') => void;
}

export function buildField(): FieldHandle {
  const g = new THREE.Group();
  const mats: Record<string, THREE.MeshStandardMaterial | THREE.LineBasicMaterial> = {};
  const std = (name: string, color: number) => (mats[name] = new THREE.MeshStandardMaterial({ color, roughness: 1 }));

  // 草地
  const grass = new THREE.Mesh(new THREE.CircleGeometry(120, 64).rotateX(-Math.PI / 2), std('grass', 0x1c3b2a));
  grass.position.set(0, -0.002, -40);
  g.add(grass);

  // 內野土地：以投手板中心為圓心的圓形泥地 + 本壘區圓形
  const infield = new THREE.Mesh(new THREE.CircleGeometry(27.4, 64).rotateX(-Math.PI / 2), std('dirt', 0x5b4636));
  infield.position.set(0, 0, -RUBBER_TO_APEX + 0.0);
  g.add(infield);
  const homeCircle = new THREE.Mesh(new THREE.CircleGeometry(4.0, 48).rotateX(-Math.PI / 2), mats.dirt);
  homeCircle.position.set(0, 0.001, -0.2);
  g.add(homeCircle);

  // 投手丘：圓錐台，頂高 10 in、半徑 9 ft 的緩坡
  const moundR = 9 * FT;
  const mound = new THREE.Mesh(new THREE.CylinderGeometry(2.0, moundR, MOUND_HEIGHT, 48), mats.dirt);
  mound.position.set(0, MOUND_HEIGHT / 2, -RUBBER_TO_APEX);
  g.add(mound);

  // 投手板 24 in × 6 in，前緣在 60.5 ft
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.6 });
  const rubber = new THREE.Mesh(new THREE.BoxGeometry(24 * IN, 0.02, 6 * IN), rubberMat);
  rubber.position.set(0, MOUND_HEIGHT + 0.01, -(RUBBER_TO_APEX + 3 * IN));
  g.add(rubber);

  // 本壘板
  const plate = new THREE.Mesh(flat(new THREE.ShapeGeometry(plateShape()), 0.004), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }));
  g.add(plate);

  // 打擊區線框（4 ft × 6 ft，距本壘板 6 in），捕手區
  const lineMat = new THREE.LineBasicMaterial({ color: 0xe8e8e8 });
  mats.line = lineMat;
  const box = (x0: number, x1: number, y0: number, y1: number) => {
    const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => new THREE.Vector3(x, 0.006, -y));
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat);
  };
  const hw = 8.5 * IN;
  const gap = 6 * IN;
  const bw = 4 * FT;
  const yc = 17 * IN / 2 + 0; // 以本壘板中段為基準
  const bl = 6 * FT;
  g.add(box(-(hw + gap + bw), -(hw + gap), yc - bl / 2 + 0.2, yc + bl / 2 + 0.2));
  g.add(box(hw + gap, hw + gap + bw, yc - bl / 2 + 0.2, yc + bl / 2 + 0.2));
  // 邊線（自本壘板向左右外野）
  const foul = (sgn: number) => {
    const L = 30;
    const d = Math.SQRT1_2;
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.006, 0), new THREE.Vector3(sgn * L * d, 0.006, -L * d)]), lineMat);
  };
  g.add(foul(1), foul(-1));
  // 距離標記：每 10 ft 一條淺色刻度線
  for (let d = 10; d <= 60; d += 10) {
    const y = d * FT;
    const m = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.6, 0.008, -y), new THREE.Vector3(0.6, 0.008, -y)]),
      new THREE.LineBasicMaterial({ color: 0x8899aa, transparent: true, opacity: 0.55 }),
    );
    g.add(m);
  }
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
  keyLight.position.set(6, 12, 8);
  g.add(keyLight);
  g.add(new THREE.AmbientLight(0xffffff, 0.9));
  g.add(new THREE.HemisphereLight(0xbfd8ff, 0x203020, 0.5));

  return {
    group: g,
    setTheme: (t) => {
      const c = FIELD_COLORS[t];
      (mats.grass as THREE.MeshStandardMaterial).color.setHex(c.grass);
      (mats.dirt as THREE.MeshStandardMaterial).color.setHex(c.dirt);
      (mats.line as THREE.LineBasicMaterial).color.setHex(c.line);
    },
  };
}
