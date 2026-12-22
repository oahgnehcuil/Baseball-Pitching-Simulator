import { create } from 'zustand';
import { planeY } from '../physics/engine';
import { defaultPitch, setHand, setParam } from '../physics/params';
import { applyPreset } from '../physics/pitchTypes';
import { solveAim } from '../physics/solver';
import {
  applyShared, DEFAULT_EYE, DEFAULT_THRESHOLDS, DEFAULT_TUNNEL_DIST, sharedFromParams, type CompareMode, type EyeSpec, type SharedRelease,
} from '../physics/tunnelLab';
import type { PitchParams } from '../physics/types';
import { FT, IN } from '../physics/units';
import type { PitchEntry } from './compute';
import { COLORS, useStore } from './store';

export type LabView = 'free' | 'pitcher' | 'catcher' | 'batter' | 'side' | 'top';

export interface LabState {
  appMode: 'sim' | 'lab';
  shared: SharedRelease;
  pitches: PitchEntry[];
  activeId: string;
  refId: string;
  compareMode: CompareMode;
  tunnelDistFt: number;
  thresholdsIn: number[];
  eye: EyeSpec;
  view: LabView;
  showPlane: boolean;
  showPlate: boolean;
  showLabels: boolean;
  pairA: string | null;
  pairB: string | null;
  message: string | null;

  setAppMode: (m: 'sim' | 'lab') => void;
  setShared: (patch: Partial<SharedRelease>) => void;
  updateParam: (id: string, key: string, ui: number) => void;
  loadPreset: (id: string, typeId: string) => void;
  setAimMode: (id: string, m: 'manual' | 'target') => void;
  setTarget: (id: string, x: number, z: number) => void;
  aimNow: (id: string) => void;
  rename: (id: string, name: string) => void;
  setColor: (id: string, c: string) => void;
  toggleVisible: (id: string) => void;
  setActive: (id: string) => void;
  setRef: (id: string) => void;
  addPitch: (typeId?: string) => string;
  copyPitch: (id: string) => void;
  removePitch: (id: string) => void;
  replacePitch: (id: string, params: PitchParams) => void;
  setCompareMode: (m: CompareMode) => void;
  setTunnelDistFt: (v: number) => void;
  setThresholdsIn: (v: number[]) => void;
  setEye: (patch: Partial<EyeSpec>) => void;
  setView: (v: LabView) => void;
  setFlag: (k: 'showPlane' | 'showPlate' | 'showLabels', v: boolean) => void;
  setPair: (a: string | null, b: string | null) => void;
  resetLab: () => void;
  notify: (m: string | null) => void;
}

let idc = 1;
const newId = () => `L${Date.now().toString(36)}${idc++}`;

/** 目標模式：以牛頓法求出手角度（只調整角度，軌跡仍由引擎積分） */
function reaim(p: PitchParams): PitchParams {
  if (p.aimMode !== 'target') return p;
  const r = solveAim(p, p.target, planeY(useStore.getState().settings.plateRef), 0.002);
  return { ...p, vAngle: r.vAngle, hAngle: r.hAngle };
}

const finalize = (p: PitchParams, s: SharedRelease): PitchParams => reaim(applyShared(p, s));

function makePitch(typeId: string, shared: SharedRelease, target: { x: number; z: number }, color: string, name?: string): PitchEntry {
  let p = applyPreset({ ...defaultPitch(), hand: shared.hand }, typeId);
  // applyPreset 以右投手為基準載入；左投手時 spinAxis 已鏡射，release 由 applyShared 覆寫
  p = { ...p, aimMode: 'target', target: { x: shared.hand === 'L' ? -target.x : target.x, z: target.z } };
  p = finalize(p, shared);
  return { id: newId(), name: name ?? p.name, color, visible: true, mode: 'physics', params: { ...p, name: name ?? p.name } };
}

function initial() {
  const shared = sharedFromParams(defaultPitch());
  const pitches = [
    makePitch('FF', shared, { x: 0, z: 2.6 * FT }, COLORS[0]),
    makePitch('CH', shared, { x: 0.35 * FT, z: 1.8 * FT }, COLORS[1]),
    makePitch('SL', shared, { x: -0.45 * FT, z: 1.55 * FT }, COLORS[2]),
  ];
  return { shared, pitches, activeId: pitches[0].id, refId: pitches[0].id };
}

const STORAGE_KEY = 'bps-lab-v1';

export const useLab = create<LabState>((set, get) => {
  const base = initial();
  const mapOne = (id: string, fn: (e: PitchEntry) => PitchEntry) =>
    set((st) => ({ pitches: st.pitches.map((e) => (e.id === id ? fn(e) : e)) }));
  return {
    ...base,
    appMode: 'sim',
    compareMode: 'distance',
    tunnelDistFt: DEFAULT_TUNNEL_DIST / FT,
    thresholdsIn: DEFAULT_THRESHOLDS.map((t) => t / IN),
    eye: { ...DEFAULT_EYE },
    view: 'free',
    showPlane: true,
    showPlate: true,
    showLabels: true,
    pairA: null,
    pairB: null,
    message: null,

    setAppMode: (appMode) => set({ appMode }),

    setShared: (patch) => {
      const st = get();
      let shared = st.shared;
      let pitches = st.pitches;
      if (patch.hand && patch.hand !== shared.hand) {
        pitches = pitches.map((e) => ({ ...e, params: setHand(e.params, patch.hand!) }));
        shared = { ...shared, hand: patch.hand, side: -shared.side };
      }
      const { hand: _h, ...rest } = patch;
      void _h;
      shared = { ...shared, ...rest };
      pitches = pitches.map((e) => ({ ...e, params: finalize(e.params, shared) }));
      set({ shared, pitches });
    },

    updateParam: (id, key, ui) => {
      // 出手點由「共用出手點」集中控制，個別球路不可單獨修改
      const RELEASE_KEYS: Record<string, keyof SharedRelease> = { extension: 'extension', releaseHeight: 'height', releaseSide: 'side' };
      if (key in RELEASE_KEYS) { get().setShared({ [RELEASE_KEYS[key]]: ui * FT } as Partial<SharedRelease>); return; }
      if (key === 'armAngle') return;
      mapOne(id, (e) => ({ ...e, params: reaim(applyShared(setParam(e.params, key, ui), get().shared)) }));
    },

    loadPreset: (id, typeId) => mapOne(id, (e) => {
      const p = finalize(applyPreset(e.params, typeId), get().shared);
      return { ...e, name: p.name, params: p };
    }),

    setAimMode: (id, m) => mapOne(id, (e) => ({ ...e, params: reaim({ ...e.params, aimMode: m }) })),
    setTarget: (id, x, z) => mapOne(id, (e) => ({ ...e, params: reaim({ ...e.params, target: { x, z } }) })),
    aimNow: (id) => mapOne(id, (e) => ({ ...e, params: reaim({ ...e.params, aimMode: 'target' }) })),
    rename: (id, name) => mapOne(id, (e) => ({ ...e, name, params: { ...e.params, name } })),
    setColor: (id, color) => mapOne(id, (e) => ({ ...e, color })),
    toggleVisible: (id) => mapOne(id, (e) => ({ ...e, visible: !e.visible })),
    setActive: (activeId) => set({ activeId }),
    setRef: (refId) => set({ refId }),

    addPitch: (typeId = 'CH') => {
      const st = get();
      const used = new Set(st.pitches.map((p) => p.color));
      const color = COLORS.find((c) => !used.has(c)) ?? COLORS[st.pitches.length % COLORS.length];
      const e = makePitch(typeId, st.shared, { x: 0, z: 2.2 * FT }, color);
      set({ pitches: [...st.pitches, e], activeId: e.id });
      return e.id;
    },
    copyPitch: (id) => {
      const st = get();
      const src = st.pitches.find((p) => p.id === id);
      if (!src) return;
      const used = new Set(st.pitches.map((p) => p.color));
      const color = COLORS.find((c) => !used.has(c)) ?? COLORS[st.pitches.length % COLORS.length];
      const name = `${src.name} 副本`;
      const e: PitchEntry = { ...src, id: newId(), name, color, params: { ...src.params, name, adv: { ...src.params.adv }, target: { ...src.params.target } } };
      set({ pitches: [...st.pitches, e], activeId: e.id });
    },
    removePitch: (id) => set((st) => {
      if (st.pitches.length <= 1) return { message: '至少需要保留一顆球路' };
      const left = st.pitches.filter((p) => p.id !== id);
      return {
        pitches: left, activeId: st.activeId === id ? left[0].id : st.activeId, refId: st.refId === id ? left[0].id : st.refId,
        pairA: st.pairA === id ? null : st.pairA, pairB: st.pairB === id ? null : st.pairB,
      };
    }),
    replacePitch: (id, params) => mapOne(id, (e) => ({ ...e, name: params.name || e.name, params: applyShared(params, get().shared) })),

    setCompareMode: (compareMode) => set({ compareMode }),
    setTunnelDistFt: (v) => set({ tunnelDistFt: Math.max(1, Math.min(55, v)) }),
    setThresholdsIn: (v) => set({ thresholdsIn: v }),
    setEye: (patch) => set((st) => ({ eye: { ...st.eye, ...patch } })),
    setView: (view) => set({ view }),
    setFlag: (k, v) => set({ [k]: v } as Partial<LabState>),
    setPair: (pairA, pairB) => set({ pairA, pairB }),
    resetLab: () => set({ ...initial(), pairA: null, pairB: null, message: null }),
    notify: (message) => set({ message }),
  };
});

// ---- 自動儲存 / 還原 ----
interface LabSave {
  v: 1; shared: SharedRelease; pitches: PitchEntry[]; activeId: string; refId: string; compareMode: CompareMode;
  tunnelDistFt: number; thresholdsIn: number[]; eye: EyeSpec;
}
export const labToJSON = (): LabSave => {
  const s = useLab.getState();
  return { v: 1, shared: s.shared, pitches: s.pitches, activeId: s.activeId, refId: s.refId, compareMode: s.compareMode, tunnelDistFt: s.tunnelDistFt, thresholdsIn: s.thresholdsIn, eye: s.eye };
};
export function labFromJSON(text: string) {
  const j = JSON.parse(text) as LabSave;
  if (j?.v !== 1 || !Array.isArray(j.pitches) || !j.pitches.length || !j.shared) throw new Error('不是有效的共軌分析檔');
  for (const e of j.pitches) if (!e?.params?.adv || typeof e.params.speed !== 'number') throw new Error('共軌分析檔中的球路資料不完整');
  useLab.setState({
    shared: j.shared, pitches: j.pitches.map((e) => ({ ...e, mode: 'physics' as const })), activeId: j.pitches.some((p) => p.id === j.activeId) ? j.activeId : j.pitches[0].id,
    refId: j.pitches.some((p) => p.id === j.refId) ? j.refId : j.pitches[0].id, compareMode: j.compareMode ?? 'distance',
    tunnelDistFt: j.tunnelDistFt ?? 23.8, thresholdsIn: j.thresholdsIn ?? [1, 2, 3], eye: { ...DEFAULT_EYE, ...(j.eye ?? {}) }, pairA: null, pairB: null,
  });
}
export function restoreLab() {
  try { const t = localStorage.getItem(STORAGE_KEY); if (t) labFromJSON(t); } catch { /* 忽略損毀內容 */ }
}
let timer: ReturnType<typeof setTimeout> | undefined;
export function enableLabAutosave() {
  useLab.subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(labToJSON())); } catch { /* 忽略 */ } }, 500);
  });
}
