// String length -> note. Lengths are in "ref units": 1 = the short side of the camera frame.

const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

// `parent` is the seven-note scale that chords are built from.
export const SCALES = {
  minorPent: { label: 'Minor pentatonic (G)', root: 7, steps: [0, 3, 5, 7, 10], parent: MINOR },
  hirajoshi: { label: 'Hirajoshi (C)', root: 0, steps: [0, 2, 3, 7, 8], parent: MINOR },
  majorPent: { label: 'Major pentatonic (C)', root: 0, steps: [0, 2, 4, 7, 9], parent: MAJOR },
  major: { label: 'Major (C)', root: 0, steps: MAJOR, parent: MAJOR },
  minor: { label: 'Minor (A)', root: 9, steps: MINOR, parent: MINOR },
};

export const MODES = { nota: { label: 'Notes (melody)' }, chord: { label: 'Chords (backing)' } };

const LOW = 50; // D3
const HIGH = 86; // D6
const LOW_CHORD = 43; // G2, the lowest chord root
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
 * What each string length can play, low to high: { name, notes, heat }.
 * `notes` are the MIDI notes that sound together; `heat` (0..1) sets the colour.
 */
export function scaleTones(key, mode) {
  if (mode !== 'chord') {
    return scaleNotes(key).map((m) => ({ name: noteName(m), notes: [m], heat: (m - LOW) / (HIGH - LOW) }));
  }
  const { root, parent } = SCALES[key];
  const home = LOW_CHORD + ((root - LOW_CHORD + 120) % 12); // the longest string plays the home chord
  const chords = parent.map((step, i) => {
    const above = (n) => parent[(i + n) % 7] + (i + n >= 7 ? 12 : 0) - step;
    return { root: home + step, third: above(2), fifth: above(4) };
  }).filter((c) => c.fifth === 7); // leave out the diminished chord: it sounds like a mistake
  return chords.map(({ root: r, third, fifth }, i) => ({
    name: NAMES[r % 12] + (third === 3 ? 'm' : ''),
    notes: [r, r + fifth, r + 12, r + 12 + third, r + 12 + fifth], // spread like a guitar
    heat: i / (chords.length - 1),
  }));
}

/**
 * Longer string = lower tone. `current` is the index the string already plays: it only
 * changes once the length is clearly inside another step, so a shaky hand holds one note.
 */
export function lengthToIndex(length, count, current = null) {
  const span = Math.min(1, Math.max(0, (length - SHORT) / (LONG - SHORT)));
  // Many notes: finer steps for short strings, like frets. A few chords: equal steps, so
  // each one is easy to hit and even the shortest is long enough to pluck.
  const pos = count > 8 ? (1 - span ** 0.6) * (count - 1) : (1 - span) * count - 0.5;
  if (current !== null && current < count && Math.abs(pos - current) < 0.65) return current;
  return Math.min(count - 1, Math.max(0, Math.round(pos)));
}
