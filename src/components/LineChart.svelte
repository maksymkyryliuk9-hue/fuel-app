<script>
  // Line + area chart in plain SVG. Points are positioned by date, so gaps between weigh-ins
  // show as real gaps in time. The line draws itself once when first visible; when the data
  // changes later (a new range or metric), the new line crossfades in instead of redrawing.
  import { fade } from 'svelte/transition';
  import { reveal } from '../lib/reveal.js';

  let { points, span, label, minSpan = 0.6 } = $props(); // points: [{ x: 0..span, y }]

  const W = 350;
  const H = 170;
  const shape = $derived.by(() => {
    if (points.length < 2) return null;
    let lo = Math.min(...points.map((p) => p.y));
    let hi = Math.max(...points.map((p) => p.y));
    if (hi - lo < minSpan) {
      const m = (hi + lo) / 2;
      lo = m - minSpan / 2;
      hi = m + minSpan / 2;
    }
    const xs = (x) => 4 + (x / Math.max(span, 1)) * (W - 8);
    const ys = (y) => 150 - ((y - lo) / (hi - lo)) * 130;
    const pts = points.map((p) => [xs(p.x), ys(p.y)]);
    const line = pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    const area = `M${pts[0][0].toFixed(1)} 165 L` + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L') + ` L${pts[pts.length - 1][0].toFixed(1)} 165 Z`;
    return { line, area, last: pts[pts.length - 1] };
  });
</script>

{#if shape}
  <svg class="chart" viewBox="0 0 {W} {H}" width="100%" height={H} role="img" aria-label={label} use:reveal>
    <line x1="0" x2={W} y1="20" y2="20" />
    <line x1="0" x2={W} y1="85" y2="85" />
    <line x1="0" x2={W} y1="150" y2="150" />
    {#key shape.line}
      <g in:fade={{ duration: 200 }}>
        <path class="area" d={shape.area} />
        <polyline class="ln" points={shape.line} pathLength="1" />
        <circle class="dot" cx={shape.last[0]} cy={shape.last[1]} r="5" />
      </g>
    {/key}
  </svg>
{/if}

<style>
  .chart { display: block; overflow: visible; }
  line { stroke: var(--grid); stroke-width: 1; }
  .area { fill: var(--accent); fill-opacity: 0.12; opacity: 0; transition: opacity 0.6s var(--ease) 0.6s; }
  .ln { fill: none; stroke: var(--accent); stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; stroke-dasharray: 1 1; stroke-dashoffset: 1; transition: stroke-dashoffset 1s var(--ease) 0.1s; }
  .dot { fill: var(--accent); stroke: var(--bg); stroke-width: 2; opacity: 0; transition: opacity 0.3s var(--ease) 1s; }
  .chart:global(.in) .area, .chart:global(.in) .dot { opacity: 1; }
  .chart:global(.in) .ln { stroke-dashoffset: 0; }
</style>
