// The strings and the rules for making, tuning, plucking and clearing them. No DOM, no audio.

import { ClapDetector } from './clap.js';
import { lengthToIndex, SHORT } from './scales.js';

const MIN_LENGTH = 0.07; // let go of anything shorter and it is gone
const MAX_STRINGS = 14;
const USUAL_PALM = 0.2; // ref units. Closer to the camera, hands look bigger and need more room
const MAX_SHORT = 0.3;
const GRAB_RADIUS = 0.07;
const GRAB_MS = 160; // a grab stays put this long; a pinch that plucks through is gone sooner
const BODY_RADIUS = 0.08; // pinch this near the line, away from the ends, to drag the whole string
const BODY_SLIP = 0.2; // and the hand may already be on its way while the grab takes hold
const BIN_RADIUS = 0.2;
const PULL_RADIUS = 0.25; // two hands this close are about to pull a new string
const MIN_FLICK = 0.45; // ref units per second
const MIN_THUMB_FLICK = 1; // a resting thumb drifts more than a fingertip
const REPLUCK_MS = 85;
const THUMB_SWING_MS = 200; // one thumb swing plucks one string, even if it overshoots
const OTHER_FINGER_MS = 350; // thumb and index of one hand passing the same string: one pluck
const MUTE_AFTER_RELEASE_MS = 300; // the hand that let go must not pluck on its way out
const QUIET_AFTER_CLAP_MS = 500; // hands coming apart must not pluck or pull

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const atRest = (s) => ({ ...s, doomed: false, grips: { a: null, b: null } });

/** One hand has the whole string, not just an end. */
export const isDragged = (s) => s.grips.a !== null && s.grips.a === s.grips.b;
/** The bin sits in the bottom right corner of the stage. */
export const binSpot = ({ w, h }) => ({ x: w - 0.16, y: h - 0.16 });

/** The point of a->b nearest to p, and how far along (0..1) and away it is. */
function nearest(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const at = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return { at, away: Math.hypot(p.x - a.x - dx * at, p.y - a.y - dy * at) };
}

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
  locked = false; // hands can only pluck: no pulling, grabbing or clapping away
  stage = null; // { w, h } in ref units, for the bin
  #clap = new ClapDetector();
  #thumbPluckedAt = new Map(); // hand id -> time
  #quietUntil = -Infinity;

  /** `emit(type, detail)`: pull, grab, drag, retune, pluck, release, remove, clear, restore. */
  constructor(tones, emit = () => {}) {
    this.emit = emit;
    this.tones = tones; // see scaleTones
    this.nextId = 1;
    this.mutedUntil = new Map(); // hand id -> ms
    this.cleared = null;
    this.reaching = new Map(); // hand id -> { s, end } it pinched next to
  }

  setTones(tones) {
    this.tones = tones;
    for (const s of [...this.strings, ...(this.cleared ?? [])]) {
      if (s.fixed) continue;
      s.index = lengthToIndex(dist(s.a, s.b), tones.length, null, s.short);
      s.tone = tones[s.index];
    }
  }

  /** Give a string a tone of its own, whatever its length. */
  tune(s, tone) {
    s.tone = tone;
    s.fixed = true;
  }

  /** Swap all strings for ready-made ones: [{ a, b, tone }]. Undo brings the old ones back. */
  load(layout) {
    const before = this.strings;
    this.strings = [];
    for (const { a, b, tone } of layout) {
      const s = this.addString(a, b);
      this.tune(s, tone);
      s.placed = true;
    }
    this.cleared = before.length ? before.map(atRest) : null;
  }

  remove(s) {
    this.cleared = this.strings.map(atRest);
    this.strings = this.strings.filter((x) => x !== s);
    this.emit('remove', { string: s });
  }

  /** The string nearest to a point, within `reach`. */
  stringAt(point, reach) {
    let best = null;
    for (const s of this.strings) {
      const d = nearest(point, s.a, s.b).away;
      if (d < reach && (!best || d < best.d)) best = { s, d };
    }
    return best?.s ?? null;
  }

  addString(a, b, palm = 0) {
    const short = Math.min(MAX_SHORT, SHORT * Math.max(1, palm / USUAL_PALM));
    const index = lengthToIndex(dist(a, b), this.tones.length, null, short);
    const s = {
      id: this.nextId++, a: { ...a }, b: { ...b },
      grips: { a: null, b: null }, // hand ids
      index, tone: this.tones[index], pluckedAt: -Infinity,
      fixed: false, // has a tone of its own, so its length no longer matters
      placed: false, // let go at least once
      doomed: false, // letting go removes it: pulled shut, or over the bin
      short, // up to this length it plays the highest note
      offset: null, // from the dragging hand to each end
    };
    this.strings.push(s);
    this.cleared = null;
    if (this.strings.length > MAX_STRINGS) this.strings.shift();
    return s;
  }

  /** Locking makes the hands let go of whatever they hold. */
  setLocked(locked, t) {
    this.locked = locked;
    this.reaching.clear();
    if (!locked) return;
    for (const s of [...this.strings]) {
      for (const end of ['a', 'b']) {
        if (s.grips[end] === null) continue;
        this.mutedUntil.set(s.grips[end], t + MUTE_AFTER_RELEASE_MS);
        this.#letGo(s, end, t);
      }
    }
  }

  update(hands, t) {
    const clap = this.#clap.update(hands, t);
    if (clap && !this.locked) {
      this.#quietUntil = t + QUIET_AFTER_CLAP_MS;
      this.clear(clap);
    }
    this.#dropLostGrips(hands, t);
    if (!this.locked) this.#updateGrips(hands, t);
    for (const h of hands) h.canDrag = !this.locked && !h.pinching && Boolean(this.#target(h.pinch)?.from);
    for (const h of hands) h.holding = this.strings.some((s) => s.grips.a === h.id || s.grips.b === h.id);
    for (const h of hands) {
      if (t >= this.#quietUntil && h.present && h.lastTip && !h.holding && t >= (this.mutedUntil.get(h.id) ?? 0)) {
        this.sweep(h.lastTip, h.tip, h.dt, t, { hand: h.id, finger: 'index' });
        for (const { from, dt } of h.thumbSwings) this.sweep(from, h.thumb, dt, t, { hand: h.id, finger: 'thumb' });
      }
    }
  }

  /** A fingertip moved p -> q in dt seconds: pluck whatever it crossed, in order. */
  sweep(p, q, dt, t, by = { hand: null, finger: 'pointer' }) {
    const speed = dist(p, q) / dt;
    if (speed < (by.finger === 'thumb' ? MIN_THUMB_FLICK : MIN_FLICK)) return;
    const isThumb = by.finger === 'thumb';
    if (isThumb && t - (this.#thumbPluckedAt.get(by.hand) ?? -Infinity) < THUMB_SWING_MS) return;
    this.strings
      .map((s) => ({ s, hit: crossing(p, q, s.a, s.b) }))
      .filter(({ s, hit }) => {
        const other = s.pluckedBy?.hand === by.hand && s.pluckedBy.finger !== by.finger;
        const during = s.pluckedAt > t - dt * 1000 + 1; // already counted along this very path
        return hit && !during && t - s.pluckedAt > (other ? OTHER_FINGER_MS : REPLUCK_MS);
      })
      .sort((x, y) => x.hit.along - y.hit.along)
      .slice(0, isThumb ? 1 : undefined)
      .forEach(({ s, hit }) => {
        if (isThumb) this.#thumbPluckedAt.set(by.hand, t);
        this.#pluck(s, {
          by, at: hit.at, side: hit.side, speed, t,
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
    this.cleared = this.strings
      .filter((s) => s.placed || (s.grips.a === null && s.grips.b === null)) // not one half-pulled
      .map(atRest);
    this.strings = [];
    this.emit('clear', { at });
  }

  #pluck(s, detail) {
    s.pluckedAt = detail.t;
    s.pluckedBy = detail.by;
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
    if (free.length === 2 && t >= this.#quietUntil && !this.#clap.isRushing(t)) {
      const s = this.addString(free[0].pinch, free[1].pinch, (free[0].palm + free[1].palm) / 2);
      s.grips = { a: free[0].id, b: free[1].id };
      this.emit('pull', { string: s });
    }

    for (const s of this.strings) {
      if (s.grips.a === null && s.grips.b === null) continue;
      for (const end of ['a', 'b']) {
        const h = hands.find((x) => x.id === s.grips[end]);
        const { x, y } = isDragged(s) ? s.offset[end] : { x: 0, y: 0 };
        if (h) s[end] = { x: h.pinch.x + x, y: h.pinch.y + y };
      }
      if (isDragged(s)) {
        const pinch = { x: s.a.x - s.offset.a.x, y: s.a.y - s.offset.a.y };
        s.doomed = this.stage !== null && dist(pinch, binSpot(this.stage)) < BIN_RADIUS;
        continue;
      }
      s.doomed = s.placed && dist(s.a, s.b) < MIN_LENGTH;
      if (s.fixed) continue;
      const index = lengthToIndex(dist(s.a, s.b), this.tones.length, s.index, s.short);
      if (index !== s.index) {
        s.index = index;
        s.tone = this.tones[index];
        this.emit('retune', { string: s, t });
      }
    }
  }

  /** What a pinch at this point would take: an end of a string, or all of it ({ from }). */
  #target(pinch) {
    const found = [];
    for (const s of this.strings) {
      const ends = ['a', 'b'].map((end) => ({ s, end, away: dist(s[end], pinch) }));
      found.push(...ends.filter(({ end, away }) => s.grips[end] === null && away <= GRAB_RADIUS));
      const { at, away } = nearest(pinch, s.a, s.b);
      const nearEnd = Math.min(ends[0].away, ends[1].away) <= Math.min(GRAB_RADIUS, 0.3 * dist(s.a, s.b));
      const free = s.grips.a === null && s.grips.b === null;
      if (free && !nearEnd && at > 0 && at < 1 && away < BODY_RADIUS) found.push({ s, from: { ...pinch }, away });
    }
    return found.sort((x, y) => x.away - y.away)[0] ?? null;
  }

  // Pinch beside an end of a string and stay there: the hand takes that end. Pinch its middle
  // and the hand takes all of it.
  #reach(hand, hands, t) {
    const other = hands.find((h) => h !== hand && h.present && !h.holding);
    if (other && dist(other.pinch, hand.pinch) < PULL_RADIUS) this.reaching.delete(hand.id);
    else if (hand.pinchedAt === t) {
      const target = this.#target(hand.pinch);
      if (target) this.reaching.set(hand.id, target);
      else this.reaching.delete(hand.id);
    }
    const goal = this.reaching.get(hand.id);
    if (!goal) return;
    if (goal.from) {
      const { s, from } = goal;
      const free = this.strings.includes(s) && s.grips.a === null && s.grips.b === null;
      if (!free || dist(from, hand.pinch) > BODY_SLIP) this.reaching.delete(hand.id);
      else if (t - hand.pinchedAt >= GRAB_MS) {
        s.home = { a: s.a, b: s.b };
        s.offset = { a: { x: s.a.x - from.x, y: s.a.y - from.y }, b: { x: s.b.x - from.x, y: s.b.y - from.y } };
        s.grips = { a: hand.id, b: hand.id };
        this.reaching.delete(hand.id);
        this.emit('drag', { string: s });
      }
      return;
    }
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
    const binned = isDragged(s) && s.doomed;
    s.grips = binned ? { a: null, b: null } : { ...s.grips, [end]: null };
    if (s.grips.a !== null || s.grips.b !== null) return;
    if (s.doomed || dist(s.a, s.b) < MIN_LENGTH) {
      if (s.placed) { // undo puts it back where it was before the hand took it
        this.cleared = this.strings.map((x) => ({ ...atRest(x), ...(x === s ? s.home : {}) }));
        this.setTones(this.tones);
      }
      this.strings = this.strings.filter((x) => x !== s);
      this.emit('remove', { string: s, binned });
      return;
    }
    s.placed = true;
    this.emit('release', { string: s, t });
  }
}
