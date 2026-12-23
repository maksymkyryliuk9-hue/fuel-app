// Handing the user a file: the phone's share sheet where there is one, otherwise a download.
import { exportBackup, keptText, keptExported } from './store.svelte.js';
import { iso } from './dates.js';
import { isNative, shareText } from './native.js';
import { t, toast } from './ui.svelte.js';

/** Resolves to false when the user closed the share sheet without saving. */
async function giveFile(name, text, type) {
  if (isNative()) {
    try {
      await shareText(name, text);
      return true;
    } catch {
      toast(t('settings.exportFail'));
      return false;
    }
  }
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch (e) {
      if (e?.name === 'AbortError') return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return true;
}

export function saveBackupFile() {
  return giveFile(`fuel-backup-${iso()}.json`, exportBackup(), 'application/json');
}

/** The stored data the app couldn't read, exactly as it was found. */
export async function saveOldData() {
  if (await giveFile(`fuel-old-data-${iso()}.txt`, keptText(), 'text/plain')) keptExported();
}
