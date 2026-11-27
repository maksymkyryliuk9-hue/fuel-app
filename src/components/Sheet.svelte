<script>
  // Bottom sheet dialog: moves focus in, keeps Tab inside, closes on Escape or backdrop,
  // then returns focus to whatever opened it.
  import { onMount } from 'svelte';
  import { closeSheet, t, reducedMotion, sheetOpener } from '../lib/ui.svelte.js';
  import Icon from './Icon.svelte';

  let { label, eyebrow = '', title = '', tall = false, children } = $props();

  let panel;
  const opener = sheetOpener();

  function slide(node, { out = false } = {}) {
    if (reducedMotion()) return { duration: 0 };
    return {
      duration: out ? 260 : 460,
      easing: out ? (x) => x * x : (x) => 1 - Math.pow(1 - x, 3),
      css: (k) => `transform: translateY(${(1 - k) * 100}%);`
    };
  }
  function dim(node) {
    if (reducedMotion()) return { duration: 0 };
    return { duration: 300, css: (k) => `opacity: ${k};` };
  }

  onMount(() => {
    const f = panel.querySelector('[data-autofocus]') || panel.querySelector('button, input');
    setTimeout(() => f?.focus({ preventScroll: true }), 60);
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

<div class="backdrop" transition:dim onclick={closeSheet} aria-hidden="true"></div>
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
  .backdrop { position: fixed; inset: 0; z-index: 40; background: rgba(5, 5, 6, 0.72); }
  .panel {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; max-width: 560px; margin: 0 auto;
    max-height: calc(100dvh - 40px - var(--safe-top)); overflow-y: auto; overscroll-behavior: contain;
    background: var(--sheet); border-top: 1px solid var(--line); border-radius: 28px 28px 0 0;
    padding: 10px 18px calc(24px + var(--safe-bottom)); display: flex; flex-direction: column; gap: 16px;
    box-shadow: 0 -20px 60px rgba(0, 0, 0, 0.6);
  }
  .panel.tall { height: calc(100dvh - 40px - var(--safe-top)); }
  .grabber { width: 40px; height: 5px; border-radius: 3px; background: var(--line-2); align-self: center; flex-shrink: 0; }
  .titles { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
</style>
