// Turns raw hand landmarks into steady, identified hands with a pinch state and a fingertip path.
// Coordinates are mirrored and in ref units (see scales.js).

const PINCH_ON = 0.25; // thumb-index gap / palm size. Measured: pinched 0.08-0.22, open 0.4+
const PINCH_OFF = 0.34;
const THUMB_OWN_MOTION = 1.2; // times the palm's motion. Measured: 3 and up in thumb plucks
const THUMB_CLOSING = 0.42; // thumb to index, in palm sizes
const LOST_MS = 250; // a fast flick blurs the hand for a few frames; keep it alive that long
const LOST_HOLDING_MS = 600; // longer while it holds a string at the edge of the frame
const MAX_JUMP = 0.6;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** One Euro filter: smooths a still hand, lets a fast one through. */
class OneEuro {
  constructor(value) {
    this.value = value;
    this.speed = 0;
  }
  next(raw, dt) {
    const alpha = (cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.speed += alpha(1.5) * ((raw - this.value) / dt - this.speed);
    this.value += alpha(2.5 + 14 * Math.abs(this.speed)) * (raw - this.value);
    return this.value;
  }
}

function measure(points) {
  const palm = Math.max(dist(points[0], points[9]), 1.2 * dist(points[5], points[17]), 0.02);
  return { palm, gap: dist(points[4], points[8]) / palm, centre: mid(points[0], points[9]) };
}

export class HandTracker {
  hands = [];
  #nextId = 1;

  /** `detected`: one array of 21 {x, y} per hand. `t`: ms. Returns the live hands. */
  update(detected, t) {
    const found = this.#dedupe(detected.map((points) => ({ points, ...measure(points) })));
    const pairs = this.#match(found);

    for (const hand of this.hands) hand.present = false;
    found.forEach((seen, i) => {
      const hand = pairs.get(i);
      if (hand) this.#advance(hand, seen, t);
      else this.hands.push(this.#create(seen, t));
    });
    this.hands = this.hands.filter(
      (h) => t - h.seenAt <= (h.holding ? LOST_HOLDING_MS : LOST_MS),
    );
    return this.hands;
  }

  // The model sometimes reports one hand twice.
  #dedupe(found) {
    if (found.length < 2) return found;
    const [a, b] = found;
    const same = dist(a.centre, b.centre) < 0.3 * a.palm && dist(a.points[8], b.points[8]) < 0.3 * a.palm;
    return same ? [a] : found;
  }

  // Match by position, not by left/right: the model swaps those labels when hands cross.
  #match(found) {
    const options = [];
    found.forEach((f, i) => {
      for (const hand of this.hands) {
        const d = dist(f.centre, hand.centre);
        if (d < MAX_JUMP) options.push({ i, hand, d });
      }
    });
    options.sort((a, b) => a.d - b.d);
    const pairs = new Map();
    const used = new Set();
    for (const { i, hand } of options) {
      if (pairs.has(i) || used.has(hand)) continue;
      pairs.set(i, hand);
      used.add(hand);
    }
    return pairs;
  }

  #create(seen, t) {
    const pinching = seen.gap < PINCH_ON;
    return {
      id: this.#nextId++,
      present: true,
      holding: false, // set by Instrument
      seenAt: t,
      dt: 0,
      filters: seen.points.map((p) => [new OneEuro(p.x), new OneEuro(p.y)]),
      points: seen.points,
      palm: seen.palm,
      gap: seen.gap,
      centre: seen.centre,
      pinching,
      pinchedAt: t,
      openFrames: 0,
      pinch: mid(seen.points[4], seen.points[8]),
      tip: seen.points[8],
      lastTip: null,
      thumb: seen.points[4],
      thumbTrail: [], // where the thumb was in the last two frames
      thumbSwings: [], // { from, dt }: paths to `thumb` that count as plucking
    };
  }

  #advance(hand, seen, t) {
    const dt = Math.max(0.004, (t - hand.seenAt) / 1000);
    hand.points = seen.points.map((p, i) => ({
      x: hand.filters[i][0].next(p.x, dt),
      y: hand.filters[i][1].next(p.y, dt),
    }));
    hand.palm = seen.palm;
    hand.gap = seen.gap;
    hand.centre = seen.centre;
    hand.present = true;
    hand.seenAt = t;
    hand.dt = dt;
    hand.lastTip = hand.tip;
    hand.tip = hand.points[8];
    this.#followThumb(hand, t);

    // Close at once, open only after two frames: one bad frame must not drop a string.
    if (seen.gap < PINCH_ON) {
      if (!hand.pinching) hand.pinchedAt = t;
      hand.pinching = true;
      hand.openFrames = 0;
    } else if (hand.pinching) {
      hand.openFrames = seen.gap > PINCH_OFF ? hand.openFrames + 1 : 0;
      if (hand.openFrames >= 2) hand.pinching = false;
    }
    // Opening fingers drift apart, so the grip point freezes as soon as they part.
    if (!hand.pinching || seen.gap < PINCH_OFF) hand.pinch = mid(hand.points[4], hand.points[8]);
  }

  // A thumb pluck: the thumb swings, either way, while the palm stays put. Closing onto the
  // index finger is a pinch on its way, not a pluck.
  // A fast swing blurs and one frame can land far off, so also look past it, two frames back.
  #followThumb(hand, t) {
    const now = { at: hand.points[4], centre: hand.centre, spread: dist(hand.points[4], hand.tip), t };
    hand.thumb = now.at;
    hand.thumbSwings = hand.thumbTrail.filter((was) => {
      const palm = { x: now.centre.x - was.centre.x, y: now.centre.y - was.centre.y };
      const own = Math.hypot(now.at.x - was.at.x - palm.x, now.at.y - was.at.y - palm.y);
      const closing = now.spread < was.spread && now.spread < THUMB_CLOSING * hand.palm;
      return !closing && own > THUMB_OWN_MOTION * Math.hypot(palm.x, palm.y);
    }).map((was) => ({ from: was.at, dt: (t - was.t) / 1000 }));
    hand.thumbTrail = [now, ...hand.thumbTrail].slice(0, 2);
  }
}
