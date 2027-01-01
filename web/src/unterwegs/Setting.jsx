// Einstellung „Qualität im Mobilnetz“ (Einstellungen → Wiedergabe), nur in der Android-App
import { row } from '../settings/parts.jsx';
import { MOBILE_CHOICES, ORIGINAL, choiceText } from './quality.js';
import { onPhone, setMobileQuality, useMobileQuality } from './stream.js';

function MobileQuality() {
  const quality = useMobileQuality();
  return (
    <label className="select">
      <select value={quality} onChange={(e) => setMobileQuality(e.target.value === ORIGINAL ? ORIGINAL : Number(e.target.value))} aria-label="Qualität im Mobilnetz">
        {MOBILE_CHOICES.map((choice) => (
          <option key={choice} value={choice}>
            {choiceText(choice)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function mobileQualityEntry(add) {
  if (!onPhone()) return;
  row(
    add,
    'playback',
    'mobile-quality',
    { title: 'Qualität im Mobilnetz', hint: 'Im WLAN spielt immer das Original.', words: 'datenvolumen mobilfunk bitrate kbit original unterwegs sparen streaming' },
    <MobileQuality />
  );
}
