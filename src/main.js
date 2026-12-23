import '@fontsource-variable/manrope';
import '@fontsource-variable/oswald';
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/unbounded';
import '@fontsource-variable/inter';
import '@fontsource-variable/dm-sans';
import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { restorePlace, watchForUpdates } from './lib/update.js';

restorePlace();

const app = mount(App, { target: document.getElementById('app') });

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  watchForUpdates();
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

export default app;
