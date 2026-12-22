import { create } from 'zustand';
import { sampleAt } from '../physics/analysis';
import { timeAtDistance, type CompareMode } from '../physics/tunnelLab';
import type { Trajectory } from '../physics/types';

/**
 * 圖表游標：使用者在分析圖表上移動滑鼠時，三維場景與打者視角圖同步顯示對應位置的棒球。
 * mode = 'time'：coord = 出手後時間 s；mode = 'distance'：coord = 距本壘參考面的縱向距離 m。
 */
export interface CursorState {
  cursor: { mode: CompareMode; coord: number } | null;
  setCursor: (c: { mode: CompareMode; coord: number } | null) => void;
}

export const useCursor = create<CursorState>((set) => ({
  cursor: null,
  setCursor: (cursor) => set({ cursor }),
}));

/**
 * 各球在目前「同步事件」下的取樣時間。
 * 優先使用圖表游標；否則依播放時間 tPlay 與比較方式：
 *  - time：所有球使用同一時間；
 *  - distance：以參考球（refIdx）在 tPlay 時的縱向位置為準，各球抵達該縱向位置的時間。
 */
export function resolveTimes(
  trajs: Trajectory[], refIdx: number, mode: CompareMode, tPlay: number,
  cursor: { mode: CompareMode; coord: number } | null,
): number[] {
  if (cursor) {
    return trajs.map((tr) => (cursor.mode === 'time' ? Math.min(Math.max(0, cursor.coord), tr.tFlight) : timeAtDistance(tr, cursor.coord)));
  }
  if (mode === 'time' || !trajs[refIdx]) return trajs.map((tr) => Math.min(Math.max(0, tPlay), tr.tFlight));
  const ref = trajs[refIdx];
  const dist = sampleAt(ref, Math.min(Math.max(0, tPlay), ref.tFlight)).p[1] - ref.yPlane;
  return trajs.map((tr) => timeAtDistance(tr, dist));
}
