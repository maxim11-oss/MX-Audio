import { Component } from 'react';
import { describeError, recordError } from './errorLog.js';
import './error-boundary.css';

// Fängt Fehler beim Zeichnen ab. Ohne diese Absicherung reißt ein einziger Fehler in irgendeiner Komponente die
// ganze App weg, und es bleibt ein schwarzer Bildschirm. So fällt nur der betroffene Bereich aus, der Rest bleibt
// bedienbar, und der Fehlertext steht auf dem Bildschirm.
//   name     Bereich, steht im Text und im Fehlerspeicher
//   variant  page   Meldung an Stelle des Bereichs (Standard)
//            root   Meldung über den ganzen Bildschirm, wenn gar nichts mehr geht
//            bar    schmale Leiste unten (Player)
//            silent nichts zeigen (Zusatzfenster, die nicht fehlen dürfen, aber auch nichts zerstören sollen)
export default class ErrorBoundary extends Component {
  state = { error: null, info: null, copied: false };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    recordError(this.props.name || 'Anzeige', error, info?.componentStack);
    this.setState({ info: info?.componentStack || null });
  }

  retry = () => this.setState({ error: null, info: null, copied: false });

  copy = async () => {
    try {
      await navigator.clipboard.writeText(describeError(this.state.error, this.state.info));
      this.setState({ copied: true });
    } catch {
      // Ohne Zwischenablage bleibt der Text zum Markieren stehen
    }
  };

  render() {
    const { error, info, copied } = this.state;
    if (!error) return this.props.children;
    const { name = 'Anzeige', variant = 'page' } = this.props;
    if (variant === 'silent') return null;
    if (variant === 'bar') {
      return (
        <div className="eb-bar" role="alert">
          <span>{name} ist ausgefallen. {error.message ? String(error.message).slice(0, 80) : ''}</span>
          <button onClick={this.retry}>Erneut versuchen</button>
        </div>
      );
    }
    return (
      <div className={variant === 'root' ? 'eb eb-root' : 'eb'} role="alert">
        <h2>Die Anzeige ist hängen geblieben</h2>
        <p>Bereich: {name}. Die Musik läuft vielleicht weiter. Dieser Text hilft beim Finden der Ursache:</p>
        <pre>{describeError(error, info)}</pre>
        <div className="eb-actions">
          <button className="eb-primary" onClick={this.retry}>
            Weitermachen
          </button>
          <button onClick={() => window.location.reload()}>Neu laden</button>
          <button onClick={this.copy}>{copied ? 'Kopiert' : 'Text kopieren'}</button>
        </div>
      </div>
    );
  }
}
