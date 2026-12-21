import { useState } from 'react';
import { ComparisonTab } from './ComparisonTab';
import { ExportTab } from './ExportTab';
import { MovementTab } from './MovementTab';
import { SensitivityTab } from './SensitivityTab';
import { StatcastTab } from './StatcastTab';
import { TunnelTab } from './TunnelTab';

const TABS = [
  { id: 'compare', label: '球路比較', el: ComparisonTab },
  { id: 'movement', label: 'Movement 散佈圖', el: MovementTab },
  { id: 'tunnel', label: 'Pitch Tunneling', el: TunnelTab },
  { id: 'sens', label: '敏感度分析', el: SensitivityTab },
  { id: 'statcast', label: 'Statcast 資料', el: StatcastTab },
  { id: 'export', label: '匯出 / 專案', el: ExportTab },
] as const;

export function BottomTabs() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('compare');
  const Cur = TABS.find((t) => t.id === tab)!.el;
  return (
    <div className="bottom">
      <div className="tabs" role="tablist">
        {TABS.map((t) => <button key={t.id} role="tab" aria-selected={t.id === tab} className={t.id === tab ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>
      <div className="tab-content" role="tabpanel"><Cur /></div>
    </div>
  );
}
