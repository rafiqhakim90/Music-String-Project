// Spots a clap: both hands rush at each other and meet. Distances are in palm sizes.
//
// Bringing the hands close to pull a string must not count. In recorded play, two hands
// approaching together never closed faster than 7.5 palms/s and never came within 1.6 palms.

const WINDOW_MS = 400;
const RUSH = 6.5; // palms per second, both hands together
const HARD_RUSH = 8; // when only one hand is still visible, ask for more speed
const EACH_HAND = 1.2; // one hand flicking towards a still one is a pluck, not a clap
const TOUCHING = 1.35;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export class ClapDetector {
  #samples = [];
  #rush = null; // { t, speed, x, y, palm }: the latest fast approach

  /** True while the hands are flying together, so a blurred "pinch" is not trusted. */
  isRushing(t) {
    return this.#rush !== null && this.#rush.speed >= HARD_RUSH && t - this.#rush.t < WINDOW_MS;
  }

  /** Returns { x, y } on the frame the hands meet, otherwise null. */
  update(hands, t) {
    const seen = hands.filter((h) => h.present);
    if (this.#rush && t - this.#rush.t > WINDOW_MS) this.#rush = null;
    if (seen.length === 2) this.#track(seen, t);

    const rush = this.#rush;
    if (!rush) return null;
    const met = seen.length === 2
      ? dist(seen[0].centre, seen[1].centre) / rush.palm < TOUCHING
      // Hands pressed together often look like one hand to the model.
      : seen.length === 1 && !seen[0].holding && rush.speed >= HARD_RUSH
        && dist(seen[0].centre, rush) / rush.palm < TOUCHING;
    if (!met) return null;
    this.#rush = null;
    this.#samples = [];
    return { x: rush.x, y: rush.y };
  }

  #track(seen, t) {
    const [a, b] = [...seen].sort((p, q) => p.id - q.id);
    const palm = (a.palm + b.palm) / 2;
    const now = { t, ids: `${a.id},${b.id}`, a: a.centre, b: b.centre, gap: dist(a.centre, b.centre) };
    this.#samples = this.#samples.filter((s) => t - s.t <= WINDOW_MS && s.ids === now.ids);
    for (const s of this.#samples) {
      const seconds = (t - s.t) / 1000;
      if (seconds < 0.06 || s.gap === 0) continue; // two frames at least
      const ux = (s.b.x - s.a.x) / s.gap, uy = (s.b.y - s.a.y) / s.gap;
      const speedA = ((now.a.x - s.a.x) * ux + (now.a.y - s.a.y) * uy) / palm / seconds;
      const speedB = -((now.b.x - s.b.x) * ux + (now.b.y - s.b.y) * uy) / palm / seconds;
      const speed = (s.gap - now.gap) / palm / seconds;
      if (speed < RUSH || (s.gap - now.gap) / palm < 1 || Math.min(speedA, speedB) < EACH_HAND) continue;
      this.#rush = {
        t, palm, speed: Math.max(speed, this.#rush?.speed ?? 0),
        x: (now.a.x + now.b.x) / 2, y: (now.a.y + now.b.y) / 2,
      };
    }
    this.#samples.push(now);
  }
}
