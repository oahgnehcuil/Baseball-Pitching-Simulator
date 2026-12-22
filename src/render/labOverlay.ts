import * as THREE from 'three';
import { positionAtDistance, type CompareMode } from '../physics/tunnelLab';
import type { Trajectory } from '../physics/types';
import { FT, IN } from '../physics/units';
import type { Vec3 } from '../physics/vec3';
import { toThree } from './field';

/** Pitch Tunneling 分析疊加層：共用出手點、共軌分析平面、平面上各球位置與間距、本壘分離 */
export interface LabOverlayItem { id: string; color: string; traj: Trajectory }

export interface LabOverlayConfig {
  items: LabOverlayItem[]; // 僅「顯示中」的球路
  refId: string | null;
  compareMode: CompareMode;
  tunnelDist: number; // m
  showPlane: boolean;
  showPlate: boolean;
  showLabels: boolean;
  release: Vec3 | null;
  eye: Vec3;
  yPlane: number;
  theme: 'dark' | 'light';
}

export interface LabOverlayHandle { group: THREE.Group; dispose: () => void; update: (camera: THREE.PerspectiveCamera, viewHeightPx: number) => void }

/** 文字標籤（Sprite）。寬度依文字量測；螢幕上的大小由 update() 依相機距離維持固定像素高度 */
function labelSprite(text: string, fg: string, bg: string): THREE.Sprite {
  const font = 'bold 30px system-ui, "Noto Sans TC", sans-serif';
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const w = Math.ceil(probe.measureText(text).width) + 36;
  const h = 56;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(1, 1, w - 2, h - 2, 12);
  g.fill();
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.userData.aspect = w / h;
  sp.renderOrder = 10;
  return sp;
}

export function pairsToDraw<T extends { id: string }>(items: T[], refId: string | null): [T, T][] {
  const out: [T, T][] = [];
  if (items.length <= 4) {
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) out.push([items[i], items[j]]);
  } else {
    const ref = items.find((i) => i.id === refId) ?? items[0];
    for (const it of items) if (it !== ref) out.push([ref, it]);
  }
  return out;
}

export function buildLabOverlay(cfg: LabOverlayConfig): LabOverlayHandle {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const sprites: THREE.Sprite[] = [];
  const dark = cfg.theme === 'dark';
  const fg = dark ? '#ffffff' : '#10202e';
  const bg = dark ? 'rgba(10,14,20,0.82)' : 'rgba(255,255,255,0.88)';
  const track = <T extends THREE.BufferGeometry | THREE.Material>(o: T): T => {
    if ((o as THREE.BufferGeometry).isBufferGeometry) geos.push(o as THREE.BufferGeometry); else mats.push(o as THREE.Material);
    return o;
  };
  const label = (text: string, at: THREE.Vector3, color = fg, px = 18) => {
    const s = labelSprite(text, color, bg);
    s.userData.px = px;
    s.position.copy(at);
    sprites.push(s);
    group.add(s);
  };
  const line = (pts: THREE.Vector3[], color: number | string, opacity = 1, dashed = false) => {
    const geo = track(new THREE.BufferGeometry().setFromPoints(pts));
    const mat = track(dashed ? new THREE.LineDashedMaterial({ color, dashSize: 0.06, gapSize: 0.04, transparent: opacity < 1, opacity }) : new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
    const l = new THREE.Line(geo, mat);
    if (dashed) l.computeLineDistances();
    group.add(l);
    return l;
  };

  // 共用出手點
  if (cfg.release) {
    const p = toThree(cfg.release);
    const m = new THREE.Mesh(track(new THREE.SphereGeometry(0.07, 16, 12)), track(new THREE.MeshBasicMaterial({ color: dark ? 0xffffff : 0x10202e })));
    m.position.copy(p);
    const ring = new THREE.Mesh(track(new THREE.RingGeometry(0.12, 0.14, 32)), track(new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide })));
    ring.position.copy(p);
    group.add(m, ring);
    if (cfg.showLabels) label('共用出手點', p.clone().add(new THREE.Vector3(0, 0.32, 0)), '#ffd23f', 18);
  }

  // 打者眼睛
  {
    const p = toThree(cfg.eye);
    const m = new THREE.Mesh(track(new THREE.SphereGeometry(0.05, 12, 8)), track(new THREE.MeshBasicMaterial({ color: 0x4cc9f0 })));
    m.position.copy(p);
    group.add(m);
    if (cfg.showLabels) label('打者眼睛', p.clone().add(new THREE.Vector3(0, 0.22, 0)), '#4cc9f0', 16);
  }

  const drawPlaneSet = (dist: number, title: string, tint: number, planeVisible: boolean) => {
    const items = cfg.items;
    const y = cfg.yPlane + dist;
    const z3 = -y;
    if (planeVisible) {
      const plane = new THREE.Mesh(track(new THREE.PlaneGeometry(2.4, 2.2)), track(new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: dark ? 0.07 : 0.1, side: THREE.DoubleSide, depthWrite: false })));
      plane.position.set(0, 1.2, z3);
      group.add(plane);
      const x0 = -1.2, x1 = 1.2, y0 = 0.1, y1 = 2.3;
      line([new THREE.Vector3(x0, y0, z3), new THREE.Vector3(x1, y0, z3), new THREE.Vector3(x1, y1, z3), new THREE.Vector3(x0, y1, z3), new THREE.Vector3(x0, y0, z3)], tint, 0.9);
      // 每 0.5 m 的格線
      for (let gx = -1; gx <= 1.001; gx += 0.5) line([new THREE.Vector3(gx, y0, z3), new THREE.Vector3(gx, y1, z3)], tint, 0.18);
      for (let gy = 0.5; gy <= 2.2; gy += 0.5) line([new THREE.Vector3(x0, gy, z3), new THREE.Vector3(x1, gy, z3)], tint, 0.18);
      if (cfg.showLabels) label(`${title}（距本壘 ${(dist / FT).toFixed(1)} ft）`, new THREE.Vector3(0, 2.42, z3), '#' + tint.toString(16).padStart(6, '0'), 18);
    }
    const pts = items.map((it) => ({ it, p: toThree(positionAtDistance(it.traj, dist)) }));
    for (const { it, p } of pts) {
      const c = new THREE.Color(it.color);
      const ring = new THREE.Mesh(track(new THREE.RingGeometry(0.045, 0.062, 28)), track(new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })));
      ring.position.copy(p);
      const dot = new THREE.Mesh(track(new THREE.CircleGeometry(0.014, 12)), track(new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })));
      dot.position.copy(p);
      group.add(ring, dot);
    }
    const byId = new Map(pts.map((x) => [x.it.id, x.p]));
    for (const [a, b] of pairsToDraw(items, cfg.refId)) {
      const pa = byId.get(a.id)!;
      const pb = byId.get(b.id)!;
      line([pa, pb], dark ? 0xffffff : 0x10202e, 0.85, true);
      if (cfg.showLabels) {
        const d = Math.hypot(pb.x - pa.x, pb.y - pa.y) / IN;
        label(`${d.toFixed(1)} in`, pa.clone().add(pb).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.07, 0.01)), fg, 15);
      }
    }
  };

  if (cfg.items.length) {
    drawPlaneSet(Math.max(0, cfg.tunnelDist), '共軌分析平面', 0xff4fd8, cfg.showPlane);
    if (cfg.showPlate) drawPlaneSet(0, '本壘參考面', 0x4cc9f0, false);
  }

  return {
    group,
    update: (camera, viewH) => {
      const tan = Math.tan((camera.fov * Math.PI) / 360);
      for (const sp of sprites) {
        const d = sp.getWorldPosition(new THREE.Vector3()).distanceTo(camera.position);
        const hh = (2 * d * tan * (sp.userData.px as number)) / Math.max(100, viewH);
        sp.scale.set(hh * (sp.userData.aspect as number), hh, 1);
      }
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      sprites.forEach((s) => { (s.material.map as THREE.Texture | null)?.dispose(); s.material.dispose(); });
    },
  };
}
