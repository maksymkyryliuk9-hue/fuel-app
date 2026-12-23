<script>
  // One message. Keeps its own copy, so it can still fade out after ui.toast is cleared.
  import { fade } from 'svelte/transition';
  import { untrack } from 'svelte';
  import { ui, t, undoToast } from '../lib/ui.svelte.js';

  const { msg, undo } = untrack(() => ui.toast);
</script>

<div class="toast" class:has-undo={undo} out:fade|global={{ duration: 150 }}>
  {msg}{#if undo}<button class="toast-undo" onclick={undoToast}>{t('common.undo')}</button>{/if}
</div>
