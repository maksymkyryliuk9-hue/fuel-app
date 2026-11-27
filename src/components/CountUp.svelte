<script>
  // Animated number. It writes straight to its own text node on each frame, so a count-up
  // never re-renders anything else. Counts up from 0 the first time it is seen, then tweens
  // between old and new values when the number changes.
  import { onMount } from 'svelte';
  import { reducedMotion } from '../lib/ui.svelte.js';

  let { value, format = (n) => String(Math.round(n)), duration = 800 } = $props();

  let el;
  let shown = 0;
  let started = false;
  let raf;

  let node;
  function paint(n) {
    if (!el) return;
    if (!node) {
      node = document.createTextNode('');
      el.replaceChildren(node);
    }
    node.data = format(n);
  }

  function tween(from, to) {
    cancelAnimationFrame(raf);
    if (reducedMotion() || from === to) {
      shown = to;
      paint(to);
      return;
    }
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const e = 1 - Math.pow(1 - p, 3);
      shown = from + (to - from) * e;
      paint(shown);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  onMount(() => {
    paint(reducedMotion() ? value : 0);
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !started) {
        started = true;
        tween(0, value);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  });

  // Value or format changes after the first reveal: tween from what is on screen now.
  $effect(() => {
    const v = value;
    format;
    if (started) tween(shown, v);
  });
</script>

<span bind:this={el}></span>
