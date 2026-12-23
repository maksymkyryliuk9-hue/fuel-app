// Barcode scanning for the web app. Uses the browser's own BarcodeDetector where it reads
// food-pack formats (Chrome on Android), otherwise a WebAssembly build of ZXing (Safari/iOS).
// The decoder (~1 MB) loads only when the barcode view opens, and is self-hosted so it also
// works offline once cached by the service worker.
//
// The iOS app uses this same scanner inside its web view. To swap in a native one, change only this
// file and keep the exports the same. (@capacitor-mlkit/barcode-scanning 9.0.0 was passed over: without
// CocoaPods it pulls Google's ML Kit from an unofficial repackaged build.)
import { normaliseGtin } from './gtin.js';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
let detectorPromise = null;

async function makeDetector() {
  const Native = globalThis.BarcodeDetector;
  if (Native?.getSupportedFormats) {
    try {
      const have = await Native.getSupportedFormats();
      const formats = FORMATS.filter((f) => have.includes(f));
      if (formats.length) return new Native({ formats });
    } catch {
      // fall through to the WebAssembly decoder
    }
  }
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url')
  ]);
  prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } });
  return new BarcodeDetector({ formats: FORMATS });
}

function detector() {
  detectorPromise ||= makeDetector().catch((e) => {
    detectorPromise = null;
    throw e;
  });
  return detectorPromise;
}

/** Start loading the decoder early (e.g. when the barcode view opens). */
export function warmUp() {
  detector().catch(() => {});
}

/** First valid food barcode among the detector's hits, normalised, or ''. */
function pick(hits) {
  for (const h of hits || []) {
    const code = normaliseGtin(h.rawValue, h.format);
    if (code) return code;
  }
  return '';
}

export function cameraAvailable() {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

/**
 * Show the back camera in `video` and call `onCode(code)` once for the first valid barcode.
 * Resolves to a stop() function; the camera also stops by itself after a code is found.
 * Rejects with the browser's error (name 'NotAllowedError' when camera access is refused).
 */
export async function startScan(video, onCode) {
  const d = await detector();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
  });
  let stopped = false;
  let timer;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    stream.getTracks().forEach((t) => t.stop());
    if (video.srcObject === stream) video.srcObject = null;
  };
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.srcObject = stream;
  await video.play().catch(() => {});

  const tick = async () => {
    if (stopped) return;
    if (video.readyState >= 2) {
      try {
        const code = pick(await d.detect(video));
        if (code && !stopped) {
          stop();
          onCode(code);
          return;
        }
      } catch {
        // a frame that can't be read; try the next one
      }
    }
    timer = setTimeout(tick, 150);
  };
  tick();
  return stop;
}

/** Read a barcode from a still photo. Resolves to the code, or '' if none was found. */
export async function decodeImage(file) {
  const d = await detector();
  const bitmap = await createImageBitmap(file);
  try {
    return pick(await d.detect(bitmap));
  } finally {
    bitmap.close?.();
  }
}
