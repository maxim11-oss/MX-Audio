// Audio-Engine: <audio>-Element + 10-Band-Equalizer ueber die Web Audio API.
(function (root) {
  const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

  const Q = 1.1;

  class Engine {
    constructor() {
      this.el = new Audio();
      this.el.crossOrigin = 'anonymous';
      this.el.preload = 'auto';
      this.ctx = null;
      this.filters = [];
      this.pre = null;
      this.gains = new Array(BANDS.length).fill(0);
    }

    // AudioContext erst nach einer Nutzeraktion starten (Browser-Regel)
    ensureGraph() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const src = ctx.createMediaElementSource(this.el);
      this.filters = BANDS.map((f, i) => {
        const b = ctx.createBiquadFilter();
        b.type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking';
        b.frequency.value = f;
        b.Q.value = Q;
        b.gain.value = this.gains[i];
        return b;
      });
      // Vorverstaerker: senkt den Pegel um genau so viel, wie der Equalizer anhebt.
      // Ohne ihn uebersteuert der Ton bei angehobenen Baendern.
      this.pre = ctx.createGain();
      src.connect(this.pre);
      let node = this.pre;
      for (const f of this.filters) {
        node.connect(f);
        node = f;
      }
      node.connect(ctx.destination);
      this.ctx = ctx;
      this.pre.gain.value = this.preGain();
    }

    preGain() {
      const peak = root.Lib.eqPeakDb(this.gains, BANDS, this.ctx ? this.ctx.sampleRate : 48000, Q);
      return Math.pow(10, -peak / 20);
    }
    updatePre() {
      if (this.pre) this.pre.gain.setTargetAtTime(this.preGain(), this.ctx.currentTime, 0.03);
    }

    load(url) {
      this.ensureGraph();
      this.el.src = url;
      return this.el.play();
    }

    play() {
      this.ensureGraph();
      return this.el.play();
    }
    pause() {
      this.el.pause();
    }
    seek(sec) {
      this.el.currentTime = sec;
    }
    // Quadratische Kurve: das Ohr hoert Lautstaerke nicht linear, so reagiert der Regler gleichmaessig
    setVolume(v) {
      v = Math.min(1, Math.max(0, v));
      this.el.volume = v * v;
    }

    setBand(i, db) {
      this.gains[i] = db;
      if (this.filters[i]) this.filters[i].gain.value = db;
      this.updatePre();
    }
    setAll(arr) {
      arr.forEach((v, i) => {
        this.gains[i] = v;
        if (this.filters[i]) this.filters[i].gain.value = v;
      });
      this.updatePre();
    }
  }

  root.Engine = Engine;
  root.EQ_BANDS = BANDS;
})(window);
