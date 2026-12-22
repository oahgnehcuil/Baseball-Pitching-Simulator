import { useMemo } from 'react';
import { computeEntry, type Computed, type PitchEntry } from '../../state/compute';
import { useLab } from '../../state/lab';
import { useStore } from '../../state/store';
import { planeY } from '../../physics/engine';
import { analyzePair, DEFAULT_EYE, eyePosition, type PairAnalysis, type TunnelConfig } from '../../physics/tunnelLab';
import { FT, IN } from '../../physics/units';

export interface LabRow { entry: PitchEntry; comp: Computed }

/** 共軌分析使用的球路（沿用既有引擎與 computeEntry 快取；plateRef / dt 來自主設定） */
export function useLabRows(): LabRow[] {
  const pitches = useLab((s) => s.pitches);
  const settings = useStore((s) => s.settings);
  return useMemo(() => pitches.map((entry) => ({ entry, comp: computeEntry(entry, settings) })), [pitches, settings]);
}

export function useTunnelConfig(): TunnelConfig {
  const tunnelDistFt = useLab((s) => s.tunnelDistFt);
  const thresholdsIn = useLab((s) => s.thresholdsIn);
  const eyeSpec = useLab((s) => s.eye);
  const batterHand = useStore((s) => s.settings.batterHand);
  return useMemo(() => ({
    tunnelDist: tunnelDistFt * FT,
    thresholds: thresholdsIn.map((t) => t * IN),
    eye: eyePosition(batterHand, { ...DEFAULT_EYE, ...eyeSpec }),
  }), [tunnelDistFt, thresholdsIn, eyeSpec, batterHand]);
}

export const usePlaneY = () => planeY(useStore((s) => s.settings.plateRef));


export interface PairEntry { a: LabRow; b: LabRow; ia: number; ib: number; analysis: PairAnalysis }

export const PAIR_COLORS = ['#4cc9f0', '#f72585', '#ffb703', '#80ed99', '#b794f6', '#fb8500', '#2ec4b6', '#ff6b6b', '#c0c0c0', '#e0aaff'];

/** 顯示中的球路，與其所有配對（≤ 4 顆時為全部配對；更多顆時為參考球 ↔ 其他，避免圖表過於擁擠） */
export function useLabAnalysis() {
  const rows = useLabRows();
  const cfg = useTunnelConfig();
  const refId = useLab((s) => s.refId);
  const pairA = useLab((s) => s.pairA);
  const pairB = useLab((s) => s.pairB);
  const visible = useMemo(() => rows.filter((r) => r.entry.visible), [rows]);
  const allPairs = useMemo<PairEntry[]>(() => {
    const out: PairEntry[] = [];
    for (let i = 0; i < visible.length; i++) {
      for (let j = i + 1; j < visible.length; j++) {
        out.push({ a: visible[i], b: visible[j], ia: i, ib: j, analysis: analyzePair(visible[i].comp.traj, visible[j].comp.traj, cfg) });
      }
    }
    return out;
  }, [visible, cfg]);
  const chartPairs = useMemo(() => {
    if (visible.length <= 4) return allPairs;
    return allPairs.filter((p) => p.a.entry.id === refId || p.b.entry.id === refId);
  }, [allPairs, visible.length, refId]);
  const selected = useMemo(() => {
    const byIds = allPairs.find((p) => (p.a.entry.id === pairA && p.b.entry.id === pairB) || (p.a.entry.id === pairB && p.b.entry.id === pairA));
    if (byIds) return byIds;
    return allPairs.find((p) => p.a.entry.id === refId || p.b.entry.id === refId) ?? allPairs[0] ?? null;
  }, [allPairs, pairA, pairB, refId]);
  return { rows, visible, allPairs, chartPairs, selected, cfg };
}
