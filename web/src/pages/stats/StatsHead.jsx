import { Icon } from '../../icons.jsx';
import Menu from '../../Menu.jsx';
import { RANGES } from './common.js';

// Text-Reiter mit grüner Linie, rechts der Zeitraum als Menü („Woche ⌄“): auf der Statistik und auf „Alle anzeigen“
export function StatsHead({ label, tabs, tab, onTab, range, onRange }) {
  return (
    <div className="stats-head">
      <div className="stat-tabs" role="group" aria-label={label}>
        {tabs.map(([id, name]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => onTab(id)}>
            {name}
          </button>
        ))}
      </div>
      <Menu
        label="Zeitraum"
        className="stat-range"
        face={
          <>
            <span>{RANGES.find(([id]) => id === range)?.[1]}</span>
            <Icon name="chevron-down" size={14} />
          </>
        }
      >
        {RANGES.map(([id, name]) => (
          <button key={id} role="menuitem" className="view-choice" aria-current={range === id ? 'true' : undefined} onClick={() => onRange(id)}>
            {name}
            {range === id && <Icon name="check" size={16} />}
          </button>
        ))}
      </Menu>
    </div>
  );
}
