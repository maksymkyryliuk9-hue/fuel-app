<script>
  // Bottom sheet dialog: moves focus in, keeps Tab inside, closes on Escape or backdrop,
  // then returns focus to whatever opened it.
  import { onMount } from 'svelte';
  import { closeSheet, t, reducedMotion, sheetOpener } from '../lib/ui.svelte.js';
  import Icon from './Icon.svelte';

  let { label, eyebrow = '', title = '', tall = false, children } = $props();

  let panel;
  const opener = sheetOpener();

  const IN_MS = 420;
  const OUT_MS = 240;
  // Reduced motion: the panel fades instead of sliding, so opening and closing still read.
  function slide(node, { out = false } = {}) {
    if (reducedMotion()) return { duration: 150, css: (k) => `opacity: ${k};` };
    return {
      duration: out ? OUT_MS : IN_MS,
      easing: out ? (x) => x * x : (x) => 1 - Math.pow(1 - x, 3),
      css: (k) => `transform: translateY(${(1 - k) * 100}%);`
    };
  }
  function dim(node, { out = false } = {}) {
    return { duration: reducedMotion() ? 150 : out ? OUT_MS : 300, css: (k) => `opacity: ${k};` };
  }

  onMount(() => {
    // Focus the dialog at once (screen readers announce it), then move into the first field once
    // the slide has finished, so a phone keyboard doesn't rise while the sheet is still moving.
    panel.focus({ preventScroll: true });
    const f = panel.querySelector('[data-autofocus]') || panel.querySelector('button, input');
    const focusTimer = setTimeout(() => panel.contains(document.activeElement) && f?.focus({ preventScroll: true }), reducedMotion() ? 0 : IN_MS);
    // Escape must work even when focus has dropped to the page (e.g. after a row collapses).
    const onWinKey = (e) => {
      if (e.key === 'Escape' && !panel.contains(document.activeElement)) {
        e.preventDefault();
        closeSheet();
      } else if (e.key === 'Tab' && !panel.contains(document.activeElement)) {
        e.preventDefault();
        panel.focus();
      }
    };
    window.addEventListener('keydown', onWinKey);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onWinKey);
      // Wait for the page behind to leave the inert state, then hand focus back.
      if (opener) setTimeout(() => document.contains(opener) && opener.focus({ preventScroll: true }), 0);
    };
  });

  function onkeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeSheet();
      return;
    }
    if (e.key !== 'Tab') return;
    const f = [...panel.querySelectorAll('button:not([disabled]), input, select, [tabindex="0"]')].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
</script>

<div class="backdrop" in:dim out:dim={{ out: true }} onclick={closeSheet} aria-hidden="true"></div>
<div class="panel" class:tall role="dialog" tabindex="-1" aria-modal="true" aria-label={label} bind:this={panel} {onkeydown} in:slide out:slide={{ out: true }}>
  <div class="grabber" aria-hidden="true"></div>
  <div class="between head">
    <div class="titles">
      {#if eyebrow}<span class="eyebrow-top">{eyebrow}</span>{/if}
      <h2 class="sheet-title">{title}</h2>
    </div>
    <button class="icon-btn" aria-label={t('common.close')} onclick={closeSheet}><Icon name="close" size={16} stroke={2.4} /></button>
  </div>
  {@render children()}
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 40; background: var(--scrim); }
  .panel {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; max-width: 560px; margin: 0 auto;
    max-height: calc(100dvh - 40px - var(--safe-top)); overflow-y: auto; overscroll-behavior: contain;
    background: var(--sheet); border-top: 1px solid var(--line); border-radius: 28px 28px 0 0;
    padding: 10px 18px calc(24px + var(--safe-bottom)); display: flex; flex-direction: column; gap: 16px;
    box-shadow: 0 -20px 60px var(--shadow);
  }
  .panel.tall { height: calc(100dvh - 40px - var(--safe-top)); }
  /* Content taller than the sheet scrolls; no row may shrink to make room (rows that scroll sideways would collapse to 0). */
  .panel > :global(*) { flex-shrink: 0; }
  .grabber { width: 40px; height: 5px; border-radius: 3px; background: var(--line-2); align-self: center; flex-shrink: 0; }
  .titles { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
</style>
