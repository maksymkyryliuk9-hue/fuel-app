<script>
  // A tab's screen. All screens stay mounted so switching is instant and keeps scroll position.
  // The staggered rise plays only the first time a screen is opened; later switches are a quick fade.
  import { reducedMotion } from '../lib/ui.svelte.js';

  let { active, label, children } = $props();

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
    if (reducedMotion()) {
      mode = '';
    } else {
      mode = seen ? 'switching' : 'entering';
      timer = setTimeout(() => (mode = ''), seen ? 200 : 1300);
    }
    seen = true;
    requestAnimationFrame(() => window.scrollTo(0, scrollY.value));
  });
</script>

<main class="screen {mode}" hidden={!active} aria-label={label} bind:this={el}>
  {@render children()}
</main>
