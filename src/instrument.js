// The strings and the rules for making, tuning, plucking and clearing them. No DOM, no audio.

import { lengthToIndex } from './scales.js';

const MIN_LENGTH = 0.07; // let go of anything shorter and it is gone
const MAX_STRINGS = 14;
const GRAB_RADIUS = 0.07;
const GRAB_MS = 160; // a grab stays put this long; a pinch that plucks through is gone sooner
const PULL_RADIUS = 0.25; // two hands this close are about to pull a new string
const MIN_FLICK = 0.45; // ref units per second
const REPLUCK_MS = 85;
const MUTE_AFTER_RELEASE_MS = 300; // the hand that let go must not pluck on its way out
const CLEAR_HOLD_MS = 500;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Where path p->q crosses a->b: `along` the path and `at` along the string, both 0..1. */
export function crossing(p, q, a, b) {
  const rx = q.x - p.x, ry = q.y - p.y, sx = b.x - a.x, sy = b.y - a.y;
  const d = rx * sy - ry * sx;
  if (Math.abs(d) < 1e-9) return null;
  const along = ((a.x - p.x) * sy - (a.y - p.y) * sx) / d;
  const at = ((a.x - p.x) * ry - (a.y - p.y) * rx) / d;
  // `along` excludes 0 so a path that starts on the string is not counted twice.
  return along > 0 && along <= 1 && at >= 0 && at <= 1 ? { along, at, side: Math.sign(d) } : null;
}

export class Instrument {
  strings = [];
  clearing = null; // { x, y, progress } while the palms are together

  /** `emit(type, detail)`: pull, grab, retune, pluck, release, remove, clear, restore. */
  constructor(tones, emit = () => {}) {
    this.emit = emit;
    this.tones = tones; // see scaleTones
    this.nextId = 1;
    this.mutedUntil = new Map(); // hand id -> ms
    this.cleared = null;
    this.together = null;
    this.reaching = new Map(); // hand id -> { s, end } it pinched next to
  }

  setTones(tones) {
    this.tones = tones;
    for (const s of [...this.strings, ...(this.cleared ?? [])]) {
      s.index = lengthToIndex(dist(s.a, s.b), tones.length);
      s.tone = tones[s.index];
    }
  }

  addString(a, b) {
    const index = lengthToIndex(dist(a, b), this.tones.length);
    const s = {
      id: this.nextId++, a: { ...a }, b: { ...b },
      grips: { a: null, b: null }, // hand ids
      index, tone: this.tones[index], pluckedAt: -Infinity,
      placed: false, // let go at least once
      doomed: false, // so short that letting go removes it
    };
    this.strings.push(s);
    this.cleared = null;
    if (this.strings.length > MAX_STRINGS) this.strings.shift();
    return s;
  }

  update(hands, t) {
    this.#dropLostGrips(hands, t);
    this.#updateGrips(hands, t);
    for (const h of hands) h.holding = this.strings.some((s) => s.grips.a === h.id || s.grips.b === h.id);
    for (const h of hands) {
      if (h.present && h.lastTip && !h.holding && t >= (this.mutedUntil.get(h.id) ?? 0)) {
        this.sweep(h.lastTip, h.tip, h.dt, t);
      }
    }
    this.#updateClear(hands, t);
  }

  /** A fingertip moved p -> q in dt seconds: pluck whatever it crossed, in order. */
  sweep(p, q, dt, t) {
    const speed = dist(p, q) / dt;
    if (speed < MIN_FLICK) return;
    this.strings
      .map((s) => ({ s, hit: crossing(p, q, s.a, s.b) }))
      .filter(({ s, hit }) => hit && t - s.pluckedAt > REPLUCK_MS)
      .sort((x, y) => x.hit.along - y.hit.along)
      .forEach(({ s, hit }) => {
        this.#pluck(s, {
          at: hit.at, side: hit.side, speed, t,
          strength: Math.min(1, 0.35 + speed / 5),
          delay: Math.min(0.05, hit.along * dt),
        });
      });
  }

  undo() {
    if (this.cleared) {
      this.strings = this.cleared;
      this.cleared = null;
      this.emit('restore', {});
      return;
    }
    const s = this.strings.pop();
    if (s) this.emit('remove', { string: s });
  }

  clear(at = null) {
    if (!this.strings.length) return;
    this.cleared = this.strings.map((s) => ({ ...s, grips: { a: null, b: null } }));
    this.strings = [];
    this.emit('clear', { at });
  }

  #pluck(s, detail) {
    s.pluckedAt = detail.t;
    this.emit('pluck', { string: s, ...detail });
  }

  #dropLostGrips(hands, t) {
    const alive = new Set(hands.map((h) => h.id));
    for (const s of [...this.strings]) {
      for (const end of ['a', 'b']) {
        if (s.grips[end] !== null && !alive.has(s.grips[end])) this.#letGo(s, end, t);
      }
    }
    for (const id of this.mutedUntil.keys()) if (!alive.has(id)) this.mutedUntil.delete(id);
  }

  #updateGrips(hands, t) {
    // Let go first, so both ends are settled before anything new is grabbed.
    for (const h of hands) {
      if (h.pinching) continue;
      for (const s of [...this.strings]) {
        for (const end of ['a', 'b']) {
          if (s.grips[end] === h.id) {
            this.mutedUntil.set(h.id, t + MUTE_AFTER_RELEASE_MS);
            this.#letGo(s, end, t);
          }
        }
      }
    }

    const isHolding = (h) => this.strings.some((s) => s.grips.a === h.id || s.grips.b === h.id);
    const pinching = hands.filter((h) => h.present && h.pinching);
    for (const h of pinching) {
      if (!isHolding(h)) this.#reach(h, hands, t);
    }
    const free = pinching.filter((h) => !isHolding(h));
    if (free.length === 2) {
      const s = this.addString(free[0].pinch, free[1].pinch);
      s.grips = { a: free[0].id, b: free[1].id };
      this.emit('pull', { string: s });
    }

    for (const s of this.strings) {
      if (s.grips.a === null && s.grips.b === null) continue;
      for (const end of ['a', 'b']) {
        const h = hands.find((x) => x.id === s.grips[end]);
        if (h) s[end] = { ...h.pinch };
      }
      s.doomed = s.placed && dist(s.a, s.b) < MIN_LENGTH;
      const index = lengthToIndex(dist(s.a, s.b), this.tones.length, s.index);
      if (index !== s.index) {
        s.index = index;
        s.tone = this.tones[index];
        this.emit('retune', { string: s, t });
      }
    }
  }

  // Pinch beside an end of a string and stay there: the hand takes that end.
  #reach(hand, hands, t) {
    const other = hands.find((h) => h !== hand && h.present && !h.holding);
    if (other && dist(other.pinch, hand.pinch) < PULL_RADIUS) this.reaching.delete(hand.id);
    else if (hand.pinchedAt === t) {
      const ends = this.strings
        .flatMap((s) => [{ s, end: 'a' }, { s, end: 'b' }])
        .filter(({ s, end }) => s.grips[end] === null)
        .sort((x, y) => dist(x.s[x.end], hand.pinch) - dist(y.s[y.end], hand.pinch));
      if (ends.length) this.reaching.set(hand.id, ends[0]);
      else this.reaching.delete(hand.id);
    }
    const goal = this.reaching.get(hand.id);
    if (!goal) return;
    if (!this.strings.includes(goal.s) || dist(goal.s[goal.end], hand.pinch) > GRAB_RADIUS) {
      this.reaching.delete(hand.id);
    } else if (t - hand.pinchedAt >= GRAB_MS && goal.s.grips[goal.end] === null) {
      if (goal.s.grips.a === null && goal.s.grips.b === null) goal.s.home = { a: goal.s.a, b: goal.s.b };
      goal.s.grips[goal.end] = hand.id;
      this.reaching.delete(hand.id);
      this.emit('grab', { string: goal.s });
    }
  }

  #letGo(s, end, t) {
    s.grips[end] = null;
    if (s.grips.a !== null || s.grips.b !== null) return;
    if (dist(s.a, s.b) < MIN_LENGTH) {
      if (s.placed) { // undo puts it back where it was before the hand took it
        this.cleared = this.strings.map((x) => ({ ...x, doomed: false, ...(x === s ? s.home : {}), grips: { a: null, b: null } }));
        this.setTones(this.tones);
      }
      this.strings = this.strings.filter((x) => x !== s);
      this.emit('remove', { string: s });
      return;
    }
    s.placed = true;
    this.emit('release', { string: s, t });
  }

  // Palms together and held: clear. Overlapping hands often merge into one detection,
  // so a hand that vanishes right beside the other still counts as together.
  #updateClear(hands, t) {
    const open = hands.filter((h) => !h.pinching && !h.holding && h.gap > 0.3);
    if (open.length === 2 && hands.length === 2 && open.every((h) => h.present)) {
      const [a, b] = open;
      const near = dist(a.centre, b.centre) / ((a.palm + b.palm) / 2) < 1.9;
      if (!near) this.together = null;
      else {
        this.together ??= { since: t };
        this.together.x = (a.centre.x + b.centre.x) / 2;
        this.together.y = (a.centre.y + b.centre.y) / 2;
      }
    } else if (!hands.some((h) => h.present) || (hands.length === 2 && hands.every((h) => h.present))) {
      this.together = null; // no hands, or one of them is pinching
    }

    const held = this.together ? t - this.together.since : 0;
    this.clearing = this.together && this.strings.length
      ? { x: this.together.x, y: this.together.y, progress: Math.min(1, held / CLEAR_HOLD_MS) }
      : null;
    if (this.clearing?.progress === 1) {
      this.clear({ x: this.together.x, y: this.together.y });
      this.together = null;
      this.clearing = null;
    }
  }
}
