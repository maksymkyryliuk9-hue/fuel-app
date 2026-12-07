<script>
  // Animated number. It writes straight to its own text node on each frame, so a tween never
  // re-renders anything else.
  // - countIn: count up from 0 the first time it is seen (only for the one number that should
  //   carry the first-load moment). Otherwise it shows its real value straight away.
  // - Later changes tween from what is on screen to the new value, quickly.
  // - Reduced motion: no tween; the changed number flashes the accent colour instead.
  // Screen readers get the final value from a hidden copy, never a half-way number.
  import { onMount } from 'svelte';
  import { reducedMotion } from '../lib/ui.svelte.js';

  let { value, format = (n) => String(Math.round(n)), countIn = false, duration = 600, updateDuration = 400 } = $props();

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

  function flash() {
    if (!el?.animate) return;
    const accent = getComputedStyle(el).getPropertyValue('--accent').trim() || '#c8f53c';
    el.animate([{ color: accent }, {}], { duration: 600, easing: 'ease-out' });
  }

  function tween(from, to, ms) {
    cancelAnimationFrame(raf);
    if (from === to) {
      shown = to;
      paint(to);
      return;
    }
    if (reducedMotion()) {
      shown = to;
      paint(to);
      if (started) flash();
      return;
    }
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      shown = from + (to - from) * e;
      paint(shown);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  onMount(() => {
    if (!countIn || reducedMotion()) {
      shown = value;
      paint(value);
      started = true;
      return () => cancelAnimationFrame(raf);
    }
    paint(0);
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !started) {
        started = true;
        tween(0, value, duration);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  });

  // Value or format changes after the first paint: tween from what is on screen now.
  $effect(() => {
    const v = value;
    format;
    if (started) tween(shown, v, updateDuration);
  });
</script>

<span class="cu" bind:this={el} aria-hidden="true"></span><span class="sr-only">{format(value)}</span>
