import { EQ_BANDS, EQ_PRESETS, usePlayer } from '../player.jsx';

const hz = (value) => (value >= 1000 ? `${value / 1000} kHz` : `${value} Hz`);

export function Sound({ track, source }) {
  const { eq, setEq } = usePlayer();

  const preset = EQ_PRESETS.find(([, values]) => values.every((v, i) => v === eq[i]))?.[0];

  return (
    <div className="np-sound">
      <div className="np-presets" role="group" aria-label="Voreinstellungen">
        {EQ_PRESETS.map(([name, values]) => (
          <button key={name} className="secondary" aria-pressed={preset === name} onClick={() => setEq(values)}>
            {name}
          </button>
        ))}
      </div>
      <div className="np-bands">
        {EQ_BANDS.map((band, i) => (
          <label key={band.hz}>
            <span>
              {band.label} <small>{hz(band.hz)}</small>
            </span>
            <input
              type="range"
              min={-12}
              max={12}
              step={1}
              value={eq[i]}
              onChange={(e) => setEq(eq.map((v, n) => (n === i ? Number(e.target.value) : v)))}
              style={{ '--fill': `${((eq[i] + 12) / 24) * 100}%` }}
              aria-valuetext={`${eq[i]} Dezibel`}
            />
            <output className="mono">
              {eq[i] > 0 ? '+' : ''}
              {eq[i]} dB
            </output>
          </label>
        ))}
      </div>
      <p className="np-source">{source ? `Quelle: ${source}` : track.spotify ? 'Der Klangregler wirkt nur auf Titel aus deiner Bibliothek, nicht auf Spotify.' : '\u00a0'}</p>
    </div>
  );
}
