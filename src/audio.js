// Plucked-string synthesis. Each note is rendered once to a buffer, then replayed.

import { noteHz } from './scales.js';

export const SOUNDS = {
  piano: {
    label: 'Piano',
    partials: [[1, 1, 3.4], [1.0006, 0.45, 4.6], [2.001, 0.5, 2.6], [3.003, 0.26, 1.9], [4.007, 0.15, 1.3], [5.013, 0.09, 0.9], [6.02, 0.05, 0.6], [8.05, 0.03, 0.3]],
  },
  gitar: { label: 'Guitar', damp: 0.42, ring: 3.6, soften: 0.45, pick: 0.17 },
  harpa: { label: 'Harp', damp: 0.26, ring: 5.5, soften: 0.8, pick: 0.42 },
  kaca: { label: 'Glass', partials: [[1, 1, 3.2], [2.01, 0.28, 1.9], [3.93, 0.2, 0.9], [6.7, 0.09, 0.35]] },
};

const SECONDS = 3.6;

/** Samples for one note, peak 0.8. Karplus-Strong for strings, a few sines for the rest. */
export function renderNote(midi, soundKey, rate) {
  const sound = SOUNDS[soundKey];
  const hz = noteHz(midi);
  const out = new Float32Array(Math.floor(rate * SECONDS));
  if (sound.partials) {
    for (const [ratio, level, ring] of sound.partials) {
      if (hz * ratio > rate * 0.45) continue;
      const w = (2 * Math.PI * hz * ratio) / rate;
      const fade = 10 ** (-3 / (ring * rate));
      for (let i = 0, a = level; i < out.length; i++, a *= fade) out[i] += a * Math.sin(w * i);
    }
  } else {
    pluck(out, hz, sound, rate);
  }
  const attack = rate * 0.0015;
  const tail = rate * 0.25;
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    out[i] *= Math.min(1, i / attack, (out.length - i) / tail);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < out.length; i++) out[i] *= 0.8 / peak;
  return out;
}

function pluck(out, hz, { damp, ring, soften, pick }, rate) {
  // The loop is a delay line + damping filter (delay `damp`) + allpass for the leftover fraction.
  const loop = rate / hz - damp;
  let size = Math.floor(loop);
  let frac = loop - size;
  if (frac < 0.1) { size -= 1; frac += 1; }
  const allpass = (1 - frac) / (1 + frac);
  const gain = 10 ** (-3 / (hz * ring));

  const noise = new Float32Array(size);
  let smooth = 0, mean = 0;
  for (let i = 0; i < size; i++) {
    smooth += (1 - soften) * (Math.random() * 2 - 1 - smooth);
    noise[i] = smooth;
    mean += smooth / size;
  }
  const offset = Math.floor(size * pick); // plucking off-centre hollows out some harmonics
  const line = noise.map((v, i) => v - mean - 0.85 * (noise[(i + offset) % size] - mean));

  let last = 0, apIn = 0, apOut = 0;
  for (let i = 0, k = 0; i < out.length; i++, k = (k + 1) % size) {
    const x = line[k];
    out[i] = x;
    const filtered = gain * ((1 - damp) * x + damp * last);
    last = x;
    apOut = allpass * (filtered - apOut) + apIn;
    apIn = filtered;
    line[k] = apOut;
  }
}

export class Sound {
  ctx = null;
  #buffers = new Map();
  #voices = new Map(); // string id -> gain nodes still ringing

  constructor(kind) {
    this.kind = kind;
  }

  /** Must be called from a tap or click. */
  unlock() {
    if (!this.ctx) this.#build();
    if (this.ctx.state !== 'running') this.ctx.resume();
  }

  #build() {
    // Without this an iPhone on silent mode mutes the page.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const { ctx } = this;
    this.input = ctx.createGain();
    this.input.gain.value = 0.75;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    const room = ctx.createConvolver();
    room.buffer = this.#roomTone(2.4);
    const wet = ctx.createGain();
    wet.gain.value = 0.3;
    this.input.connect(limiter);
    this.input.connect(room).connect(wet).connect(limiter);
    limiter.connect(ctx.destination);
    this.recordTap = ctx.createMediaStreamDestination();
    limiter.connect(this.recordTap);
  }

  #roomTone(seconds) {
    const { ctx } = this;
    const buffer = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let low = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        low += (0.65 - 0.5 * t) * (Math.random() * 2 - 1 - low); // the tail gets darker
        data[i] = low * (1 - t) ** 3.2;
      }
    }
    return buffer;
  }

  /** Render the scale ahead of time, one note per idle moment, so no pluck stutters. */
  prepare(tones) {
    const kind = this.kind;
    const queue = [...new Set(tones.flatMap((t) => t.notes))];
    const next = () => {
      if (!queue.length || kind !== this.kind || !this.ctx) return;
      this.#buffer(queue.shift());
      setTimeout(next, 8);
    };
    next();
  }

  #buffer(midi) {
    const key = `${this.kind}:${midi}`;
    let buffer = this.#buffers.get(key);
    if (!buffer) {
      const samples = renderNote(midi, this.kind, this.ctx.sampleRate);
      buffer = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
      buffer.copyToChannel(samples, 0);
      this.#buffers.set(key, buffer);
    }
    return buffer;
  }

  /**
   * Notes played together are strummed, low to high or back. `strength` 0..1, `pan` -1..1,
   * `delay` in seconds; `voice` is the string id.
   */
  play({ notes }, { strength, pan = 0, voice, delay = 0, upward = false }) {
    if (this.ctx?.state !== 'running') return;
    const when = this.ctx.currentTime + delay;
    // One string, one voice: a new pluck takes over the old ring.
    for (const g of this.#voices.get(voice) ?? []) g.gain.setTargetAtTime(0, when, 0.02);
    const level = strength ** 1.3 / notes.length ** 0.4;
    const gap = 0.022 - 0.012 * strength; // a harder strum is a quicker one
    const order = upward ? [...notes].reverse() : notes;
    this.#voices.set(voice, order.map((midi, i) => this.#ring(midi, strength, level, pan, when + i * gap)));
  }

  #ring(midi, strength, level, pan, when) {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = this.#buffer(midi);
    const tone = ctx.createBiquadFilter(); // harder plucks sound brighter
    tone.type = 'lowpass';
    tone.frequency.value = Math.min(16000, noteHz(midi) * 3 + 9000 * strength ** 1.5);
    const gain = ctx.createGain();
    gain.gain.value = level;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan)) * 0.6;
    source.connect(tone).connect(gain).connect(panner).connect(this.input);
    source.start(when);
    source.onended = () => panner.disconnect();
    return gain;
  }

  stopAll() {
    if (!this.ctx) return;
    for (const g of [...this.#voices.values()].flat()) g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    this.#voices.clear();
  }
}
