<script>
  // Segmented control with a sliding pill. role "tabs" turns it into a tablist (page switchers):
  // only the selected tab is in the Tab order, and arrow keys, Home and End move between tabs.
  // Otherwise each option is a toggle button.
  let { options, value, onchange, label, role = 'buttons', controls = undefined, tone = 'on-card', pillColor = '' } = $props();
  const idx = $derived(Math.max(0, options.findIndex((o) => o.value === value)));
  const n = $derived(options.length);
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

<div class="seg {tone}" role={role === 'tabs' ? 'tablist' : 'group'} aria-label={label} bind:this={root}>
  <span class="pill" style="width: calc({100 / n}% - {8 / n}px); transform: translateX({idx * 100}%);{pillColor ? ` background:${pillColor};` : ''}"></span>
  {#each options as o, i (o.value)}
    {#if role === 'tabs'}
      <button role="tab" aria-selected={o.value === value} tabindex={i === idx ? 0 : -1} aria-controls={controls} onclick={() => onchange(o.value)} {onkeydown} aria-label={o.aria} style={o.style}>{o.label}</button>
    {:else}
      <button aria-pressed={o.value === value} onclick={() => onchange(o.value)} aria-label={o.aria} style={o.style}>{o.label}</button>
    {/if}
  {/each}
</div>
