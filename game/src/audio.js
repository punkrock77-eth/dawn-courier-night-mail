// audio.js — every sound is synthesized with WebAudio: a puttering radial
// engine, slipstream wind, ring chimes that climb with the combo, warning
// beeps, touchdown squeak, and a quiet dawn-pad chord loop underneath.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.chimeStep = 0;
  }

  ensureStarted() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws + a square sub through a growly lowpass.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engineOsc = [];
    for (const [type, detune, gain] of [['sawtooth', 0, 0.5], ['sawtooth', 9, 0.34], ['square', -1205, 0.4]]) {
      const osc = ctx.createOscillator();
      osc.type = type; osc.frequency.value = 55; osc.detune.value = detune;
      const g = ctx.createGain(); g.gain.value = gain;
      osc.connect(g).connect(this.engineFilter);
      osc.start();
      this.engineOsc.push(osc);
    }
    // Propeller putter: amplitude wobble at blade rate.
    this.putter = ctx.createOscillator();
    this.putter.type = 'sine'; this.putter.frequency.value = 22;
    this.putterGain = ctx.createGain(); this.putterGain.gain.value = 0;
    this.putter.connect(this.putterGain).connect(this.engineGain.gain);
    this.putter.start();

    // Wind: looped noise through a bandpass that opens with airspeed.
    const noiseLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = noiseBuf;
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf; windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.55;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.master);
    windSrc.start();

    this.startPad();
  }

  // Slow major-seventh pad, chords drifting like first light.
  startPad() {
    const ctx = this.ctx;
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0.028;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 900;
    this.padGain.connect(filter).connect(this.master);
    const chords = [[220, 277.2, 329.6, 415.3], [174.6, 220, 261.6, 329.6],
      [196, 246.9, 293.7, 370], [164.8, 220, 261.6, 392]];
    let step = 0;
    const playChord = () => {
      if (!this.ctx) return;
      const now = ctx.currentTime;
      for (const freq of chords[step % chords.length]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle'; osc.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(0.24, now + 2.4);
        g.gain.linearRampToValueAtTime(0, now + 7.6);
        osc.connect(g).connect(this.padGain);
        osc.start(now); osc.stop(now + 7.8);
      }
      step++;
      this.padTimer = setTimeout(playChord, 6400);
    };
    playChord();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.9;
  }

  // Called every frame while flying. `load` is the engine working
  // against G and climb (see feel.js); `wind` is the airspeed rush.
  updateFlight(throttle, airSpeed, engineOn, load = throttle, wind = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = engineOn ? 0.24 + throttle * 0.76 : Math.min(0.3, airSpeed / 160);
    const base = 42 + rpm * 96 + Math.max(0, load - throttle) * 26;
    for (const osc of this.engineOsc) osc.frequency.setTargetAtTime(base, t, 0.09);
    this.putter.frequency.setTargetAtTime(14 + rpm * 34, t, 0.09);
    this.putterGain.gain.setTargetAtTime(engineOn ? 0.018 + load * 0.034 : 0, t, 0.1);
    this.engineGain.gain.setTargetAtTime(engineOn ? 0.05 + load * 0.14 : 0.012, t, 0.12);
    this.engineFilter.frequency.setTargetAtTime(340 + rpm * 1250, t, 0.1);
    const rush = wind ?? Math.pow(Math.min(airSpeed / 92, 1.25), 2) * 0.16;
    this.windGain.gain.setTargetAtTime(rush, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(380 + airSpeed * 13, t, 0.15);
  }

  stopFlight() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, t, 0.2);
    this.windGain.gain.setTargetAtTime(0, t, 0.2);
  }

  tone(freq, dur, type = 'sine', gain = 0.16, delay = 0, slideTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  noiseBurst(dur, gain, filterFreq, delay = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.7 + Math.random() * 0.5;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = filterFreq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  }

  ringChime(combo, centre) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7, 1318.5, 1568];
    const note = scale[Math.min(combo, scale.length - 1)];
    this.tone(note, 0.55, 'sine', 0.20);
    this.tone(note * 2, 0.34, 'sine', 0.07, 0.02);
    if (centre) {
      this.tone(note * 1.5, 0.6, 'triangle', 0.14, 0.07);
      this.tone(note * 3, 0.5, 'sine', 0.06, 0.1);
    }
  }
  clipped() { this.tone(196, 0.28, 'square', 0.07, 0, 147); }
  // Mailbag away: a falling whistle, then the soft thump is dropThud().
  dropWhistle() { this.tone(1450, 0.9, 'sine', 0.05, 0, 420); }
  dropThud(good) {
    this.noiseBurst(0.22, 0.16, 380);
    if (good) { this.tone(587.33, 0.3, 'triangle', 0.1, 0.05); this.tone(880, 0.42, 'triangle', 0.1, 0.16); }
  }
  // Tower radio: a squelch blip either side of the message, with a
  // breath of static under it like a real VHF set on a wet day.
  radio() {
    this.tone(1240, 0.05, 'square', 0.035);
    this.tone(1240, 0.05, 'square', 0.035, 0.11);
    this.noiseBurst(0.16, 0.018, 3200);
  }
  // Distant thunder: a long low rumble that arrives after the flash,
  // built from filtered noise with a slow swell and a longer tail.
  thunder() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.32;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, t);
    filter.frequency.exponentialRampToValueAtTime(64, t + 2.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.34, t + 0.35);
    g.gain.linearRampToValueAtTime(0.16, t + 1.3);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 3.4);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t); src.stop(t + 3.6);
    this.tone(48, 2.2, 'sine', 0.10, 0.1, 34);
  }
  // Rain on the canopy: soft broadband patter whose level follows
  // the shower intensity. Started lazily, then just gain-ridden.
  setRain(intensity) {
    if (!this.ctx) return;
    if (!this.rainGain) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      src.playbackRate.value = 1.7;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass'; filter.frequency.value = 1400;
      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0;
      src.connect(filter).connect(this.rainGain).connect(this.master);
      src.start();
    }
    this.rainGain.gain.setTargetAtTime(
      Math.min(0.09, intensity * 0.09), this.ctx.currentTime, 0.4);
  }
  // The rescue beacon, heard through the tower relay: a soft double
  // pip whose rate quickens as the signal strengthens.
  beaconPip(signal) {
    const base = 740 + signal * 420;
    this.tone(base, 0.09, 'sine', 0.028 + signal * 0.03);
    this.tone(base, 0.09, 'sine', 0.02 + signal * 0.02, 0.16);
  }
  landmark() {
    this.tone(659.25, 0.4, 'triangle', 0.10);
    this.tone(987.77, 0.55, 'triangle', 0.10, 0.12);
  }
  thermal() { this.tone(523.25, 0.7, 'sine', 0.045, 0, 659.25); }
  warningBeep() { this.tone(880, 0.13, 'square', 0.055); }
  click() { this.tone(660, 0.07, 'triangle', 0.08); }
  takeoff() { this.noiseBurst(0.7, 0.05, 1400); this.tone(392, 0.5, 'triangle', 0.09, 0.05, 523.25); }
  // Tyre chirp and gear thump, both proportional to sink rate: a
  // greaser whispers, a firm arrival announces itself.
  touchdown(greased, sinkRate = 1.5) {
    const firmness = Math.min(1, Math.max(0, (sinkRate - 0.8) / 4.5));
    this.noiseBurst(0.22, 0.04 + firmness * 0.16, 900);
    this.tone(greased ? 1180 : 740, 0.3, 'sine',
      0.035 + firmness * 0.04, 0.02, 520); // tyre chirp
    this.tone(74, 0.42, 'sine', 0.05 + firmness * 0.24, 0, 44); // thump
    if (firmness > 0.55) this.noiseBurst(0.3, 0.12, 420, 0.05);
  }
  hardLanding() { this.noiseBurst(0.5, 0.3, 520); this.tone(82, 0.5, 'sine', 0.3, 0, 46); }
  crash() {
    this.noiseBurst(1.15, 0.5, 380);
    this.tone(64, 1.0, 'sine', 0.42, 0, 32);
    this.noiseBurst(0.5, 0.22, 1800, 0.08);
  }
  fanfare(grade) {
    const base = grade === 'S' || grade === 'A' ? 523.25 : 440;
    [0, 4, 7, 12].forEach((semi, i) => {
      this.tone(base * Math.pow(2, semi / 12), 0.75, 'triangle', 0.15, i * 0.13);
    });
  }
}
