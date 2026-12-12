// Synthesised sound for Emberdeep: no audio files, just WebAudio tones.
// Every sound is a short envelope over an oscillator (or filtered noise),
// so the game stays a handful of offline files.

export class SoundBank {
  constructor() {
    this.context = null;
    this.muted = false;
  }

  /** Browsers only allow audio after a gesture; call this from one. */
  unlock() {
    if (!this.context) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (AudioCtor) this.context = new AudioCtor();
    }
    if (this.context && this.context.state === "suspended") this.context.resume();
  }

  tone(freq, seconds, { type = "sine", volume = 0.16, slideTo = null, delay = 0 } = {}) {
    if (!this.context || this.muted) return;
    const start = this.context.currentTime + delay;
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + seconds);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    osc.connect(gain).connect(this.context.destination);
    osc.start(start);
    osc.stop(start + seconds + 0.05);
  }

  noise(seconds, { volume = 0.12, delay = 0, lowpass = 900 } = {}) {
    if (!this.context || this.muted) return;
    const start = this.context.currentTime + delay;
    const length = Math.max(1, Math.floor(this.context.sampleRate * seconds));
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const filter = this.context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = lowpass;
    const gain = this.context.createGain();
    gain.gain.value = volume;
    source.connect(filter).connect(gain).connect(this.context.destination);
    source.start(start);
  }

  step() { this.noise(0.05, { volume: 0.035, lowpass: 500 }); }
  bump() { this.tone(90, 0.09, { type: "triangle", volume: 0.1 }); }
  shard() {
    this.tone(880, 0.16, { volume: 0.14 });
    this.tone(1318, 0.24, { volume: 0.12, delay: 0.07 });
  }
  oil() { this.tone(420, 0.2, { type: "triangle", volume: 0.13, slideTo: 640 }); }
  flare() { this.noise(0.35, { volume: 0.1, lowpass: 2400 }); this.tone(1200, 0.3, { volume: 0.05, slideTo: 500 }); }
  pick() { this.noise(0.12, { volume: 0.18, lowpass: 3000 }); this.tone(180, 0.14, { type: "square", volume: 0.06 }); }
  gateShift() {
    this.noise(0.7, { volume: 0.13, lowpass: 320 });
    this.tone(64, 0.7, { type: "triangle", volume: 0.16, slideTo: 48 });
  }
  gateWarn() { this.tone(196, 0.14, { type: "square", volume: 0.045 }); }
  hurt() { this.tone(300, 0.32, { type: "sawtooth", volume: 0.13, slideTo: 90 }); }
  gloomNear() { this.tone(58, 0.5, { type: "sine", volume: 0.2, slideTo: 52 }); }
  portalOpen() {
    [523, 659, 784, 1046].forEach((freq, i) =>
      this.tone(freq, 0.34, { volume: 0.12, delay: i * 0.09 }));
  }
  win() {
    [392, 523, 659, 784, 1046].forEach((freq, i) =>
      this.tone(freq, 0.5, { type: "triangle", volume: 0.15, delay: i * 0.11 }));
  }
  lose() {
    [330, 262, 196, 131].forEach((freq, i) =>
      this.tone(freq, 0.55, { type: "triangle", volume: 0.14, delay: i * 0.16 }));
  }
}
