<script>
  import { reveal } from '../lib/reveal.js';
  let { value = 0, size = 112, color = 'var(--accent)', children } = $props();
  const C = 2 * Math.PI * 48;
  const off = $derived((C * (1 - Math.max(0, Math.min(1, value)))).toFixed(1));
</script>

<div class="ring" style="width:{size}px;height:{size}px" use:reveal>
  <span class="glow" aria-hidden="true"></span>
  <svg width={size} height={size} viewBox="0 0 116 116" aria-hidden="true">
    <circle cx="58" cy="58" r="48" fill="none" stroke="var(--line)" stroke-width="13" />
    <circle class="val" cx="58" cy="58" r="48" fill="none" stroke={color} stroke-width="13" stroke-linecap="round" stroke-dasharray={C.toFixed(1)} style="stroke-dashoffset:{off}" transform="rotate(-90 58 58)" />
  </svg>
  <div class="mid">{@render children?.()}</div>
</div>

<style>
  .ring { position: relative; flex-shrink: 0; }
  .glow { position: absolute; inset: 8%; border-radius: 50%; box-shadow: 0 0 10px var(--accent-a14); pointer-events: none; }
  .val { transition: stroke-dashoffset 0.9s var(--ease) 0.1s; }
  .ring:global(.settled) .val { transition: stroke-dashoffset 0.45s var(--ease); }
  .ring:not(:global(.in)) .val { stroke-dashoffset: 301.6 !important; }
  .mid { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-family: var(--label); font-size: 1.5em; font-weight: 700; }
</style>
