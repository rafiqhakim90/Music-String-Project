# Tali

An air instrument for your phone's selfie camera or a webcam: pull strings with both hands, pluck them with a finger.
("Tali" is Malay for string.)

## How to play

| Move | Result |
| --- | --- |
| Pinch with both hands, move them apart, let go | A new string. The longer it is, the lower the note |
| Flick your index finger through a string | Pluck. The faster, the louder |
| Pinch one end of a string and move it | Retune |
| Pinch one end, bring it to the other end, let go | Remove that string |
| Clap | Clear everything (**Undo** brings it back) |

Settings: **Notes** (one string = one note) or **Chords** (one string = a full chord from the scale), 5 scales, 3 sounds,
hand points and a tracking panel. **Record** saves a video with sound.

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
| `src/scales.js` | String length to note or chord |
| `src/audio.js` | Plucked-string synthesis (Karplus-Strong) |
| `src/render.js` | Everything drawn on the canvas |
| `src/recorder.js` | Video recording |

The gesture thresholds (pinch, flick, clap) are constants at the top of `hands.js`, `instrument.js` and `clap.js`.

Video is processed in the browser and never sent anywhere. `vendor/` holds
[MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) 1.5.0 (Apache-2.0), the Hand Landmarker
model, and the Instrument Sans font (OFL).
