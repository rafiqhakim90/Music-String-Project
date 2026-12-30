import { Sound, SOUNDS } from './audio.js';
import { loadModel, openCamera } from './camera.js';
import { HandTracker } from './hands.js';
import { Instrument } from './instrument.js';
import { canRecord, startRecording } from './recorder.js';
import { Renderer } from './render.js';
import { MODES, SCALES, scaleTones } from './scales.js';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const video = $('camera');

const settings = { mode: 'nota', scale: 'minorPent', sound: 'gitar', hands: true, log: false };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem('tali') ?? '{}'));
} catch { /* private mode: defaults are fine */ }
if (!SCALES[settings.scale]) settings.scale = 'minorPent';
if (!MODES[settings.mode]) settings.mode = 'nota';
if (!SOUNDS[settings.sound]) settings.sound = 'gitar';

const renderer = new Renderer(canvas);
const sound = new Sound(settings.sound);
const tracker = new HandTracker();
let lastRetune = 0;
let live = false;
let detect = null;

const pan = (s) => ((s.a.x + s.b.x) / 2 / (canvas.width / renderer.ref)) * 2 - 1;
const px = (units) => Math.round(units * renderer.ref);

export const instrument = new Instrument(scaleTones(settings.scale, settings.mode), (type, e) => {
  const s = e.string;
  const n = s && instrument.strings.indexOf(s) + 1;
  if (type === 'pluck') {
    sound.play(s.tone, { strength: e.strength, pan: pan(s), voice: s.id, delay: e.delay, upward: e.side < 0 });
    renderer.pluck(e);
    renderer.log(`petik ${px(e.speed)} px/s`, `→ main ${s.tone.name}`, s.tone);
  } else if (type === 'pull') {
    renderer.log('dua tangan cubit', '→ tarik tali');
  } else if (type === 'grab') {
    renderer.log('cubit hujung tali', `→ pegang tali ${n}`);
  } else if (type === 'retune') {
    if (e.t - lastRetune > 45) sound.play(s.tone, { strength: 0.42, pan: pan(s), voice: s.id });
    lastRetune = e.t;
    renderer.log(`panjang ${px(Math.hypot(s.a.x - s.b.x, s.a.y - s.b.y))} px`, `→ ${s.tone.name}`, s.tone);
  } else if (type === 'release') {
    sound.play(s.tone, { strength: 0.6, pan: pan(s), voice: s.id });
    renderer.release(e);
    renderer.log('lepas', `→ tali ${n} ialah ${s.tone.name}`, s.tone);
  } else if (type === 'remove') {
    renderer.vanish(s);
    renderer.log('tali dipendekkan habis', '→ buang tali');
  } else if (type === 'clear') {
    const centre = { x: canvas.width / renderer.ref / 2, y: canvas.height / renderer.ref / 2 };
    const { x, y } = e.at ?? centre;
    renderer.shockwave(x, y, instrument.cleared);
    sound.stopAll();
    renderer.log('tapak tangan rapat', '→ buang semua');
  }
  refreshButtons();
});

// ---- Frame loop ----

let lastVideoTime = -1;
let fpsCount = 0;
let fpsSince = 0;
let hands = [];

function track(now) {
  if (!detect || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  const w = video.videoWidth, h = video.videoHeight;
  const scale = Math.min(1, 1280 / Math.max(w, h));
  renderer.resize(2 * Math.round((w * scale) / 2), 2 * Math.round((h * scale) / 2)); // encoders need even sizes

  const start = performance.now();
  const found = detect(video, start);
  const unit = Math.min(w, h);
  hands = tracker.update(found.map((hand) => hand.map((p) => ({ x: ((1 - p.x) * w) / unit, y: (p.y * h) / unit }))), now);
  instrument.update(hands, now);

  fpsCount += 1;
  renderer.stats.ms = Math.round(performance.now() - start);
  renderer.stats.hands = hands.filter((x) => x.present).length;
  if (now - fpsSince > 1000) {
    renderer.stats.fps = Math.round((fpsCount * 1000) / (now - fpsSince));
    fpsCount = 0;
    fpsSince = now;
  }
}

function frame() {
  const now = performance.now();
  if (live) track(now);
  else idle(now);
  renderer.draw(now, {
    video: live && video.readyState >= 2 ? video : null,
    strings: instrument.strings, hands, clearing: instrument.clearing,
  });
  requestAnimationFrame(frame);
}

// ---- Start screen: strings to strum with the mouse or a finger ----

let nextIdlePluck = 900;

function layIdleStrings() {
  const ratio = Math.min(devicePixelRatio, 2);
  renderer.resize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio));
  const w = canvas.width / renderer.ref, h = canvas.height / renderer.ref;
  instrument.strings = [];
  const wide = w > h;
  const lengths = [0.74, 0.6, 0.47, 0.36, 0.27, 0.2];
  lengths.forEach((length, i) => {
    const x = wide ? w * 0.62 + i * w * 0.064 : 0.17 + i * 0.138;
    const top = wide ? 0.14 + i * 0.035 : 0.12 + i * 0.03;
    instrument.addString({ x: x + length * 0.14, y: top }, { x: x - length * 0.14, y: top + length * 0.96 });
  });
}

function idle(now) {
  if (now < nextIdlePluck || renderer.calm) return;
  nextIdlePluck = now + 700 + Math.random() * 1500;
  const string = instrument.strings[Math.floor(Math.random() * instrument.strings.length)];
  if (string) renderer.pluck({ string, at: 0.3 + Math.random() * 0.4, side: 1, strength: 0.35 + Math.random() * 0.35, t: now });
}

// The mouse or a finger on the screen can pluck too, before and during play.
const pointers = new Map();
addEventListener('pointermove', (e) => {
  const box = canvas.getBoundingClientRect();
  const fit = Math.min(box.width / canvas.width, box.height / canvas.height); // object-fit: contain
  const point = {
    x: (e.clientX - box.left - (box.width - canvas.width * fit) / 2) / fit / renderer.ref,
    y: (e.clientY - box.top - (box.height - canvas.height * fit) / 2) / fit / renderer.ref,
    t: performance.now(),
  };
  const last = pointers.get(e.pointerId);
  pointers.set(e.pointerId, point);
  if (last && point.t - last.t < 120) {
    instrument.sweep(last, point, Math.max(0.004, (point.t - last.t) / 1000), point.t);
  }
});
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => pointers.delete(e.pointerId));
addEventListener('click', () => {
  const first = !sound.ctx;
  sound.unlock();
  if (first) sound.prepare(instrument.tones);
});

// ---- Start ----

const PROBLEMS = {
  NotAllowedError: 'Kamera disekat. Benarkan kamera untuk laman ini dalam tetapan browser, kemudian cuba lagi.',
  NotFoundError: 'Tiada kamera dijumpai pada peranti ini.',
  NotReadableError: 'Kamera sedang digunakan oleh app lain. Tutup app itu, kemudian cuba lagi.',
  InsecureError: 'Browser hanya benarkan kamera pada alamat https:// atau localhost.',
};

async function start() {
  const button = $('start');
  button.disabled = true;
  $('problem').textContent = '';
  let stream;
  try {
    stream = await openCamera(video);
    detect ??= await loadModel((p) => { button.textContent = `Memuatkan ${Math.round(p * 100)}%`; });
  } catch (error) {
    console.error(error);
    stream?.getTracks().forEach((t) => t.stop());
    $('problem').textContent = PROBLEMS[error.name]
      ?? 'Tak dapat mulakan pengesanan tangan. Semak sambungan internet, kemudian cuba lagi.';
    button.disabled = false;
    button.textContent = 'Cuba lagi';
    return;
  }
  instrument.strings = [];
  instrument.cleared = null;
  live = true;
  document.body.classList.add('live');
  stream.getVideoTracks()[0].addEventListener('ended', () => location.reload());
  keepAwake();
  refreshButtons();
}

/** The phone is propped up and nobody touches it, so stop the screen from sleeping. */
async function keepAwake() {
  try {
    await navigator.wakeLock?.request('screen');
  } catch { /* low battery mode: nothing to do */ }
}
document.addEventListener('visibilitychange', () => {
  if (live && document.visibilityState === 'visible') {
    keepAwake();
    video.play();
  }
});

// ---- Controls ----

function refreshButtons() {
  const { strings, cleared } = instrument;
  $('undo').disabled = !strings.length && !cleared;
  $('clear').disabled = !strings.length;
  $('hint').hidden = strings.length > 0;
}

let stopRecording = null;
let clip = null;

async function toggleRecording() {
  if (!stopRecording) {
    stopRecording = startRecording(canvas, sound.recordTap.stream);
    document.body.classList.add('recording');
    $('record-label').textContent = 'Berhenti';
    return;
  }
  const stop = stopRecording;
  stopRecording = null;
  document.body.classList.remove('recording');
  $('record-label').textContent = 'Rakam';
  clip = await stop();
  const url = URL.createObjectURL(clip);
  $('clip').src = url;
  $('save').href = url;
  $('save').download = clip.name;
  $('share').hidden = !navigator.canShare?.({ files: [clip] });
  $('result').showModal();
}

$('start').addEventListener('click', start);
$('undo').addEventListener('click', () => { instrument.undo(); refreshButtons(); });
$('clear').addEventListener('click', () => instrument.clear());
$('record').hidden = !canRecord();
$('record').addEventListener('click', toggleRecording);
$('open-settings').addEventListener('click', () => $('settings').showModal());
$('share').addEventListener('click', () => navigator.share({ files: [clip] }).catch(() => {}));
$('result').addEventListener('close', () => {
  $('clip').pause();
  URL.revokeObjectURL($('clip').src);
  $('clip').removeAttribute('src');
});
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

function applySettings() {
  renderer.showHands = settings.hands;
  renderer.showLog = settings.log;
  sound.kind = settings.sound;
  instrument.setTones(scaleTones(settings.scale, settings.mode));
  if (sound.ctx) sound.prepare(instrument.tones);
}
function bindSelect(id, options, key) {
  $(id).append(...Object.entries(options).map(([value, { label }]) => new Option(label, value)));
  $(id).value = settings[key];
}
bindSelect('mode', MODES, 'mode');
bindSelect('scale', SCALES, 'scale');
bindSelect('sound', SOUNDS, 'sound');
$('show-hands').checked = settings.hands;
$('show-log').checked = settings.log;
$('settings').addEventListener('change', () => {
  Object.assign(settings, {
    mode: $('mode').value, scale: $('scale').value, sound: $('sound').value,
    hands: $('show-hands').checked, log: $('show-log').checked,
  });
  try { localStorage.setItem('tali', JSON.stringify(settings)); } catch { /* see above */ }
  applySettings();
});

applySettings();
layIdleStrings();
addEventListener('resize', () => { if (!live) layIdleStrings(); });
refreshButtons();
requestAnimationFrame(frame);
