import { create } from 'zustand';

export interface PlaybackState {
  t: number; // 目前時間 s
  duration: number; // 最長飛行時間 s
  playing: boolean;
  speed: number; // 播放速度倍率（1 = 真實時間）
  loop: boolean;
  setDuration: (d: number) => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  replay: () => void;
  seek: (t: number) => void;
  step: (frames: number) => void;
  setSpeed: (s: number) => void;
  setLoop: (l: boolean) => void;
  advance: (dtReal: number) => void;
}

/** 影格步進單位：1/240 s 的「飛行時間」 */
export const FRAME = 1 / 240;
const HOLD = 0.6; // 抵達本壘後停留（s，真實時間）

export const usePlayback = create<PlaybackState>((set, get) => ({
  t: 0,
  duration: 0.45,
  playing: true,
  speed: 0.25,
  loop: true,
  setDuration: (d) => set((s) => (Math.abs(s.duration - d) < 1e-9 ? s : { duration: d, t: Math.min(s.t, d) })),
  play: () => set((s) => ({ playing: true, t: s.t >= s.duration ? 0 : s.t })),
  pause: () => set({ playing: false }),
  toggle: () => (get().playing ? get().pause() : get().play()),
  replay: () => set({ t: 0, playing: true }),
  seek: (t) => set((s) => ({ t: Math.max(0, Math.min(s.duration, t)), playing: false })),
  step: (frames) => set((s) => ({ t: Math.max(0, Math.min(s.duration, s.t + frames * FRAME)), playing: false })),
  setSpeed: (speed) => set({ speed }),
  setLoop: (loop) => set({ loop }),
  advance: (dtReal) => {
    const s = get();
    if (!s.playing) return;
    let t = s.t + dtReal * s.speed;
    if (t >= s.duration + HOLD * s.speed) {
      if (s.loop) t = 0;
      else { set({ t: s.duration, playing: false }); return; }
    }
    set({ t });
  },
}));
