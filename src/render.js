// Draws everything onto one canvas, so a recording is exactly what is on screen.

import { binSpot, isDragged } from './instrument.js';

const BONES = [
  [0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 13, 17, 0], [9, 10, 11, 12],
  [13, 14, 15, 16], [17, 18, 19, 20],
];
// Low notes glow like embers, high notes like an arc lamp.
const HEAT = [[255, 122, 48], [255, 186, 104], [255, 240, 220], [190, 222, 255], [122, 178, 255]];
const FONT = '"Instrument Sans", system-ui, sans-serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const MAX_SPARKS = 650;

const DOOMED = [255, 72, 56];

function heat(tone) {
  const x = Math.max(0, Math.min(1, tone.heat)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(x));
  return HEAT[i].map((v, c) => Math.round(v + (HEAT[i + 1][c] - v) * (x - i)));
}
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export class Renderer {
  showHands = true;
  showLog = false;
  locked = false;
  stats = { fps: 0, ms: 0, hands: 0 };
  #sparks = [];
  #flashes = [];
  #rings = [];
  #shakes = new Map(); // string id -> recent plucks
  #log = [];
  #bin = { shown: 0, open: 0 }; // 0..1, easing
  #last = 0;

  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  resize(width, height) {
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width;
    this.canvas.height = height;
  }

  get stage() {
    return { w: this.canvas.width / this.ref, h: this.canvas.height / this.ref };
  }

  get ref() {
    return Math.min(this.canvas.width, this.canvas.height);
  }

  log(input, result, tone = null) {
    this.#log.push({ input, result, color: tone ? heat(tone) : [150, 160, 175] });
    if (this.#log.length > 7) this.#log.shift();
  }

  /** A removed string goes out in a puff, in the bin if that is where it went. */
  vanish({ a, b, tone }, binned) {
    const { x, y } = binned ? binSpot(this.stage) : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    this.#burst(x, y, heat(tone), 0.3);
  }

  pluck({ string, at, side, strength, t }) {
    const shakes = this.#shakes.get(string.id) ?? [];
    shakes.push({ at: Math.max(0.08, Math.min(0.92, at)), side, strength, t });
    this.#shakes.set(string.id, shakes.slice(-3));
    const x = string.a.x + (string.b.x - string.a.x) * at;
    const y = string.a.y + (string.b.y - string.a.y) * at;
    this.#burst(x, y, heat(string.tone), strength);
  }

  release({ string, t }) {
    this.pluck({ string, at: 0.5, side: 1, strength: 0.4, t });
  }

  shockwave(x, y, strings) {
    this.#rings.push({ x, y, age: 0 });
    for (const s of strings) {
      const steps = Math.ceil(Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) / 0.035);
      for (let i = 0; i <= steps; i++) {
        const px = s.a.x + ((s.b.x - s.a.x) * i) / steps;
        const py = s.a.y + ((s.b.y - s.a.y) * i) / steps;
        const d = Math.hypot(px - x, py - y) || 1;
        this.#spark(px, py, ((px - x) / d) * 0.9, ((py - y) / d) * 0.9, heat(s.tone), 0.7);
      }
    }
  }

  #burst(x, y, color, strength) {
    this.#flashes.push({ x, y, color, strength, age: 0 });
    const count = Math.round(14 + 85 * strength ** 1.6);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (0.12 + Math.random() ** 1.7) * (0.45 + 1.25 * strength);
      this.#spark(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed - 0.15, color, 0.3 + Math.random() * 0.55);
    }
  }

  #spark(x, y, vx, vy, color, life) {
    if (this.calm || this.#sparks.length >= MAX_SPARKS) return;
    this.#sparks.push({ x, y, vx, vy, color, life, age: 0 });
  }

  draw(now, { video, strings, hands }) {
    const { ctx, canvas, ref } = this;
    const dt = Math.min(0.05, (now - this.#last) / 1000);
    this.#last = now;

    ctx.globalCompositeOperation = 'source-over';
    if (video) {
      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.restore();
      ctx.fillStyle = 'rgba(10, 8, 12, 0.26)'; // so light strokes read on a bright room
    } else {
      ctx.fillStyle = '#120d0f';
    }
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.scale(ref, ref); // from here on, ref units
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const dragged = strings.find(isDragged);
    this.#drawBin(dragged, dt);
    strings = strings.map((s) => (s === dragged ? this.#sucked(s) : s));
    if (this.showHands) for (const h of hands) if (h.present) this.#drawHand(h);
    ctx.globalCompositeOperation = 'lighter';
    for (const s of strings) this.#drawString(s, now);
    this.#drawEffects(dt);
    ctx.restore();

    ctx.globalCompositeOperation = 'source-over';
    for (const s of strings) this.#drawLabel(s);
    if (this.showLog) this.#drawLog(strings.length);
    for (const id of this.#shakes.keys()) if (!strings.some((s) => s.id === id)) this.#shakes.delete(id);
  }

  /** Like the bin for stickers in a story: only there while something is dragged. */
  #drawBin(dragged, dt) {
    const { ctx } = this;
    const bin = this.#bin;
    const ease = this.calm ? 1 : 1 - Math.exp(-14 * dt);
    bin.shown += ((dragged ? 1 : 0) - bin.shown) * ease;
    bin.open += ((dragged?.doomed ? 1 : 0) - bin.open) * ease;
    if (bin.shown < 0.01) return;
    const { x, y } = binSpot(this.stage);
    ctx.save();
    ctx.globalAlpha = bin.shown;
    ctx.translate(x, y);
    ctx.scale(0.6 + 0.4 * bin.shown + 0.25 * bin.open, 0.6 + 0.4 * bin.shown + 0.25 * bin.open);
    ctx.fillStyle = dragged?.doomed ? rgba(DOOMED, 0.9) : 'rgba(12,9,11,0.72)';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 0.005;
    ctx.beginPath();
    ctx.arc(0, 0, 0.085, 0, 7);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 0.006;
    ctx.beginPath(); // the can
    ctx.moveTo(-0.027, -0.014);
    ctx.lineTo(-0.022, 0.042);
    ctx.lineTo(0.022, 0.042);
    ctx.lineTo(0.027, -0.014);
    for (const rib of [-0.008, 0.008]) {
      ctx.moveTo(rib, 0);
      ctx.lineTo(rib, 0.029);
    }
    ctx.stroke();
    ctx.translate(-0.034, -0.025); // the lid, hinged on the left
    ctx.rotate(-0.55 * bin.open);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0.068, 0);
    ctx.moveTo(0.024, 0);
    ctx.lineTo(0.024, -0.012);
    ctx.lineTo(0.044, -0.012);
    ctx.lineTo(0.044, 0);
    ctx.stroke();
    ctx.restore();
  }

  /** The string as drawn: it shrinks into the bin while it hangs over it. */
  #sucked(s) {
    const { x, y } = binSpot(this.stage);
    const k = 0.85 * this.#bin.open;
    const pull = (p) => ({ x: p.x + (x - p.x) * k, y: p.y + (y - p.y) * k });
    return { ...s, a: pull(s.a), b: pull(s.b) };
  }

  #drawHand(h) {
    const { ctx } = this;
    ctx.beginPath();
    for (const bone of BONES) {
      bone.forEach((i, n) => ctx[n ? 'lineTo' : 'moveTo'](h.points[i].x, h.points[i].y));
    }
    ctx.lineWidth = 0.0018;
    ctx.strokeStyle = 'rgba(255,255,255,0.38)';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    for (const p of h.points) {
      ctx.moveTo(p.x + 0.0036, p.y);
      ctx.arc(p.x, p.y, 0.0036, 0, 7);
    }
    ctx.fill();
    if (this.locked) return; // a pinch does nothing now
    // The ring between thumb and index closes as they meet.
    ctx.beginPath();
    ctx.arc(h.pinch.x, h.pinch.y, h.pinching ? 0.009 : 0.012 + 0.012 * Math.min(1, h.gap), 0, 7);
    if (h.pinching) ctx.fill();
    else {
      ctx.lineWidth = 0.0028;
      if (h.canDrag) ctx.lineWidth = 0.007; // close it here and the whole string comes along
      ctx.strokeStyle = h.canDrag ? rgba(HEAT[1], 1) : 'rgba(255,255,255,0.8)';
      ctx.stroke();
    }
  }

  /** Sideways offset of the string at u (0..1): a few decaying modes per pluck. */
  #offset(shakes, u, now, tone, length) {
    let sum = 0;
    for (const { at, side, strength, t } of shakes) {
      const age = (now - t) / 1000;
      if (age < 0 || age > 3) continue;
      const hz = 5 + tone.heat * 4.7; // far slower than the sound, so the eye can follow
      for (let n = 1; n <= 5; n++) {
        sum += (side * strength * Math.sin(n * Math.PI * at) * Math.sin(n * Math.PI * u)
          * Math.cos(2 * Math.PI * hz * n * age) * Math.exp(-age * (1.3 + 0.9 * n))) / n;
      }
    }
    return sum * Math.min(0.045, length * 0.12);
  }

  #drawString(s, now) {
    const { ctx } = this;
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
    const length = Math.hypot(dx, dy) || 1e-6;
    const nx = -dy / length, ny = dx / length;
    const color = s.doomed ? DOOMED : heat(s.tone);
    const shakes = this.#shakes.get(s.id) ?? [];
    const energy = Math.min(1, shakes.reduce((e, k) => e + k.strength * Math.exp(-(now - k.t) / 650), 0));
    const held = s.grips.a !== null || s.grips.b !== null;

    const trace = (time) => {
      ctx.beginPath();
      for (let i = 0; i <= 36; i++) {
        const u = i / 36;
        const o = this.#offset(shakes, u, time, s.tone, length);
        ctx[i ? 'lineTo' : 'moveTo'](s.a.x + dx * u + nx * o, s.a.y + dy * u + ny * o);
      }
    };
    if (energy > 0.04) {
      for (const lag of [16, 32, 48]) {
        trace(now - lag);
        ctx.lineWidth = 0.002;
        ctx.strokeStyle = rgba(color, 0.3 * energy);
        ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
    trace(now);
    // Three widths stand in for a glow; canvas shadows are too slow on phones.
    for (const [width, alpha] of [[0.022, 0.05 + 0.13 * energy], [0.009, 0.16 + 0.3 * energy], [0.0032, 0.95]]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = rgba(color, alpha);
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.003;
    ctx.strokeStyle = rgba(color, 0.9);
    ctx.beginPath();
    for (const p of [s.a, s.b]) {
      ctx.moveTo(p.x - nx * 0.009, p.y - ny * 0.009);
      ctx.lineTo(p.x + nx * 0.009, p.y + ny * 0.009);
    }
    ctx.stroke();

    if (held && !this.calm) this.#drawCurrent(s, dx, dy, nx, ny, length);
  }

  /** Loose sparks running along a string that is still in the hand. */
  #drawCurrent(s, dx, dy, nx, ny, length) {
    const { ctx } = this;
    ctx.beginPath();
    for (let i = 0; i < 6 + length * 60; i++) {
      const u = Math.random();
      const o = (Math.random() - 0.5) * 0.024;
      const x = s.a.x + dx * u + nx * o, y = s.a.y + dy * u + ny * o;
      const l = 0.004 + Math.random() * 0.01;
      ctx.moveTo(x, y);
      ctx.lineTo(x + (dx / length) * l + nx * o * 0.4, y + (dy / length) * l + ny * o * 0.4);
    }
    ctx.lineWidth = 0.0026;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.stroke();
    if (Math.random() < 0.6) {
      const u = Math.random();
      this.#spark(s.a.x + dx * u, s.a.y + dy * u, (Math.random() - 0.5) * 0.25, Math.random() * 0.15, heat(s.tone), 0.5);
    }
  }

  #drawEffects(dt) {
    const { ctx } = this;
    for (const f of this.#flashes) {
      f.age += dt;
      const k = Math.max(0, 1 - f.age / 0.22);
      const r = (0.035 + 0.09 * f.strength) * (1.2 - 0.4 * k);
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      g.addColorStop(0, `rgba(255,255,255,${0.95 * k})`);
      g.addColorStop(0.25, rgba(f.color, 0.6 * k));
      g.addColorStop(1, rgba(f.color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(f.x - r, f.y - r, r * 2, r * 2);
    }
    this.#flashes = this.#flashes.filter((f) => f.age < 0.22);

    for (const p of this.#sparks) {
      p.age += dt;
      const drag = Math.exp(-2.6 * dt);
      p.vx *= drag;
      p.vy = p.vy * drag + 1.1 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const k = Math.max(0, 1 - p.age / p.life);
      ctx.lineWidth = 0.0012 + 0.0022 * k;
      ctx.strokeStyle = k > 0.75 ? `rgba(255,255,255,${k})` : rgba(p.color, k);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.028, p.y - p.vy * 0.028);
      ctx.stroke();
    }
    this.#sparks = this.#sparks.filter((p) => p.age < p.life);

    for (const r of this.#rings) {
      r.age += dt;
      const k = Math.min(1, r.age / 0.7);
      ctx.lineWidth = 0.012 * (1 - k) + 0.001;
      ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - k)})`;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 1.3 * (1 - (1 - k) ** 3), 0, 7);
      ctx.stroke();
    }
    this.#rings = this.#rings.filter((r) => r.age < 0.7);
  }

  #drawLabel(s) {
    const { ctx, ref } = this;
    const [top, foot] = s.a.y <= s.b.y ? [s.a, s.b] : [s.b, s.a];
    const length = Math.hypot(top.x - foot.x, top.y - foot.y) || 1;
    let x = (top.x + ((top.x - foot.x) / length) * 0.032) * ref;
    let y = (top.y + ((top.y - foot.y) / length) * 0.032) * ref;
    if (isDragged(s) && s.doomed) { // above the bin, clear of its edge
      x = binSpot(this.stage).x * ref;
      y = (binSpot(this.stage).y - 0.15) * ref;
    } else if (Math.abs(top.x - foot.x) > Math.abs(top.y - foot.y)) { // lying flat: above the middle
      x = ((s.a.x + s.b.x) / 2) * ref;
      y = ((s.a.y + s.b.y) / 2 - 0.032) * ref;
    }
    const held = s.grips.a !== null || s.grips.b !== null;
    ctx.font = `600 ${Math.round(ref * (held ? 0.036 : 0.026))}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = ref * 0.006;
    ctx.strokeStyle = 'rgba(10,8,12,0.55)';
    const text = s.doomed ? 'Let go to remove' : s.tone.name;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = held ? '#fff' : rgba(heat(s.tone), 0.95);
    ctx.fillText(text, x, y);
  }

  #drawLog(stringCount) {
    const { ctx, canvas, ref } = this;
    const size = Math.max(10, Math.round(ref * 0.0155));
    const line = size * 1.5;
    const w = Math.min(canvas.width * 0.6, size * 29);
    const h = line * 9.6;
    const x = canvas.width - w - size, y = canvas.height - h - size;
    ctx.fillStyle = 'rgba(12,9,11,0.8)';
    ctx.fillRect(x, y, w, h);
    ctx.font = `500 ${size}px ${MONO}`;
    ctx.textBaseline = 'middle';
    const row = (n, left, right, color, alpha = 1) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.fillText(left, x + size * 0.8, y + line * (n + 0.8));
      ctx.fillStyle = '#fff';
      ctx.fillText(right, x + w * 0.62, y + line * (n + 0.8));
      ctx.globalAlpha = 1;
    };
    const { fps, ms, hands } = this.stats;
    row(0, 'live tracking', `${fps} fps  ${ms} ms`, '#fff');
    row(1, `hands ${hands}  points ${hands * 21}`, `strings ${stringCount}`, 'rgb(255,186,104)');
    this.#log.forEach((e, i) => {
      row(i + 2.2, e.input, e.result, rgba(e.color, 1), 0.35 + (0.65 * (i + 1)) / this.#log.length);
    });
  }
}
