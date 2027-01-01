# Tali

An air instrument for your phone's selfie camera or a webcam: pull strings with both hands, pluck them with a finger or thumb.
("Tali" is Malay for string.)

## How to play

| Move | Result |
| --- | --- |
| Pinch with both hands, move them apart, let go | A new string. The longer it is, the lower the note |
| Flick your index finger through a string | Pluck. The faster, the louder |
| Hold your hand still and swing the thumb across a string, down or up | Pluck |
| Tap a string on the screen | Choose its exact note or chord, or remove it |
| Pinch one end of a string and move it | Retune |
| Pinch the middle of a string (the ring between your fingers turns orange) and move it | Move the whole string, same note |
| Drag it onto the bin in the bottom right corner, let go | Remove that string (**Undo** brings it back) |
| Pinch one end, bring it to the other end, let go | Remove it too |
| Clap | Clear everything (**Undo** brings it back) |

Press **Lock** before you perform. Your hands can then only pluck: no new strings, nothing moves, and clapping clears
nothing. The buttons still work. Press it again to unlock.

Settings:

- **Ready-made strings**: *Runaway intro*, *8 notes* or *4 pop chords*, laid out for two hands. The last two follow the
  key and scale.
- **Mode**: *Notes* (one string = one note) or *Chords* (one string = a full chord from the scale).
- **Key** and **Scale**: 12 keys, 7 scales including *All 12 notes* and *Runaway notes only*.
- **Range**: *Wide*, *Low*, *Middle* or *High*. A narrow range makes each note easier to hit by length.
- 4 sounds, hand points and a tracking panel.

Length only picks from the key and scale, so nothing sounds wrong by accident. For anything else, tap a string: all 12
roots, 12 chord types (major, minor, 7, maj7, m7, sus2, sus4, add9, 6, dim, aug, power) and single notes from C2 to B6.
A string tuned this way keeps its tone when you move it. **Record** saves a video with sound.

### Runaway intro

To pull the strings yourself: Scale *Runaway notes only*, then pull until the name on the string is the note you want. Or use the ready-made strings:

Settings → Sound: *Piano*, then Ready-made strings: *Runaway intro*. Left column, top to bottom: E6, D#6, C#6, A5. Right
column: E5, D#5, C#5, G#5. Keep one hand at each edge and pluck with the thumbs, evenly and slowly:

| Left thumb | Right thumb |
| --- | --- |
| E6 E6 E6 | E5 |
| D#6 D#6 D#6 | D#5 |
| C#6 C#6 C#6 | C#5 |
| A5 A5 | G#5 |

Tip: prop the phone up, sit 60–100 cm from the camera, and keep your face and hands well lit.

## Run it

```sh
npm start        # http://localhost:8000
npm test
```

There is no build step and nothing to install. Browsers only allow the camera on `localhost` or `https://`, so to play on
a phone, deploy this folder to any static host (Vercel, Netlify, Cloudflare Pages) with no build command.

## Code

| File | Job |
| --- | --- |
| `src/camera.js` | Camera and the MediaPipe model (GPU or CPU, whichever is faster) |
| `src/hands.js` | Hand identity, smoothing, pinch detection |
| `src/instrument.js` | String rules: pull, pluck, retune, remove |
| `src/clap.js` | Clap detection |
| `src/scales.js` | Keys, scales and chords; string length to tone |
| `src/layouts.js` | Ready-made strings |
| `src/audio.js` | Plucked-string synthesis (Karplus-Strong) |
| `src/render.js` | Everything drawn on the canvas |
| `src/recorder.js` | Video recording |

The gesture thresholds (pinch, flick, clap) are constants at the top of `hands.js`, `instrument.js` and `clap.js`.

Video is processed in the browser and never sent anywhere. `vendor/` holds
[MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) 1.5.0 (Apache-2.0), the Hand Landmarker
model, and the Instrument Sans font (OFL).
