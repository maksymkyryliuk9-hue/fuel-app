<script>
  import { db } from '../lib/store.svelte.js';
  // Segmented control with a sliding pill. role "tabs" turns it into a tablist (page switchers):
  // only the selected tab is in the Tab order, and arrow keys, Home and End move between tabs.
  // Otherwise each option is a toggle button. An option can have a small second line (`sub`) and be `disabled`.
  let { options, value, onchange, label, role = 'buttons', controls = undefined, tone = 'on-card', pillColor = '' } = $props();
  // A value that is none of the options selects nothing.
  const none = $derived(!options.some((o) => o.value === value));
  const idx = $derived(Math.max(0, options.findIndex((o) => o.value === value)));
  const n = $derived(options.length);
  // The longest word decides the text size when the control is too narrow for it (long Russian words on small phones).
  const chars = $derived(Math.max(...options.flatMap((o) => o.label.split(' ')).map((w) => w.length)));
  // How wide a capital is against the text size: the default label font is condensed, the body fonts are not.
  const wide = $derived(db.settings.labelFont === 'body' ? 0.8 : 0.64);
  let root;

  function onkeydown(e) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[e.key];
    let next;
    if (step) next = (idx + step + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    else return;
    e.preventDefault();
    onchange(options[next].value);
    root.querySelectorAll('[role="tab"]')[next]?.focus();
  }
</script>

<div class="seg {tone}" role={role === 'tabs' ? 'tablist' : 'group'} aria-label={label} style="--n:{n}; --chars:{chars * wide}" bind:this={root}>
  <span class="pill" class:none style="width: calc({100 / n}% - {8 / n}px); transform: translateX({idx * 100}%);{pillColor ? ` background:${pillColor};` : ''}"></span>
  {#each options as o, i (o.value)}
    {#if role === 'tabs'}
      <button role="tab" aria-selected={o.value === value} tabindex={i === idx ? 0 : -1} aria-controls={controls} onclick={() => onchange(o.value)} {onkeydown} aria-label={o.aria} style={o.style}>{o.label}</button>
    {:else}
      <button aria-pressed={o.value === value} onclick={() => onchange(o.value)} aria-label={o.aria} disabled={o.disabled} style={o.style}>{o.label}{#if o.sub}<small>{o.sub}</small>{/if}</button>
    {/if}
  {/each}
</div>

<style>
  .seg { container-type: inline-size; }
  button { padding: 4px 2px; line-height: 1.15; font-size: min(0.875em, calc((100cqi / var(--n) - 12px) / var(--chars))); }
  .pill.none { opacity: 0; }
  small { display: block; font-size: 0.85em; letter-spacing: 0; }
  button:disabled { color: var(--muted); opacity: 0.55; }
</style>
