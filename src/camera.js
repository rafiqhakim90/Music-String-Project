// Front camera and the hand-tracking model.

const at = (file) => new URL(`../vendor/mediapipe/${file}`, import.meta.url).href;
const FILES = { wasm: 'vision_wasm_internal.wasm', model: 'hand_landmarker.task' };
const TOTAL_BYTES = 13793926 + 7819105;

export async function openCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'InsecureError');
  // Phones: 4:3 shows more of the room than 16:9, and hands need the room.
  const phone = matchMedia('(pointer: coarse)').matches;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: 'user',
      width: { ideal: 1280 },
      height: { ideal: phone ? 960 : 720 },
      frameRate: { ideal: 60, min: 15 },
    },
  });
  video.srcObject = stream;
  await video.play();
  return stream;
}

async function download(file, type, onBytes) {
  const response = await fetch(at(file));
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  const reader = response.body.getReader();
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks, { type });
    chunks.push(value);
    onBytes(value.length);
  }
}

/** Returns detect(video, ms) -> hands, each 21 {x, y} from 0 to 1 (not mirrored). */
export async function loadModel(onProgress) {
  let got = 0;
  const onBytes = (n) => onProgress(Math.min(1, (got += n) / TOTAL_BYTES));
  const [{ HandLandmarker }, wasm, model] = await Promise.all([
    import(at('vision_bundle.mjs')),
    download(FILES.wasm, 'application/wasm', onBytes),
    download(FILES.model, 'application/octet-stream', onBytes),
  ]);
  const modelBytes = new Uint8Array(await model.arrayBuffer());
  const create = (delegate) => HandLandmarker.createFromOptions(
    { wasmLoaderPath: at('vision_wasm_internal.js'), wasmBinaryPath: URL.createObjectURL(wasm) },
    { baseOptions: { modelAssetBuffer: modelBytes.slice(), delegate }, runningMode: 'VIDEO', numHands: 2 },
  );

  // Warm up now (the first GPU run compiles shaders) and time it. A missing or emulated
  // GPU can be far slower than the CPU, so when it looks slow, keep whichever is faster.
  const blank = Object.assign(document.createElement('canvas'), { width: 640, height: 480 });
  blank.getContext('2d').fillRect(0, 0, 640, 480);
  const time = (landmarker) => {
    landmarker.detectForVideo(blank, performance.now());
    const start = performance.now();
    for (let i = 0; i < 3; i++) landmarker.detectForVideo(blank, performance.now());
    return (performance.now() - start) / 3;
  };
  let landmarker = null;
  let ms = Infinity;
  try {
    landmarker = await create('GPU');
    ms = time(landmarker);
  } catch (error) {
    console.warn('GPU tracking unavailable, using CPU', error);
    landmarker = null;
  }
  if (ms > 40) {
    const cpu = await create('CPU');
    if (time(cpu) < ms) {
      landmarker?.close();
      landmarker = cpu;
    } else cpu.close();
  }
  return (video, ms) => landmarker.detectForVideo(video, ms).landmarks;
}
