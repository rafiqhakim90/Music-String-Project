// String length -> note. Lengths are in "ref units": 1 = the short side of the camera frame.

const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export const SCALES = {
  minorPent: { label: 'Pentatonik minor (G)', root: 7, steps: [0, 3, 5, 7, 10] },
  hirajoshi: { label: 'Hirajoshi (C)', root: 0, steps: [0, 2, 3, 7, 8] },
  majorPent: { label: 'Pentatonik major (C)', root: 0, steps: [0, 2, 4, 7, 9] },
  major: { label: 'Major (C)', root: 0, steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Minor (A)', root: 9, steps: [0, 2, 3, 5, 7, 8, 10] },
};

const LOW = 50; // D3
const HIGH = 86; // D6
const SHORT = 0.06; // this length or less plays the highest note
const LONG = 0.75; // this length or more plays the lowest

export const noteName = (midi) => NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
export const noteHz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** Every playable MIDI note of a scale, low to high. */
export function scaleNotes(key) {
  const { root, steps } = SCALES[key];
  const notes = [];
  for (let m = LOW; m <= HIGH; m++) if (steps.includes((m - root + 120) % 12)) notes.push(m);
  return notes;
}

/**
 * Longer string = lower note. `current` is the index the string already plays: it only
 * changes once the length is clearly inside another step, so a shaky hand holds one note.
 */
export function lengthToIndex(length, count, current = null) {
  const t = Math.min(1, Math.max(0, (length - SHORT) / (LONG - SHORT))) ** 0.6;
  const pos = (1 - t) * (count - 1);
  if (current !== null && current < count && Math.abs(pos - current) < 0.65) return current;
  return Math.round(pos);
}
