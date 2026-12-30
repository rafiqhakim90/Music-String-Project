// Records the canvas and the instrument's sound to one video file.

const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];

export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;

export function startRecording(canvas, audioStream) {
  const stream = new MediaStream([
    ...canvas.captureStream(30).getVideoTracks(),
    ...audioStream.getAudioTracks(),
  ]);
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start(1000);

  /** Resolves to a File. */
  return function stop() {
    return new Promise((resolve) => {
      recorder.onstop = () => {
        stream.getVideoTracks().forEach((t) => t.stop());
        const type = recorder.mimeType.split(';')[0];
        const now = new Date();
        const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
          .map((n) => String(n).padStart(2, '0')).join('');
        resolve(new File(chunks, `tali-${stamp}.${type.includes('mp4') ? 'mp4' : 'webm'}`, { type }));
      };
      recorder.stop();
    });
  };
}
