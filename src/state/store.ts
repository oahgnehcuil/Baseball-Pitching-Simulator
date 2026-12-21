import { create } from 'zustand';
import { planeY } from '../physics/engine';
import { FT } from '../physics/units';
import { defaultPitch, defaultSettings, setHand, setParam, syncRelease } from '../physics/params';
import { applyPreset } from '../physics/pitchTypes';
import { solveAim } from '../physics/solver';
import type { Hand, PitchParams, PlateRef, Settings } from '../physics/types';
import { parseProject, type ProjectFile } from '../physics/export';
import { paramsFromRow, type Anchor } from '../statcast/reconstruct';
import type { ImportReport, StatcastPitch } from '../statcast/parse';
import type { ValidationSummary } from '../statcast/validate';
import { computeEntry, type PitchEntry } from './compute';

export const COLORS = ['#4cc9f0', '#f72585', '#ffb703', '#80ed99', '#b794f6', '#fb8500', '#2ec4b6', '#ff6b6b'];
export type ViewId = 'free' | 'pitcher' | 'catcher' | 'batter' | 'side' | 'top';
export type Theme = 'dark' | 'light';

export interface Layers {
  path: boolean;
  straight: boolean;
  spinless: boolean;
  spinAxis: boolean;
  gravity: boolean;
  drag: boolean;
  magnus: boolean;
  ssw: boolean;
  total: boolean;
  releasePoints: boolean;
  timeMarks: boolean;
  pitcher: boolean;
  zone: boolean;
  trail: boolean;
}

export interface StatcastState {
  fileName: string;
  pitches: StatcastPitch[];
  report: ImportReport | null;
  anchor: Anchor;
  plateOverride: 'auto' | 'front' | 'middle';
  validation: ValidationSummary | null;
  isSynthetic: boolean;
}

export interface AppState {
  settings: Settings;
  pitches: PitchEntry[];
  activeId: string;
  simMode: 'physics' | 'statcast'; // 全域顯示模式：新增球路時預設的模式
  theme: Theme;
  view: ViewId;
  layers: Layers;
  ballScale: number;
  vectorScale: number;
  statcast: StatcastState;
  message: string | null;
  seq: number;

  // 球路
  active: () => PitchEntry;
  updateParam: (key: string, ui: number) => void;
  patchParams: (fn: (p: PitchParams) => PitchParams) => void;
  patchAdv: (patch: Partial<PitchParams['adv']>) => void;
  setPitchHand: (hand: Hand) => void;
  setActiveMode: (m: 'physics' | 'statcast') => void;
  loadPreset: (id: string) => void;
  setArmMode: (m: 'linked' | 'manual') => void;
  setAimMode: (m: 'manual' | 'target') => void;
  setTarget: (x: number, z: number) => void;
  aimNow: () => void;
  rename: (id: string, name: string) => void;
  setColor: (id: string, c: string) => void;
  toggleVisible: (id: string) => void;
  setActive: (id: string) => void;
  addPitch: (mode?: 'new' | 'copy') => void;
  removePitch: (id: string) => void;
  // 設定
  setSettings: (patch: Partial<Settings>) => void;
  setPlateRef: (r: PlateRef) => void;
  setTheme: (t: Theme) => void;
  setView: (v: ViewId) => void;
  setLayer: (k: keyof Layers, v: boolean) => void;
  setScales: (p: { ballScale?: number; vectorScale?: number }) => void;
  // Statcast
  setStatcast: (patch: Partial<StatcastState>) => void;
  addStatcastPitch: (row: StatcastPitch, as: 'physics' | 'statcast') => void;
  // 專案
  loadProject: (text: string) => void;
  toProject: () => ProjectFile;
  resetAll: () => void;
  notify: (m: string | null) => void;
}

const defaultLayers = (): Layers => ({
  path: true, straight: false, spinless: false, spinAxis: true, gravity: false, drag: false, magnus: true, ssw: false,
  total: false, releasePoints: true, timeMarks: false, pitcher: true, zone: true, trail: true,
});

let idCounter = 1;
const newId = () => `p${Date.now().toString(36)}${idCounter++}`;

function aimIfTarget(p: PitchParams, s: Settings): PitchParams {
  if (p.aimMode !== 'target') return p;
  const r = solveAim(p, p.target, planeY(s.plateRef), 0.002);
  return { ...p, vAngle: r.vAngle, hAngle: r.hAngle };
}

const initialPitch = (s: Settings): PitchEntry => ({
  id: newId(), name: '四縫線速球 95 mph', color: COLORS[0], visible: true, mode: 'physics', params: aimIfTarget(defaultPitch(), s),
});

const emptyStatcast = (): StatcastState => ({
  fileName: '', pitches: [], report: null, anchor: 'release', plateOverride: 'auto', validation: null, isSynthetic: false,
});

function init() {
  const settings = defaultSettings();
  const p = initialPitch(settings);
  return { settings, pitches: [p], activeId: p.id };
}

const STORAGE_KEY = 'bps-project-v1';

export const useStore = create<AppState>((set, get) => {
  const base = init();
  const mapActive = (fn: (e: PitchEntry) => PitchEntry) =>
    set((st) => ({ pitches: st.pitches.map((e) => (e.id === st.activeId ? fn(e) : e)), seq: st.seq + 1 }));
  return {
    ...base,
    simMode: 'physics',
    theme: 'dark',
    view: 'free',
    layers: defaultLayers(),
    ballScale: 3,
    vectorScale: 0.06,
    statcast: emptyStatcast(),
    message: null,
    seq: 0,

    active: () => { const s = get(); return s.pitches.find((p) => p.id === s.activeId) ?? s.pitches[0]; },

    updateParam: (key, ui) => {
      const s = get();
      mapActive((e) => {
        // 統計重建中的球若被修改參數，轉回物理模擬
        const q = aimIfTarget(setParam(e.params, key, ui), s.settings);
        return { ...e, params: q, mode: 'physics' };
      });
    },
    patchParams: (fn) => {
      const s = get();
      mapActive((e) => ({ ...e, params: aimIfTarget(syncRelease(fn(e.params)), s.settings), mode: 'physics' }));
    },
    patchAdv: (patch) => get().patchParams((p) => ({ ...p, adv: { ...p.adv, ...patch } })),
    setActiveMode: (m) => {
      const e = get().active();
      if (m === 'statcast' && !e.source) { set({ message: '這顆球沒有附帶 Statcast 資料。請先在「Statcast 資料」分頁匯入 CSV，並把某一筆加入球路。' }); return; }
      mapActive((x) => ({ ...x, mode: m, anchor: x.anchor ?? get().statcast.anchor }));
    },
    setPitchHand: (hand) => get().patchParams((p) => setHand(p, hand)),
    loadPreset: (id) => get().patchParams((p) => applyPreset(p, id)),
    setArmMode: (m) => get().patchParams((p) => ({ ...p, armMode: m })),
    setAimMode: (m) => get().patchParams((p) => ({ ...p, aimMode: m })),
    setTarget: (x, z) => get().patchParams((p) => ({ ...p, target: { x, z } })),
    aimNow: () => {
      const s = get();
      mapActive((e) => {
        const r = solveAim(e.params, e.params.target, planeY(s.settings.plateRef), 0.001);
        return { ...e, params: { ...e.params, vAngle: r.vAngle, hAngle: r.hAngle }, mode: 'physics' };
      });
    },
    rename: (id, name) => set((st) => ({ pitches: st.pitches.map((e) => (e.id === id ? { ...e, name, params: { ...e.params, name } } : e)) })),
    setColor: (id, color) => set((st) => ({ pitches: st.pitches.map((e) => (e.id === id ? { ...e, color } : e)) })),
    toggleVisible: (id) => set((st) => ({ pitches: st.pitches.map((e) => (e.id === id ? { ...e, visible: !e.visible } : e)) })),
    setActive: (id) => set({ activeId: id }),
    addPitch: (mode = 'new') => {
      const s = get();
      const used = new Set(s.pitches.map((p) => p.color));
      const color = COLORS.find((c) => !used.has(c)) ?? COLORS[s.pitches.length % COLORS.length];
      const src = s.active();
      const params = mode === 'copy' ? { ...src.params, adv: { ...src.params.adv }, target: { ...src.params.target } } : aimIfTarget(defaultPitch(), s.settings);
      const name = mode === 'copy' ? `${src.name} 副本` : `新球路 ${s.pitches.length + 1}`;
      const e: PitchEntry = { ...(mode === 'copy' ? src : {}), id: newId(), name, color, visible: true, mode: mode === 'copy' ? src.mode : 'physics', params: { ...params, name } };
      set({ pitches: [...s.pitches, e], activeId: e.id });
    },
    removePitch: (id) => set((st) => {
      if (st.pitches.length <= 1) return { message: '至少需要保留一顆球路' };
      const left = st.pitches.filter((p) => p.id !== id);
      return { pitches: left, activeId: st.activeId === id ? left[0].id : st.activeId };
    }),

    setSettings: (patch) => set((st) => {
      const settings = { ...st.settings, ...patch };
      const pitches = patch.plateRef ? st.pitches.map((e) => (e.mode === 'physics' ? { ...e, params: aimIfTarget(e.params, settings) } : e)) : st.pitches;
      return { settings, pitches };
    }),
    setPlateRef: (r) => get().setSettings({ plateRef: r }),
    setTheme: (theme) => { document.documentElement.dataset.theme = theme; set({ theme }); },
    setView: (view) => set({ view }),
    setLayer: (k, v) => set((st) => ({ layers: { ...st.layers, [k]: v } })),
    setScales: (p) => set(p as Partial<AppState>),

    setStatcast: (patch) => set((st) => ({ statcast: { ...st.statcast, ...patch } })),
    addStatcastPitch: (row, as) => {
      const s = get();
      try {
        const params = paramsFromRow(row, s.active().params, s.statcast.anchor);
        const used = new Set(s.pitches.map((p) => p.color));
        const color = COLORS.find((c) => !used.has(c)) ?? COLORS[s.pitches.length % COLORS.length];
        const e: PitchEntry = {
          id: newId(), name: `${params.name}${as === 'statcast' ? '（重建）' : '（物理）'}`, color, visible: true, mode: as, params, source: row, anchor: s.statcast.anchor,
        };
        set({ pitches: [...s.pitches, e], activeId: e.id, message: null });
      } catch (err) {
        set({ message: `無法加入此球：${(err as Error).message}` });
      }
    },

    loadProject: (text) => {
      const pf = parseProject(text);
      const pitches = pf.pitches.map((e) => ({ ...e, id: e.id || newId() })) as PitchEntry[];
      if (!pitches.length) throw new Error('專案檔沒有球路');
      set({ settings: { ...defaultSettings(), ...pf.settings }, pitches, activeId: pitches.some((p) => p.id === pf.activeId) ? pf.activeId : pitches[0].id, message: null });
    },
    toProject: () => {
      const s = get();
      return { app: 'baseball-pitching-simulator', version: 1, savedAt: new Date().toISOString(), settings: s.settings, pitches: s.pitches, activeId: s.activeId, ui: { theme: s.theme, view: s.view, layers: s.layers } };
    },
    resetAll: () => { const b = init(); set({ ...b, message: null, seq: get().seq + 1 }); },
    notify: (message) => set({ message }),
  };
});

export function computed(e: PitchEntry) {
  return computeEntry(e, useStore.getState().settings);
}

// ---- 自動儲存 / 還原（localStorage） ----
export function restoreFromStorage() {
  try {
    const t = localStorage.getItem(STORAGE_KEY);
    if (t) useStore.getState().loadProject(t);
    const th = localStorage.getItem('bps-theme');
    if (th === 'light' || th === 'dark') useStore.getState().setTheme(th);
  } catch { /* 忽略損毀的儲存內容 */ }
}
let timer: ReturnType<typeof setTimeout> | undefined;
export function enableAutosave() {
  useStore.subscribe((st) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(st.toProject()));
        localStorage.setItem('bps-theme', st.theme);
      } catch { /* 容量不足時忽略 */ }
    }, 400);
  });
}
export { FT };
