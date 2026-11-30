const MUTE_STORAGE_KEY = 'hmsi_pinball_muted_v1';

/**
 * Synthesizes Web Audio API sound effects without external audio files.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = this.#readMutePreference();
    this.lastTickAt = 0;
  }

  #readMutePreference() {
    try {
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  #writeMutePreference(muted) {
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, String(muted));
    } catch {
      // Storage may be unavailable in restricted contexts.
    }
  }

  #ensureContext() {
    if (this.muted) {
      return null;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.22;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this.#ensureContext();
  }

  isMuted() {
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.#writeMutePreference(this.muted);
    if (this.master && this.ctx) {
      this.master.gain.setValueAtTime(this.muted ? 0 : 0.22, this.ctx.currentTime);
    }
  }

  #tone({ type = 'sine', freqStart, freqEnd, duration, gain = 0.4, delay = 0 }) {
    const ctx = this.#ensureContext();
    if (!ctx || !this.master) {
      return;
    }
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== undefined && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  playFlipper() {
    this.#tone({ type: 'triangle', freqStart: 190, freqEnd: 95, duration: 0.065, gain: 0.42 });
    this.#tone({ type: 'sine', freqStart: 420, freqEnd: 160, duration: 0.04, gain: 0.16 });
  }

  playBumper(comboStep = 0) {
    const clamped = Math.min(comboStep, 8);
    const base = 360 * Math.pow(1.075, clamped);
    this.#tone({ type: 'triangle', freqStart: base, freqEnd: base * 1.48, duration: 0.11, gain: 0.46 });
    this.#tone({ type: 'sine', freqStart: base * 2, freqEnd: base * 1.25, duration: 0.08, gain: 0.2, delay: 0.015 });
  }

  playSlingshot() {
    this.#tone({ type: 'sawtooth', freqStart: 270, freqEnd: 520, duration: 0.075, gain: 0.25 });
    this.#tone({ type: 'triangle', freqStart: 140, freqEnd: 90, duration: 0.07, gain: 0.35 });
  }

  playRollover(allLit = false) {
    if (allLit) {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
        this.#tone({ type: 'triangle', freqStart: freq, freqEnd: freq * 1.02, duration: 0.14, gain: 0.32, delay: index * 0.055 });
      });
      return;
    }
    this.#tone({ type: 'sine', freqStart: 640, freqEnd: 880, duration: 0.09, gain: 0.28 });
  }

  playPlungerTick(charge = 0) {
    const now = performance.now();
    if (now - this.lastTickAt < 95) {
      return;
    }
    this.lastTickAt = now;
    const freq = 180 + charge * 220;
    this.#tone({ type: 'sine', freqStart: freq, freqEnd: freq * 0.88, duration: 0.032, gain: 0.14 });
  }

  playPlungerLaunch(power = 0.5) {
    const start = 150 + power * 110;
    this.#tone({ type: 'triangle', freqStart: start, freqEnd: start * 2.7, duration: 0.16, gain: 0.48 });
    this.#tone({ type: 'sine', freqStart: 110, freqEnd: 65, duration: 0.12, gain: 0.28 });
  }

  playDrain() {
    this.#tone({ type: 'triangle', freqStart: 320, freqEnd: 110, duration: 0.28, gain: 0.4 });
    this.#tone({ type: 'sine', freqStart: 210, freqEnd: 75, duration: 0.32, gain: 0.3, delay: 0.06 });
  }

  playGameOver() {
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((freq, index) => {
      this.#tone({ type: 'triangle', freqStart: freq, freqEnd: freq * 0.96, duration: 0.22, gain: 0.36, delay: index * 0.15 });
    });
  }
}
