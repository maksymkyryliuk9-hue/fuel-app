// What the iOS app does differently from the web app. Plugins load on demand, so the web app never
// downloads them. Don't return a plugin object from an async function: plugins answer to any method
// name, including `then`, which makes `await` hang.

/** True inside the iOS app. Its web view defines `Capacitor` before any of our code runs. */
export const isNative = () => !!globalThis.Capacitor?.isNativePlatform?.();

const CANCELLED = ['OS-PLUG-CAMR-0006', 'OS-PLUG-CAMR-0020'];

/** Photo from the 'camera' or 'library'. Resolves to a Blob, or null when the user backs out. */
export async function nativePhoto(source) {
  const { Camera } = await import('@capacitor/camera');
  let photo;
  try {
    // Quality under 100 makes the library hand over a JPEG instead of the original HEIC.
    photo = source === 'camera' ? await Camera.takePhoto({ quality: 90 }) : (await Camera.chooseFromGallery({ quality: 90 })).results[0];
  } catch (e) {
    if (CANCELLED.includes(e?.code)) return null;
    if (e?.code === 'OS-PLUG-CAMR-0003') throw Object.assign(new Error('camera_denied'), { code: 'camera_denied' });
    throw e;
  }
  if (!photo) return null;
  return (await fetch(photo.webPath)).blob();
}

/** Hands a text file to the iOS share sheet (download links do nothing in a web view). */
export async function shareText(name, text) {
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try {
    await Share.share({ title: name, files: [uri] });
  } catch (e) {
    if (e?.message !== 'Share canceled') throw e;
  }
}

/** A light tap to confirm food was logged. Does nothing on the web. */
export function tapFeedback() {
  if (!isNative()) return;
  import('@capacitor/haptics').then(({ Haptics, ImpactStyle }) => Haptics.impact({ style: ImpactStyle.Light })).catch(() => {});
}

export function hideSplash() {
  import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide()).catch(() => {});
}
