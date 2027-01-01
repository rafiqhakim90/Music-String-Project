// What a string can play. A tone is { name, notes, heat }: `notes` are the MIDI notes that
// sound together and `heat` (0..1) sets the colour.

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

// `parent` is the seven-note scale that chords are built from.
export const SCALES = {
  major: { label: 'Major', steps: MAJOR, parent: MAJOR },
  minor: { label: 'Minor', steps: MINOR, parent: MINOR },
  majorPent: { label: 'Major pentatonic', steps: [0, 2, 4, 7, 9], parent: MAJOR },
  minorPent: { label: 'Minor pentatonic', steps: [0, 3, 5, 7, 10], parent: MINOR },
  hirajoshi: { label: 'Hirajoshi', steps: [0, 2, 3, 7, 8], parent: MINOR },
  // One song: only its own notes, in its own key.
  runaway: { label: 'Runaway notes only', steps: MAJOR, parent: MAJOR, key: 4, only: [73, 75, 76, 80, 81, 85, 87, 88] },
  chromatic: { label: 'All 12 notes', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], parent: MAJOR },
};

export const MODES = { nota: { label: 'Notes (melody)' }, chord: { label: 'Chords (backing)' } };

export const CHORDS = {
  major: { label: 'Major', suffix: '', steps: [0, 4, 7] },
  minor: { label: 'Minor', suffix: 'm', steps: [0, 3, 7] },
  seven: { label: '7', suffix: '7', steps: [0, 4, 7, 10] },
  maj7: { label: 'maj7', suffix: 'maj7', steps: [0, 4, 7, 11] },
  min7: { label: 'm7', suffix: 'm7', steps: [0, 3, 7, 10] },
  sus2: { label: 'sus2', suffix: 'sus2', steps: [0, 2, 7] },
  sus4: { label: 'sus4', suffix: 'sus4', steps: [0, 5, 7] },
  add9: { label: 'add9', suffix: 'add9', steps: [0, 4, 7, 14] },
  six: { label: '6', suffix: '6', steps: [0, 4, 7, 9] },
  dim: { label: 'dim', suffix: 'dim', steps: [0, 3, 6] },
  aug: { label: 'aug', suffix: 'aug', steps: [0, 4, 8] },
  power: { label: '5 (power)', suffix: '5', steps: [0, 7] },
};

const LOW = 50; // D3
const HIGH = 88; // E6
// Fewer notes to choose from, so each gets a wider span of lengths.
export const RANGES = {
  wide: { label: 'Wide (D3 to E6)', low: LOW, high: HIGH },
  low: { label: 'Low (C3 to E4)', low: 48, high: 64 },
  middle: { label: 'Middle (C4 to E5)', low: 60, high: 76 },
  high: { label: 'High (C5 to E6)', low: 72, high: 88 },
};

const LOW_CHORD = 43; // G2, the lowest chord root
export const SHORT = 0.12; // this length or less plays the highest note; well clear of MIN_LENGTH in instrument.js
const LONG = 0.75; // this length or more plays the lowest

export const noteHz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** Note names as musicians write them in this key: D# in E major, Eb in G minor. */
export function noteNames(key, scale) {
  if (scale === 'chromatic') return SHARPS;
  const relativeMajor = SCALES[scale].parent === MINOR ? (key + 3) % 12 : key;
  return [1, 3, 5, 8, 10].includes(relativeMajor) ? FLATS : SHARPS;
}

export const noteTone = (midi, names) => ({
  name: names[midi % 12] + (Math.floor(midi / 12) - 1),
  notes: [midi],
  heat: Math.min(1, Math.max(0, (midi - LOW) / (HIGH - LOW))),
});

/** `root` is 0..11. The notes are spread like a guitar: low root and fifth, then the chord. */
export function chordTone(root, type, names) {
  const { suffix, steps } = CHORDS[type];
  const low = LOW_CHORD + ((root - LOW_CHORD + 120) % 12);
  return {
    name: names[root] + suffix,
    notes: [low, low + steps.find((s) => s >= 6 && s <= 8), ...steps.map((s) => low + 12 + s)],
    heat: (low - LOW_CHORD) / 11,
  };
}

/** The tones a string can have by its length, low to high. */
export function scaleTones(key, scale, mode, range = 'wide') {
  const names = noteNames(key, scale);
  const { steps, parent } = SCALES[scale];
  if (mode !== 'chord') {
    const tones = [];
    if (SCALES[scale].only) return SCALES[scale].only.map((m) => noteTone(m, names));
    const { low, high } = RANGES[range];
    for (let m = low; m <= high; m++) if (steps.includes((m - key + 120) % 12)) tones.push(noteTone(m, names));
    return tones;
  }
  // The longest string plays the home chord. The diminished chord is left out: strummed by
  // accident it sounds like a mistake. Any chord can still be picked by tapping a string.
  return parent.flatMap((step, i) => {
    const above = (n) => parent[(i + n) % 7] + (i + n >= 7 ? 12 : 0) - step;
    if (above(4) !== 7) return [];
    return [chordTone((key + step) % 12, above(2) === 3 ? 'minor' : 'major', names)];
  }).map((tone, i, all) => ({ ...tone, heat: i / (all.length - 1) }));
}

/**
 * Longer string = lower tone. `current` is the index the string already plays: it only
 * changes once the length is clearly inside another step, so a shaky hand holds one note.
 * `short` is the length that still plays the highest note.
 */
export function lengthToIndex(length, count, current = null, short = SHORT) {
  const span = Math.min(1, Math.max(0, (length - short) / (LONG - short)));
  const pos = (1 - span) * count - 0.5; // equal steps, so the highest is as easy to hit as the lowest
  if (current !== null && current < count && Math.abs(pos - current) < 0.65) return current;
  return Math.min(count - 1, Math.max(0, Math.round(pos)));
}
