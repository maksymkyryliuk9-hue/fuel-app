// What is typed in Quick add. Kept outside the view so closing the sheet by accident loses nothing;
// it is gone after logging or when the app is closed.
import { emptyManual } from '../../lib/manual.js';

export const quick = $state({ m: emptyManual() });

export function clearQuick() {
  quick.m = emptyManual();
}
