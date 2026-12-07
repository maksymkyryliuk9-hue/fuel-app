<script>
  // A tab's screen. All screens stay mounted so switching is instant and keeps scroll position.
  // The short staggered rise plays only the first time each screen is opened after the app is
  // installed or updated; every other visit is a quick fade (or nothing, with reduced motion).
  import { reducedMotion } from '../lib/ui.svelte.js';

  let { active, id, label, children } = $props();

  const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
  const KEY = 'fuel.intro';

  /** True the first time this screen is shown in this build; remembers it on the device. */
  function firstSinceUpdate() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      const seen = raw?.b === BUILD && Array.isArray(raw.s) ? raw.s : [];
      if (seen.includes(id)) return false;
      localStorage.setItem(KEY, JSON.stringify({ b: BUILD, s: [...seen, id] }));
      return true;
    } catch {
      return false;
    }
  }

  let seen = false;
  let mode = $state('');
  let timer;
  let el;
  const scrollY = { value: 0 };

  $effect.pre(() => {
    if (!active) {
      if (el && !el.hidden) scrollY.value = window.scrollY;
      return;
    }
  });

  $effect(() => {
    if (!active) return;
    clearTimeout(timer);
    const intro = !seen && firstSinceUpdate();
    if (reducedMotion() || (!seen && !intro)) {
      mode = '';
    } else {
      mode = seen ? 'switching' : 'entering';
      // Longest entrance: 6 × 30 ms stagger + 240 ms rise, or the sticker's 150 + 300 ms pop.
      timer = setTimeout(() => (mode = ''), seen ? 200 : 500);
    }
    seen = true;
    requestAnimationFrame(() => window.scrollTo(0, scrollY.value));
  });
</script>

<main class="screen {mode}" hidden={!active} aria-label={label} bind:this={el}>
  {@render children()}
</main>
