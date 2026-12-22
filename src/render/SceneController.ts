import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { sampleAt } from '../physics/analysis';
import { resolveTimes, useCursor } from '../state/cursor';
import { buildLabOverlay, type LabOverlayConfig, type LabOverlayHandle } from './labOverlay';
import { PLATE_HALF_WIDTH } from '../physics/constants';
import type { PitchParams, Trajectory } from '../physics/types';
import { FT } from '../physics/units';
import { usePlayback } from '../state/playback';
import type { Layers, ViewId } from '../state/store';
import { createBall, type BallHandle } from './ball';
import { buildField, FIELD_COLORS, toThree, type FieldHandle } from './field';
import { createPitcher, type PitcherHandle } from './pitcher';

export interface SceneItem {
  id: string;
  color: string;
  visible: boolean;
  active: boolean;
  traj: Trajectory;
  spinless: Trajectory;
  params: PitchParams;
  omega: [number, number, number]; // Statcast 座標下的 ω（rad/s），僅用於顯示旋轉
}

export interface SceneConfig {
  layers: Layers;
  ballScale: number;
  vectorScale: number;
  view: ViewId;
  batterHand: 'R' | 'L';
  szTop: number;
  szBot: number;
  yPlane: number;
  theme: 'dark' | 'light';
}

interface Renderable {
  group: THREE.Group;
  ball: BallHandle;
  traveled: THREE.Line;
  traveledN: number;
  arrows: Record<'spin' | 'gravity' | 'drag' | 'magnus' | 'ssw' | 'total', THREE.ArrowHelper>;
  item: SceneItem;
  dispose: () => void;
  pts: THREE.Vector3[];
  step: number;
}

const ARROW_COLORS = { spin: 0xff4fd8, gravity: 0xb0b0b0, drag: 0xff6b35, magnus: 0x38e07b, ssw: 0xffd23f, total: 0xffffff };

export class SceneController {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(35, 1, 0.05, 400);
  readonly controls: OrbitControls;
  private field: FieldHandle = buildField();
  private pitcher: PitcherHandle = createPitcher();
  private zoneGroup = new THREE.Group();
  private items = new Map<string, Renderable>();
  private cfg!: SceneConfig;
  private raf = 0;
  private last = performance.now();
  private ro: ResizeObserver;
  private camGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private lastView: ViewId | null = null;
  private zoneKey = '';
  private labGroup = new THREE.Group();
  private labHandle: LabOverlayHandle | null = null;
  private lab: LabOverlayConfig | null = null;
  private activeParams: PitchParams | null = null;
  disposed = false;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.scene.add(this.field.group, this.pitcher.group, this.zoneGroup, this.labGroup);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.499;
    this.controls.addEventListener('start', () => { this.camGoal = null; });
    this.camera.position.set(-5.5, 3.4, 8.5);
    this.controls.target.set(0, 1.3, -6.5);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    const loop = () => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    loop();
  }

  private resize() {
    const w = Math.max(10, this.host.clientWidth);
    const h = Math.max(10, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  screenshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  // ---------------- 設定 ----------------
  setConfig(cfg: SceneConfig) {
    const prev = this.cfg;
    this.cfg = cfg;
    if (!prev || prev.theme !== cfg.theme) {
      const c = FIELD_COLORS[cfg.theme];
      this.scene.background = new THREE.Color(c.bg);
      this.scene.fog = new THREE.Fog(c.bg, 80, 200);
      this.field.setTheme(cfg.theme);
    }
    const zk = `${cfg.szTop}|${cfg.szBot}|${cfg.yPlane}|${cfg.theme}`;
    if (zk !== this.zoneKey) { this.zoneKey = zk; this.buildZone(); }
    this.zoneGroup.visible = cfg.layers.zone;
    this.pitcher.group.visible = cfg.layers.pitcher && cfg.view !== 'pitcher';
    if (!prev || prev.view !== cfg.view || prev.batterHand !== cfg.batterHand) this.goView(cfg.view, !!prev);
    for (const r of this.items.values()) this.applyLayers(r);
  }

  private buildZone() {
    const g = this.zoneGroup;
    g.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); });
    g.clear();
    const { szTop, szBot, yPlane, theme } = this.cfg;
    const hw = PLATE_HALF_WIDTH;
    const z = -yPlane;
    const col = theme === 'dark' ? 0xffffff : 0x203040;
    const lm = new THREE.LineBasicMaterial({ color: col });
    const rect = [[-hw, szBot], [hw, szBot], [hw, szTop], [-hw, szTop], [-hw, szBot]].map(([x, y]) => new THREE.Vector3(x, y, z));
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rect), lm));
    const thin = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.35 });
    for (let i = 1; i < 3; i++) {
      const x = -hw + (2 * hw * i) / 3;
      const y = szBot + ((szTop - szBot) * i) / 3;
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, szBot, z), new THREE.Vector3(x, szTop, z)]), thin));
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-hw, y, z), new THREE.Vector3(hw, y, z)]), thin));
    }
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2 * hw, szTop - szBot), new THREE.MeshBasicMaterial({ color: 0x4cc9f0, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    plane.position.set(0, (szTop + szBot) / 2, z);
    g.add(plane);
  }

  // ---------------- Pitch Tunneling 疊加層 ----------------
  setLab(cfg: LabOverlayConfig | null) {
    const prevEye = this.lab?.eye;
    this.lab = cfg;
    if (this.labHandle) { this.labGroup.remove(this.labHandle.group); this.labHandle.dispose(); this.labHandle = null; }
    if (cfg) {
      this.labHandle = buildLabOverlay(cfg);
      this.labGroup.add(this.labHandle.group);
      // 距離基準：播放長度以參考球為準；時間基準：以最慢的球為準
      if (cfg.compareMode === 'distance') {
        const ref = cfg.items.find((i) => i.id === cfg.refId) ?? cfg.items[0];
        if (ref) usePlayback.getState().setDuration(Math.max(0.05, ref.traj.tFlight));
      }
      if (this.cfg && this.cfg.view === 'batter' && prevEye && prevEye.some((v, i) => v !== cfg.eye[i])) this.goView('batter', true);
    }
  }

  // ---------------- 球路 ----------------
  setItems(items: SceneItem[]) {
    const keep = new Set(items.map((i) => i.id));
    for (const [id, r] of this.items) if (!keep.has(id)) { this.removeRenderable(r); this.items.delete(id); }
    for (const it of items) {
      const old = this.items.get(it.id);
      if (old && old.item.traj === it.traj && old.item.color === it.color && old.item.params === it.params) {
        old.item = it;
        this.applyLayers(old);
        continue;
      }
      if (old) this.removeRenderable(old);
      const r = this.buildRenderable(it);
      this.items.set(it.id, r);
      this.scene.add(r.group);
      this.applyLayers(r);
    }
    const act = items.find((i) => i.active);
    this.activeParams = act?.params ?? null;
    if (act) this.pitcher.update(act.params);
    usePlayback.getState().setDuration(Math.max(0.05, ...items.filter((i) => i.visible).map((i) => i.traj.tFlight)));
  }

  private removeRenderable(r: Renderable) {
    this.scene.remove(r.group);
    r.dispose();
  }

  private buildRenderable(it: SceneItem): Renderable {
    const group = new THREE.Group();
    const color = new THREE.Color(it.color);
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    const S = it.traj.samples;
    const step = Math.max(1, Math.round(0.004 / Math.max(1e-4, S.length > 1 ? S[1].t - S[0].t : 0.001)));
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < S.length; i += step) pts.push(toThree(S[i].p));
    pts.push(toThree(S[S.length - 1].p));
    // 完整路徑（半透明管）
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, Math.min(300, pts.length * 2), 0.011, 6, false);
    const tubeMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4 });
    tube.userData.role = 'path';
    group.add(Object.assign(new THREE.Mesh(tube, tubeMat), { name: 'path' }));
    geos.push(tube); mats.push(tubeMat);
    // 已飛行部分（亮線）
    const tg = new THREE.BufferGeometry().setFromPoints(pts);
    const tm = new THREE.LineBasicMaterial({ color });
    const traveled = new THREE.Line(tg, tm);
    traveled.name = 'traveled';
    group.add(traveled);
    geos.push(tg); mats.push(tm);
    // 直線參考（無重力、無阻力、無旋轉）
    const f = S[0];
    const tl = (it.traj.yPlane - f.p[1]) / f.v[1];
    const straight = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([toThree(f.p), toThree([f.p[0] + f.v[0] * tl, it.traj.yPlane, f.p[2] + f.v[2] * tl])]),
      new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.25, gapSize: 0.15, transparent: true, opacity: 0.8 }),
    );
    straight.computeLineDistances();
    straight.name = 'straight';
    group.add(straight);
    geos.push(straight.geometry); mats.push(straight.material as THREE.Material);
    // 無旋轉球路
    const SS = it.spinless.samples;
    const sp: THREE.Vector3[] = [];
    for (let i = 0; i < SS.length; i += step) sp.push(toThree(SS[i].p));
    sp.push(toThree(SS[SS.length - 1].p));
    const slLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(sp), new THREE.LineDashedMaterial({ color: 0xffa94d, dashSize: 0.18, gapSize: 0.1 }));
    slLine.computeLineDistances();
    slLine.name = 'spinless';
    group.add(slLine);
    geos.push(slLine.geometry); mats.push(slLine.material as THREE.Material);
    // 出手點與進壘點標記
    const mk = (pos: THREE.Vector3, r: number, name: string) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshBasicMaterial({ color }));
      m.position.copy(pos); m.name = name; group.add(m); geos.push(m.geometry); mats.push(m.material as THREE.Material);
    };
    mk(toThree(f.p), 0.05, 'release');
    const e = S[S.length - 1];
    const land = new THREE.Mesh(new THREE.RingGeometry(0.045, 0.06, 28), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    land.position.copy(toThree(e.p)); land.name = 'landing'; group.add(land); geos.push(land.geometry); mats.push(land.material as THREE.Material);
    // 時間刻度（每 50 ms）
    const marks = new THREE.Group(); marks.name = 'marks';
    const mg = new THREE.SphereGeometry(0.014, 8, 6);
    const mm = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let t = 0.05; t < it.traj.tFlight; t += 0.05) {
      const m = new THREE.Mesh(mg, mm); m.position.copy(toThree(sampleAt(it.traj, t).p)); marks.add(m);
    }
    group.add(marks); geos.push(mg); mats.push(mm);

    // 球
    const ball = createBall();
    ball.setColor(it.color);
    group.add(ball.group);

    // 向量箭頭
    const arrows = {} as Renderable['arrows'];
    for (const k of Object.keys(ARROW_COLORS) as (keyof typeof ARROW_COLORS)[]) {
      const a = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 0.3, ARROW_COLORS[k], 0.08, 0.05);
      a.name = `arrow-${k}`;
      group.add(a);
      arrows[k] = a;
    }
    return {
      group, ball, traveled, traveledN: pts.length, arrows, item: it, pts, step,
      dispose: () => { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); ball.dispose(); },
    };
  }

  private applyLayers(r: Renderable) {
    const L = this.cfg.layers;
    const vis = r.item.visible;
    r.group.visible = vis;
    const sel = (n: string) => r.group.getObjectByName(n);
    const set = (n: string, v: boolean) => { const o = sel(n); if (o) o.visible = v; };
    set('path', L.path); set('traveled', L.path && L.trail);
    set('straight', L.straight); set('spinless', L.spinless);
    set('release', L.releasePoints); set('marks', L.timeMarks);
  }

  // ---------------- 視角 ----------------
  private goView(v: ViewId, animate: boolean) {
    const p = this.activeParams;
    const y0 = p ? p.extension : 6.5 * FT;
    const rel = p ? new THREE.Vector3(p.releaseSide, p.releaseHeight, -(18.4404 - y0)) : new THREE.Vector3(-0.6, 1.8, -17);
    const bx = this.cfg.batterHand === 'R' ? -0.95 : 0.95;
    const mid = this.cfg.yPlane;
    const presets: Record<ViewId, [THREE.Vector3, THREE.Vector3]> = {
      free: [new THREE.Vector3(-5.5, 3.4, 8.5), new THREE.Vector3(0, 1.3, -6.5)],
      catcher: [new THREE.Vector3(0, 1.15, 2.3), new THREE.Vector3(0, 1.1, -14)],
      pitcher: [new THREE.Vector3(rel.x * 0.6, rel.y - 0.25, rel.z - 0.9), new THREE.Vector3(0, 0.9, -mid)],
      batter: [new THREE.Vector3(bx, 1.55, -0.1), new THREE.Vector3(0, 1.35, -18)],
      side: [new THREE.Vector3(-30, 1.6, -9.2), new THREE.Vector3(0, 1.5, -9.2)],
      top: [new THREE.Vector3(0, 42, -9.0 + 0.6), new THREE.Vector3(0, 0, -9.0)],
    };
    if (this.lab) {
      // Tunneling 模式的打者視角：相機放在打者眼睛，看向共用出手點，視野收窄以便看清球的角度差異
      const eye = toThree(this.lab.eye);
      const look = this.lab.release ? toThree(this.lab.release) : new THREE.Vector3(0, 1.8, -17);
      presets.batter = [eye, look];
    }
    const fov = this.lab && v === 'batter' ? 20 : 35;
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    const [pos, target] = presets[v];
    if (!animate) { this.camera.position.copy(pos); this.controls.target.copy(target); this.controls.update(); return; }
    this.camGoal = { pos, target };
  }

  /** 供介面在使用者要求時重新套用目前視角（例如出手點改變後） */
  recenter() { this.goView(this.cfg.view, true); }

  // ---------------- 每幀 ----------------
  private frame() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.cfg) return;
    const pb = usePlayback.getState();
    pb.advance(dt);
    const t = usePlayback.getState().t;

    if (this.camGoal) {
      const k = 1 - Math.pow(0.001, dt);
      this.camera.position.lerp(this.camGoal.pos, k);
      this.controls.target.lerp(this.camGoal.target, k);
      if (this.camera.position.distanceTo(this.camGoal.pos) < 0.02 && this.controls.target.distanceTo(this.camGoal.target) < 0.02) this.camGoal = null;
    }
    this.controls.update();

    const L = this.cfg.layers;
    const ballR = (this.activeParams?.adv.diameter ?? 0.0737) / 2;
    // 各球的取樣時間：一般 = min(t, 飛行時間)；Tunneling 模式依比較方式（時間／距離）與圖表游標同步
    const vis = [...this.items.values()].filter((r) => r.item.visible);
    const cursor = this.lab ? useCursor.getState().cursor : null;
    const refIdx = Math.max(0, vis.findIndex((r) => r.item.id === this.lab?.refId));
    const times = resolveTimes(vis.map((r) => r.item.traj), refIdx, this.lab?.compareMode ?? 'time', t, cursor);
    const timeOf = new Map(vis.map((r, i) => [r, times[i]]));
    for (const r of this.items.values()) {
      if (!r.item.visible) continue;
      const tr = r.item.traj;
      const tt = timeOf.get(r) ?? Math.min(t, tr.tFlight);
      const s = sampleAt(tr, tt);
      const pos = toThree(s.p);
      r.ball.group.position.copy(pos);
      r.ball.group.scale.setScalar(ballR * this.cfg.ballScale);
      r.ball.group.getObjectByName('ring')!.quaternion.copy(this.camera.quaternion);
      // 旋轉：繞固定的 ω̂ 旋轉累積角度
      const w = r.item.omega;
      const wl = Math.hypot(w[0], w[1], w[2]);
      if (wl > 1e-6) {
        const axis = new THREE.Vector3(w[0], w[2], -w[1]).normalize();
        r.ball.spin.quaternion.setFromAxisAngle(axis, tr.kind === 'physics' ? s.phase : (wl * tt));
      }
      // 已飛行部分
      const n = Math.max(2, Math.min(r.traveledN, Math.ceil((tt / Math.max(1e-6, tr.tFlight)) * r.traveledN) + 1));
      r.traveled.geometry.setDrawRange(0, n);

      // 向量（僅使用中的球）
      const A = r.arrows;
      const hide = () => Object.values(A).forEach((a) => { a.visible = false; });
      hide();
      if (!r.item.active) continue;
      const showVec = (a: THREE.ArrowHelper, v: ArrayLike<number>, on: boolean, mag = this.cfg.vectorScale) => {
        const len = Math.hypot(v[0], v[1], v[2]) * mag;
        if (!on || len < 0.01) return;
        const d = new THREE.Vector3(v[0], v[2], -v[1]).normalize();
        a.position.copy(pos);
        a.setDirection(d);
        a.setLength(len, Math.min(0.12, len * 0.3), Math.min(0.07, len * 0.2));
        a.visible = true;
      };
      const physics = tr.kind === 'physics';
      showVec(A.gravity, s.aG, L.gravity && physics);
      showVec(A.drag, s.aD, L.drag && physics);
      showVec(A.magnus, s.aM, L.magnus && physics);
      showVec(A.ssw, [s.aS[0] + s.aK[0], s.aS[1] + s.aK[1], s.aS[2] + s.aK[2]], L.ssw && physics);
      showVec(A.total, s.a, L.total || (!physics && (L.magnus || L.gravity || L.drag)));
      if (L.spinAxis && wl > 1e-6) {
        const a = A.spin;
        const d = new THREE.Vector3(w[0], w[2], -w[1]).normalize();
        const len = 0.55;
        a.position.copy(pos).addScaledVector(d, -len / 2);
        a.setDirection(d);
        a.setLength(len, 0.1, 0.06);
        a.visible = true;
      }
    }
    this.labHandle?.update(this.camera, this.renderer.domElement.clientHeight);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    for (const r of this.items.values()) r.dispose();
    this.controls.dispose();
    this.labHandle?.dispose();
    this.pitcher.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
