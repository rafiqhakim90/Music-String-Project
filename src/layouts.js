// Ready-made strings, laid out for two hands: one column each side of the face, with room at
// the edges for the hands so the thumbs reach in.

import { chordTone, noteNames, noteTone, SCALES } from './scales.js';

const SHARP = noteNames(4, 'major');
const notes = (list, names) => list.map((midi) => noteTone(midi, names));

// Each returns [left column, right column], top to bottom.
export const LAYOUTS = {
  runaway: { label: 'Runaway intro', build: () => [notes([88, 87, 85, 81], SHARP), notes([76, 75, 73, 80], SHARP)] },
  eight: {
    label: '8 notes',
    build: (key, scale) => {
      const { steps } = SCALES[scale];
      const up = Array.from({ length: 8 }, (_, i) => 60 + key + steps[i % steps.length] + 12 * Math.floor(i / steps.length));
      return [notes(up.slice(0, 4).reverse(), noteNames(key, scale)), notes(up.slice(4).reverse(), noteNames(key, scale))];
    },
  },
  pop: {
    label: '4 pop chords',
    build: (key, scale) => {
      // The same four chords in both: C G Am F, or for a minor key Am F C G.
      const minor = SCALES[scale].parent[2] === 3;
      const degrees = minor ? [[0, 'minor'], [8, 'major'], [3, 'major'], [10, 'major']] : [[0, 'major'], [7, 'major'], [9, 'minor'], [5, 'major']];
      const tones = degrees.map(([step, type]) => chordTone((key + step) % 12, type, noteNames(key, scale)));
      return [tones.slice(0, 2), tones.slice(2)];
    },
  },
};

/** Returns [{ a, b, tone }] for a stage of `w` by `h` ref units. */
export function layStrings(id, key, scale, w, h) {
  return LAYOUTS[id].build(key, scale).flatMap((column, right) => column.map((tone, i) => {
    const y = h * (0.44 + (i - (column.length - 1) / 2) * (column.length > 2 ? 0.16 : 0.3));
    const [outer, inner] = [w * 0.19, w * 0.44];
    return right
      ? { a: { x: w - inner, y }, b: { x: w - outer, y }, tone }
      : { a: { x: outer, y }, b: { x: inner, y }, tone };
  }));
}
