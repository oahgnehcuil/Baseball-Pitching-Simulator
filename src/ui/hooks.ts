import { useMemo } from 'react';
import { useStore } from '../state/store';
import { computeEntry, type Computed, type PitchEntry } from '../state/compute';

export interface Row { entry: PitchEntry; comp: Computed }

export function useRows(): Row[] {
  const pitches = useStore((s) => s.pitches);
  const settings = useStore((s) => s.settings);
  return useMemo(() => pitches.map((entry) => ({ entry, comp: computeEntry(entry, settings) })), [pitches, settings]);
}

export function useActiveRow(): Row {
  const rows = useRows();
  const id = useStore((s) => s.activeId);
  return rows.find((r) => r.entry.id === id) ?? rows[0];
}
