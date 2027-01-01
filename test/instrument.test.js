import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderNote, SOUNDS } from '../src/audio.js';
import { HandTracker } from '../src/hands.js';
import { binSpot, crossing, Instrument } from '../src/instrument.js';
import { LAYOUTS, layStrings } from '../src/layouts.js';
import { CHORDS, chordTone, lengthToIndex, noteHz, noteNames, noteTone, RANGES, SCALES, scaleTones } from '../src/scales.js';

const FRAME = 1000 / 30;

/** A crude hand of palm size 0.17 whose thumb and index meet (or not) around x, y. */
function hand(x, y, pinched, side = 1) {
  const points = Array.from({ length: 21 }, () => ({ x: x + side * 0.12, y: y + 0.1 }));
  points[0] = { x: x + side * 0.16, y: y + 0.2 };
  points[9] = { x: x + side * 0.12, y: y + 0.035 };
  const half = pinched ? 0.008 : 0.06;
  points[4] = { x, y: y + half };
  points[8] = { x, y: y - half };
  return points;
}

function rig() {
  const events = [];
  const tracker = new HandTracker();
  const instrument = new Instrument(scaleTones(7, 'minorPent', 'nota'), (type, e) => events.push({ type, ...e }));
  let t = 0;
  const step = (hands, frames = 1) => {
    for (let i = 0; i < frames; i++) instrument.update(tracker.update(hands, (t += FRAME)), t);
  };
  const types = () => events.map((e) => e.type);
  /** Pull a vertical string at x from y0 to y1, then let go. */
  const pull = (x, y0, y1) => {
    const m = (y0 + y1) / 2;
    step([hand(x, m - 0.03, false, -1), hand(x, m + 0.03, false)], 3);
    for (let i = 0; i <= 12; i++) {
      const k = i / 12;
      step([hand(x, m - 0.03 + (y0 - m + 0.03) * k, true, -1), hand(x, m + 0.03 + (y1 - m - 0.03) * k, true)]);
    }
    step([hand(x, y0, true, -1), hand(x, y1, true)], 6);
    step([hand(x, y0, false, -1), hand(x, y1, false)], 4);
    step([], 30);
  };
  return { events, types, instrument, step, pull };
}

test('longer strings play lower notes', () => {
  for (const key of Object.keys(SCALES)) {
    const n = scaleTones(0, key, 'nota').length;
    assert.equal(lengthToIndex(0, n), n - 1);
    assert.equal(lengthToIndex(2, n), 0);
    let last = n;
    for (let l = 0; l < 1; l += 0.01) {
      const i = lengthToIndex(l, n);
      assert.ok(i <= last);
      last = i;
    }
  }
});

test('a shaky length keeps its note', () => {
  const seen = new Set();
  let index = null;
  for (let i = 0; i < 40; i++) {
    index = lengthToIndex(0.3 + (i % 2 ? 0.004 : -0.004), 16, index);
    seen.add(index);
  }
  assert.equal(seen.size, 1);
});

test('crossing finds the hit point and ignores misses', () => {
  const hit = crossing({ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0.25, y: 0 }, { x: 0.25, y: 1 });
  assert.equal(hit.along, 0.25);
  assert.equal(hit.at, 0.5);
  assert.equal(crossing({ x: 0, y: 2 }, { x: 1, y: 2 }, { x: 0.5, y: 0 }, { x: 0.5, y: 1 }), null);
});

test('two pinches pull a string; letting go leaves it there', () => {
  const { instrument, pull, types } = rig();
  pull(0.5, 0.2, 0.7);
  assert.equal(instrument.strings.length, 1);
  const [s] = instrument.strings;
  assert.ok(Math.abs(Math.hypot(s.a.x - s.b.x, s.a.y - s.b.y) - 0.5) < 0.05);
  assert.deepEqual([s.grips.a, s.grips.b], [null, null]);
  assert.equal(types().filter((x) => x === 'release').length, 1);
  assert.ok(!types().includes('pluck'));
});

test('a flick plucks every string it crosses once, in order', () => {
  const { instrument, events, step, pull } = rig();
  pull(0.4, 0.2, 0.7);
  pull(0.6, 0.2, 0.6);
  events.length = 0;
  for (let x = 0.2; x <= 0.85; x += 0.08) step([hand(x, 0.45, false)]);
  const plucks = events.filter((e) => e.type === 'pluck');
  assert.deepEqual(plucks.map((e) => e.string.id), instrument.strings.map((s) => s.id));
});

test('a finger resting on a string is silent', () => {
  const { events, step, pull } = rig();
  pull(0.5, 0.2, 0.7);
  events.length = 0;
  for (let i = 0; i < 40; i++) step([hand(0.5 + (i % 2 ? 0.003 : -0.003), 0.45, false)]);
  assert.equal(events.length, 0);
});

test('pinching an end and moving it retunes the string', () => {
  const { instrument, events, step, pull } = rig();
  pull(0.5, 0.2, 0.7);
  const before = instrument.strings[0].tone.notes[0];
  events.length = 0;
  step([hand(0.5, 0.7, false)], 3);
  step([hand(0.5, 0.7, true)], 8);
  for (let y = 0.7; y > 0.4; y -= 0.02) step([hand(0.5, y, true)]);
  step([hand(0.5, 0.4, false)], 4);
  assert.equal(instrument.strings.length, 1);
  assert.ok(instrument.strings[0].tone.notes[0] > before);
  assert.ok(events.some((e) => e.type === 'grab'));
});

test('dragging one end onto the other removes that string only', () => {
  const { instrument, step, pull, types } = rig();
  pull(0.3, 0.2, 0.7);
  pull(0.8, 0.2, 0.6);
  step([hand(0.3, 0.7, true)], 8);
  for (let y = 0.7; y > 0.23; y -= 0.02) step([hand(0.3, y, true)]);
  step([hand(0.3, 0.22, true)], 6);
  assert.equal(instrument.strings[0].doomed, true, 'warns before it goes');
  step([hand(0.3, 0.22, false)], 4);
  assert.deepEqual(instrument.strings.map((s) => s.a.x > 0.6), [true]);
  assert.ok(types().includes('remove'));
  instrument.undo();
  assert.equal(instrument.strings.length, 2);
  const [back] = instrument.strings;
  assert.ok(Math.hypot(back.a.x - back.b.x, back.a.y - back.b.y) > 0.4, 'undo restores its length');
});

test('chords belong to the key and are named correctly', () => {
  const names = (key, scale) => scaleTones(key, scale, 'chord').map((c) => c.name);
  assert.deepEqual(names(0, 'major'), ['C', 'Dm', 'Em', 'F', 'G', 'Am']);
  assert.deepEqual(names(7, 'minorPent'), ['Gm', 'Bb', 'Cm', 'Dm', 'Eb', 'F']);
  assert.deepEqual(names(9, 'minor'), ['Am', 'C', 'Dm', 'Em', 'F', 'G']);
  const am = scaleTones(0, 'major', 'chord').at(-1).notes;
  assert.deepEqual([...new Set(am.map((m) => m % 12))].sort((a, b) => a - b), [0, 4, 9]);
});

test('notes are spelled for the key', () => {
  const names = (key, scale) => new Set(scaleTones(key, scale, 'nota').map((t) => t.name.slice(0, -1)));
  assert.deepEqual(names(4, 'major'), new Set(['D#', 'E', 'F#', 'G#', 'A', 'B', 'C#']));
  assert.deepEqual(names(7, 'minorPent'), new Set(['D', 'F', 'G', 'Bb', 'C']));
});

test('every chord of every type has the right notes', () => {
  for (const [type, { steps }] of Object.entries(CHORDS)) {
    for (let root = 0; root < 12; root++) {
      const { notes } = chordTone(root, type, noteNames(0, 'major'));
      const classes = (list) => [...new Set(list.map((n) => n % 12))].sort((a, b) => a - b);
      assert.deepEqual(classes(notes), classes(steps.map((s) => root + s)), `${root} ${type}`);
      assert.equal(notes[0] % 12, root);
    }
  }
});

test('ready-made strings fit the stage and keep their tone', () => {
  for (const id of Object.keys(LAYOUTS)) {
    for (const [w, h] of [[1.78, 1], [1, 1.33], [1, 1.78]]) {
      for (const { a, b, tone } of layStrings(id, 0, 'major', w, h)) {
        for (const p of [a, b]) assert.ok(p.x > 0.1 && p.x < w - 0.1 && p.y > 0.1 && p.y < h - 0.1);
        assert.ok(tone.notes.length > 0);
      }
    }
  }
  const { instrument, pull } = rig();
  pull(0.5, 0.2, 0.7);
  instrument.load(layStrings('runaway', 0, 'major', 1.78, 1));
  instrument.setTones(scaleTones(0, 'major', 'chord'));
  assert.deepEqual(instrument.strings.map((s) => s.tone.name), ['E6', 'D#6', 'C#6', 'A5', 'E5', 'D#5', 'C#5', 'G#5']);
  instrument.undo();
  assert.equal(instrument.strings.length, 1);
});

test('the thumb plucks both ways, but only when it moves by itself', () => {
  const { instrument, events, step } = rig();
  instrument.load([{ a: { x: 0.4, y: 0.5 }, b: { x: 0.9, y: 0.5 }, tone: noteTone(60, noteNames(0, 'major')) }]);
  const thumbAt = (y, shift = 0) => {
    const points = hand(0.5, 0.35 + shift, false);
    points[4] = { x: 0.6, y: y + shift };
    return points;
  };
  const plucks = () => events.filter((e) => e.type === 'pluck').length;
  step([thumbAt(0.42)], 8);
  for (const y of [0.46, 0.53, 0.58, 0.6]) step([thumbAt(y)]);
  assert.equal(plucks(), 1);
  assert.equal(events.at(-1).by.finger, 'thumb');
  step([thumbAt(0.6)], 15);
  for (const y of [0.56, 0.5, 0.45, 0.42]) step([thumbAt(y)]);
  step([thumbAt(0.42)], 15);
  assert.equal(plucks(), 2, 'and back up');
  for (let d = 0; d <= 0.12; d += 0.03) step([thumbAt(0.42, d)]);
  assert.equal(plucks(), 2, 'the whole hand moving down is not a thumb pluck');
});

test('every note in every scale can be pulled, clear of the length that removes a string', () => {
  for (const scale of Object.keys(SCALES)) {
    for (const range of Object.keys(RANGES)) {
      const tones = scaleTones(4, scale, 'nota', range);
      const room = Array(tones.length).fill(0);
      for (let l = 0.09; l < 0.8; l += 0.001) room[lengthToIndex(l, tones.length)] += 0.001;
      const least = Math.min(...room);
      assert.ok(least > (range === 'wide' ? 0.014 : 0.035), `${scale} ${range}: ${least.toFixed(3)}`);
    }
  }
  const runaway = ['C#5', 'D#5', 'E5', 'G#5', 'A5', 'C#6', 'D#6', 'E6'];
  const names = scaleTones(4, 'major', 'nota', 'high').map((t) => t.name);
  for (const name of runaway) assert.ok(names.includes(name), name);
});

test('the highest note of the Runaway intro can be pulled by hand', () => {
  const { instrument, pull } = rig();
  instrument.setTones(scaleTones(4, 'major', 'nota', 'high'));
  pull(0.5, 0.4, 0.55);
  assert.deepEqual(instrument.strings.map((s) => s.tone.name), ['E6']);
  assert.equal(instrument.strings[0].doomed, false);
});

test('the Runaway scale has just its eight notes, each with plenty of room', () => {
  const tones = scaleTones(0, 'runaway', 'nota', 'low');
  assert.deepEqual(tones.map((t) => t.name), ['C#5', 'D#5', 'E5', 'G#5', 'A5', 'C#6', 'D#6', 'E6']);
  const room = Array(8).fill(0);
  for (let l = 0.09; l < 0.8; l += 0.001) room[lengthToIndex(l, 8)] += 0.001;
  assert.ok(Math.min(...room) > 0.07);
});

test('hands close to the camera get more room for the highest note', () => {
  const far = new Instrument(scaleTones(0, 'runaway', 'nota'));
  assert.notEqual(far.addString({ x: 0, y: 0 }, { x: 0.26, y: 0 }, 0.17).tone.name, 'E6');
  const near = far.addString({ x: 0, y: 0 }, { x: 0.26, y: 0 }, 0.35);
  assert.equal(near.tone.name, 'E6');
  far.setTones(scaleTones(0, 'runaway', 'nota'));
  assert.equal(near.tone.name, 'E6', 'and keeps it');
});

test('every chord has a comfortable range of lengths', () => {
  const count = scaleTones(0, 'major', 'chord').length;
  const lengths = Array(count).fill(0);
  for (let l = 0.07; l < 0.8; l += 0.001) lengths[lengthToIndex(l, count)] += 0.001;
  for (const range of lengths) assert.ok(range > 0.09, `only ${range.toFixed(3)}`);
});

test('switching to chords retunes the strings already there', () => {
  const { instrument, pull } = rig();
  pull(0.5, 0.1, 0.9);
  instrument.clear();
  instrument.setTones(scaleTones(0, 'major', 'chord'));
  instrument.undo();
  assert.equal(instrument.strings[0].tone.name, 'C');
});

test('a string survives one bad frame and a short tracking loss', () => {
  const { instrument, step, types } = rig();
  const both = (a, b) => [hand(0.5, 0.2, a, -1), hand(0.5, 0.7, b)];
  step(both(true, true), 5);
  step(both(false, true));
  step(both(true, true), 3);
  step([hand(0.5, 0.2, true, -1)], 10);
  step(both(true, true), 3);
  assert.equal(instrument.strings.length, 1);
  assert.ok(!types().includes('release'));
});

/** Both palms from `from` apart (each side of x = 0.7) to `to`, over `frames` frames. */
function approach(step, from, to, frames, pinched = false) {
  for (let i = 1; i <= frames; i++) {
    const half = from + ((to - from) * i) / frames;
    step([hand(0.7 - half + 0.12, 0.8, pinched, -1), hand(0.7 + half - 0.12, 0.8, pinched)]);
  }
}
const apart = (half) => [hand(0.7 - half + 0.12, 0.8, false, -1), hand(0.7 + half - 0.12, 0.8, false)];

test('a clap clears everything, and undo brings it back', () => {
  for (const frames of [4, 7]) {
    const { instrument, step, pull, types } = rig();
    pull(0.2, 0.2, 0.7);
    pull(1.3, 0.2, 0.6);
    step(apart(0.4), 5);
    approach(step, 0.4, 0.06, frames);
    assert.equal(instrument.strings.length, 0, `${frames} frames`);
    assert.ok(types().includes('clear'));
    approach(step, 0.06, 0.4, 5);
    assert.equal(instrument.strings.length, 0);
    instrument.undo();
    assert.equal(instrument.strings.length, 2);
  }
});

test('a clap still counts when the hands blur and come back as one', () => {
  const { instrument, step, pull } = rig();
  pull(0.2, 0.2, 0.7);
  step(apart(0.4), 5);
  approach(step, 0.4, 0.2, 3);
  step([], 3);
  assert.equal(instrument.strings.length, 1, 'not before they are seen to meet');
  step([hand(0.7 - 0.12, 0.8, false)], 2);
  assert.equal(instrument.strings.length, 0);
});

test('hands that drift together, rest there or pull a string clear nothing', () => {
  const { instrument, step, pull, types } = rig();
  pull(0.2, 0.2, 0.7);
  step(apart(0.4), 5);
  approach(step, 0.4, 0.08, 24);
  step(apart(0.08), 60);
  step([hand(0.7 - 0.12, 0.8, false)], 5);
  approach(step, 0.08, 0.4, 10);
  approach(step, 0.4, 0.2, 5); // quick, but only close enough to pinch
  step(apart(0.2), 20);
  assert.ok(!types().includes('clear'));
  assert.equal(instrument.strings.length, 1);
});

test('one hand flicking at a still one is not a clap', () => {
  const { instrument, step, pull, types } = rig();
  pull(0.2, 0.2, 0.7);
  const still = hand(0.7, 0.8, false);
  step([hand(0.2, 0.8, false, -1), still], 5);
  for (const x of [0.32, 0.44, 0.56, 0.68, 0.8, 0.9]) step([hand(x, 0.8, false, -1), still]);
  assert.ok(!types().includes('clear'));
  assert.equal(instrument.strings.length, 1);
});

test('rendered notes are in tune', () => {
  const rate = 48000;
  for (const kind of Object.keys(SOUNDS)) {
    for (const midi of [43, 50, 62, 74, 86]) {
      const x = renderNote(midi, kind, rate).subarray(4800, 4800 + 24000);
      // Strongest correlation near the expected period, then parabolic interpolation.
      const period = rate / noteHz(midi);
      const turns = Math.max(1, Math.floor(800 / period)); // many periods: finer resolution
      const score = (lag) => { let s = 0; for (let i = 0; i < 16000; i++) s += x[i] * x[i + lag]; return s; };
      const mid = Math.round(period * turns);
      const reach = Math.max(2, Math.ceil(period * 0.3));
      let best = mid;
      for (let l = mid - reach; l <= mid + reach; l++) if (score(l) > score(best)) best = l;
      const [a, b, c] = [score(best - 1), score(best), score(best + 1)];
      const lag = best + (0.5 * (a - c)) / (a - 2 * b + c);
      const cents = 1200 * Math.log2((period * turns) / lag);
      assert.ok(Math.abs(cents) < 6, `${kind} MIDI ${midi} is ${cents.toFixed(1)} cents off`);
    }
  }
});

test('locked strings can only be plucked', () => {
  const { instrument, types, step, pull } = rig();
  pull(0.5, 0.2, 0.7);
  const ends = () => JSON.stringify([instrument.strings[0].a, instrument.strings[0].b]);
  const before = ends();
  const unwanted = () => types().slice(from).filter((x) => x !== 'pluck');
  const disturb = () => {
    step([hand(0.5, 0.2, false)], 10);
    step([hand(0.5, 0.2, true)], 15); // take one end, and away with it
    for (let x = 0.5; x < 0.9; x += 0.02) step([hand(x, 0.2, true)]);
    step([], 30);
    pull(1.1, 0.2, 0.7); // a second string
    step(apart(0.4), 5);
    approach(step, 0.4, 0.06, 5);
    step([], 30);
  };
  instrument.setLocked(true, 0);
  let from = types().length;
  disturb();
  assert.deepEqual(unwanted(), []);
  assert.equal(instrument.strings.length, 1);
  assert.equal(ends(), before);
  from = types().length;
  step([hand(0.3, 0.5, false)], 5);
  for (let x = 0.3; x < 0.8; x += 0.06) step([hand(x, 0.5, false)]);
  assert.deepEqual(types().slice(from), ['pluck']);
  instrument.setLocked(false, 1e5);
  step([], 30);
  from = types().length;
  disturb();
  for (const type of ['grab', 'pull', 'clear']) assert.ok(unwanted().includes(type), `unlocked: ${type}`);
});

test('locking lets go of a string in the hand', () => {
  const { instrument, types, step, pull } = rig();
  pull(0.5, 0.2, 0.7);
  step([hand(0.5, 0.2, false)], 10);
  step([hand(0.5, 0.2, true)], 15);
  assert.equal(types().at(-1), 'grab');
  instrument.setLocked(true, 1e4);
  assert.deepEqual(instrument.strings[0].grips, { a: null, b: null });
  assert.equal(types().at(-1), 'release');
});

/** Pinch at `from`, carry it to `to`; `release` lets go there. */
function carry(step, from, to, release = true) {
  const at = (k, pinched) => [hand(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, pinched)];
  step(at(0, false), 10);
  step(at(0, true), 8);
  for (let k = 0; k <= 1; k += 0.05) step(at(k, true));
  step(at(1, true), 15);
  if (release) step(at(1, false), 5);
  if (release) step([], 30);
}

test('dragging the middle moves the whole string and keeps its note', () => {
  const { instrument, types, step, pull } = rig();
  pull(0.5, 0.2, 0.7);
  instrument.stage = { w: 1.78, h: 1 };
  const [s] = instrument.strings;
  const { a, b, tone } = s;
  carry(step, { x: 0.5, y: 0.45 }, { x: 0.9, y: 0.4 });
  assert.ok(types().includes('drag') && !types().includes('grab'));
  assert.equal(instrument.strings.length, 1);
  for (const [p, q] of [[a, s.a], [b, s.b]]) {
    assert.ok(Math.abs(q.x - p.x - 0.4) < 0.03 && Math.abs(q.y - p.y + 0.05) < 0.03, JSON.stringify([p, q]));
  }
  assert.equal(s.tone, tone);
});

test('a string dropped in the bin is gone, only that one, and undo puts it back', () => {
  for (const [w, h] of [[1.78, 1], [1, 1.78]]) {
    const { instrument, types, step, pull } = rig();
    instrument.stage = { w, h };
    pull(0.3, 0.2, 0.7);
    pull(0.6, 0.2, 0.7);
    const { a, id } = instrument.strings[1];
    carry(step, { x: 0.6, y: 0.45 }, binSpot(instrument.stage), false);
    assert.equal(instrument.strings[1].doomed, true);
    step([], 30); // the hand leaves the picture at the edge: that counts as letting go
    assert.equal(instrument.strings.length, 1);
    assert.equal(types().filter((x) => x === 'remove').length, 1);
    instrument.undo();
    const back = instrument.strings.find((s) => s.id === id);
    assert.deepEqual(back.a, a);
    assert.deepEqual([back.doomed, back.grips], [false, { a: null, b: null }]);
  }
});

test('a dragged string can come back out of the bin', () => {
  const { instrument, step, pull } = rig();
  instrument.stage = { w: 1.78, h: 1 };
  pull(0.6, 0.2, 0.7);
  const bin = binSpot(instrument.stage);
  carry(step, { x: 0.6, y: 0.45 }, bin, false);
  for (let k = 0; k <= 1; k += 0.05) step([hand(bin.x - 0.8 * k, bin.y - 0.3 * k, true)]);
  step([hand(bin.x - 0.8, bin.y - 0.3, false)], 5);
  step([], 30);
  assert.equal(instrument.strings.length, 1);
  assert.equal(instrument.strings[0].doomed, false);
});

test('a sloppy, hurried pinch beside the middle still takes the string', () => {
  const { instrument, types, step, pull } = rig();
  pull(0.6, 0.2, 0.7);
  step([hand(0.53, 0.45, false)], 10);
  for (let i = 0; i < 12; i++) step([hand(0.53 + i * 0.03, 0.45, true)]); // 0.9 a second, at once
  assert.ok(types().includes('drag'));
  assert.ok(instrument.strings[0].a.x > 0.85);
});
