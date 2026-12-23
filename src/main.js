import '@fontsource-variable/manrope';
import '@fontsource-variable/oswald';
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/unbounded';
import '@fontsource-variable/inter';
import '@fontsource-variable/dm-sans';
import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { isNative, hideSplash } from './lib/native.js';
import { startNativeStorage } from './lib/store.svelte.js';
import { t, toast } from './lib/ui.svelte.js';

const start = () => mount(App, { target: document.getElementById('app') });

if (isNative()) {
  startNativeStorage().then((ok) => {
    start();
    hideSplash();
    if (!ok) toast(t('settings.storageFail'), { ms: 12000 });
  });
} else {
  start();
}

// The iOS app's files are already on the phone, so it has no use for the offline cache.
if (!isNative() && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
