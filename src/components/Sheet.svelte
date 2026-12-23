<script>
  // Bottom sheet dialog: moves focus in, keeps Tab inside, closes on Escape, the backdrop, browser
  // Back or a drag down on its header, then returns focus to whatever opened it.
  import { onMount } from 'svelte';
  import { closeSheet, t, reducedMotion, sheetGone } from '../lib/ui.svelte.js';
  import Icon from './Icon.svelte';

  let { label, eyebrow = '', title = '', tall = false, children } = $props();

  let panel;

  // The transitions are global so that they also play for a sheet that sits inside a {#key} block.
  const IN_MS = 420;
  const OUT_MS = 240;
  // Reduced motion: the panel fades instead of sliding, so opening and closing still read.
  function slide(node, { out = false } = {}) {
    if (reducedMotion()) return { duration: 150, css: (k) => `opacity: ${k};` };
    return {
      duration: out ? OUT_MS : IN_MS,
      easing: out ? (x) => x * x : (x) => 1 - Math.pow(1 - x, 3),
      // Leaves from wherever a drag left it.
      css: (k) => `transform: translateY(calc(${dragged * k}px + ${(1 - k) * 100}%));`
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
      setTimeout(sheetGone, 0); // state read during teardown can still be the old one
    };
  });

  // Dragging the header down moves the sheet with the finger. Far or fast enough closes it; otherwise it springs back.
  let arrived = false; // the opening slide has finished
  let drag = null; // { id, y, moving, trail: recent [time, y] points }
  let dragged = 0;

  function dragStart(e) {
    if (!arrived || drag || !e.isPrimary || e.button !== 0 || e.target.closest('button')) return;
    drag = { id: e.pointerId, y: e.clientY, moving: false, trail: [[e.timeStamp, e.clientY]] };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function dragMove(e) {
    if (e.pointerId !== drag?.id) return;
    const dy = e.clientY - drag.y;
    drag.trail = [...drag.trail.filter(([at]) => e.timeStamp - at < 100), [e.timeStamp, e.clientY]];
    if (!drag.moving && dy < 6) return; // a tap, or a pull upwards
    drag.moving = true;
    dragged = Math.max(0, dy);
    panel.style.transition = 'none';
    panel.style.transform = `translateY(${dragged}px)`;
  }
  function dragEnd(e) {
    if (e.pointerId !== drag?.id) return;
    const { moving, trail } = drag;
    drag = null;
    if (!moving) return;
    const [at, y] = trail[0];
    const flicked = dragged > 24 && (e.clientY - y) / Math.max(1, e.timeStamp - at) > 0.4; // px per ms; a pause before letting go lowers it
    if (e.type === 'pointerup' && (flicked || dragged > Math.min(160, panel.offsetHeight * 0.35))) {
      closeSheet();
      return;
    }
    dragged = 0;
    panel.style.transition = reducedMotion() ? 'none' : 'transform 220ms var(--ease)';
    panel.style.transform = '';
  }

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

<div class="backdrop" in:dim|global out:dim|global={{ out: true }} onclick={closeSheet} aria-hidden="true"></div>
<div class="panel" class:tall role="dialog" tabindex="-1" aria-modal="true" aria-label={label} bind:this={panel} {onkeydown} in:slide|global out:slide|global={{ out: true }} onintroend={() => (arrived = true)}>
  <div class="top" role="presentation" onpointerdown={dragStart} onpointermove={dragMove} onpointerup={dragEnd} onpointercancel={dragEnd}>
    <div class="grabber" aria-hidden="true"></div>
    <div class="between head">
      <div class="titles">
        {#if eyebrow}<span class="eyebrow-top">{eyebrow}</span>{/if}
        <h2 class="sheet-title">{title}</h2>
      </div>
      <button class="icon-btn" aria-label={t('common.close')} onclick={closeSheet}><Icon name="close" size={16} stroke={2.4} /></button>
    </div>
  </div>
  {@render children()}
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 40; background: var(--scrim); }
  .panel {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; max-width: 560px; margin: 0 auto;
    max-height: calc(100dvh - 40px - var(--safe-top)); overflow-y: auto; overscroll-behavior: contain;
    background: var(--sheet); border-top: 1px solid var(--line); border-radius: 28px 28px 0 0;
    padding: 0 18px calc(24px + var(--safe-bottom)); scroll-padding: 96px 0 24px; display: flex; flex-direction: column; gap: 16px;
    box-shadow: 0 -20px 60px var(--shadow);
  }
  .panel.tall { height: calc(100dvh - 40px - var(--safe-top)); }
  /* Content taller than the sheet scrolls; no row may shrink to make room (rows that scroll sideways would collapse to 0). */
  .panel > :global(*) { flex-shrink: 0; }
  /* Stays in place while the content scrolls under it. touch-action: a finger here drags the sheet instead of scrolling. */
  .top { position: sticky; top: 0; z-index: 2; margin: 0 -18px -8px; padding: 10px 18px 8px; display: flex; flex-direction: column; gap: 16px; background: var(--sheet); touch-action: none; cursor: grab; -webkit-user-select: none; user-select: none; }
  .grabber { width: 40px; height: 5px; border-radius: 3px; background: var(--line-2); align-self: center; flex-shrink: 0; }
  .titles { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
</style>
