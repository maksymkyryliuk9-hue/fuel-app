<script>
  // Segmented control with a sliding pill. role "tabs" turns it into a tablist (page switchers);
  // otherwise each option is a toggle button.
  let { options, value, onchange, label, role = 'buttons', tone = 'on-card', pillColor = '' } = $props();
  const idx = $derived(Math.max(0, options.findIndex((o) => o.value === value)));
  const n = $derived(options.length);
</script>

<div class="seg {tone}" role={role === 'tabs' ? 'tablist' : 'group'} aria-label={label}>
  <span class="pill" style="width: calc({100 / n}% - {8 / n}px); transform: translateX({idx * 100}%);{pillColor ? ` background:${pillColor};` : ''}"></span>
  {#each options as o (o.value)}
    {#if role === 'tabs'}
      <button role="tab" aria-selected={o.value === value} onclick={() => onchange(o.value)} aria-label={o.aria} style={o.style}>{o.label}</button>
    {:else}
      <button aria-pressed={o.value === value} onclick={() => onchange(o.value)} aria-label={o.aria} style={o.style}>{o.label}</button>
    {/if}
  {/each}
</div>
