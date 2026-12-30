# Tali

Alat muzik di udara. Guna kamera selfie phone atau webcam: tarik tali dengan dua tangan, petik dengan jari.

## Cara main

| Gerak | Hasil |
| --- | --- |
| Cubit dengan dua tangan, renggangkan, lepas | Tali baru. Makin panjang, makin rendah notanya |
| Lalukan jari telunjuk melintasi tali | Petik. Makin laju, makin kuat |
| Cubit hujung tali, gerakkan | Tala semula |
| Cubit hujung tali, bawa ke hujung satu lagi, lepas | Buang satu tali |
| Rapatkan dua tapak tangan ~½ saat | Buang semua (butang **Undur** pulangkan balik) |

Tetapan: mod **Nota** (satu tali = satu nota) atau **Chord** (satu tali = satu chord penuh ikut skala), 5 skala, 3 bunyi, titik tangan dan panel tracking. Butang **Rakam** simpan video berserta bunyi.

Tip: sandarkan phone, duduk 60–100 cm dari kamera, dan pastikan muka dan tangan cukup terang.

## Jalankan

```sh
npm start        # http://localhost:8000
npm test
```

Tiada build step dan tiada dependency untuk dipasang. Browser hanya benarkan kamera pada `localhost` atau `https://`,
jadi untuk phone, deploy folder ini ke mana-mana static host (Vercel, Netlify, Cloudflare Pages) tanpa build command.

## Kod

| Fail | Tugas |
| --- | --- |
| `src/camera.js` | Kamera dan model MediaPipe (GPU atau CPU, mana lebih laju) |
| `src/hands.js` | Identiti tangan, pelicinan, kesan cubitan |
| `src/instrument.js` | Peraturan tali: tarik, petik, tala, buang |
| `src/scales.js` | Panjang tali ke nota atau chord |
| `src/audio.js` | Sintesis petikan (Karplus-Strong) |
| `src/render.js` | Semua lukisan pada canvas |
| `src/recorder.js` | Rakaman video |

Ambang gesture (cubit, petik, rapat) ialah pemalar di atas `hands.js` dan `instrument.js`.

Video diproses dalam browser dan tidak dihantar ke mana-mana. `vendor/` mengandungi
[MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) 1.5.0 (Apache-2.0), model Hand Landmarker,
dan font Instrument Sans (OFL).
