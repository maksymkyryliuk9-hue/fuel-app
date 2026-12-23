<script>
  import Fuel from './screens/Fuel.svelte';
  import Stats from './screens/Stats.svelte';
  import Trends from './screens/Trends.svelte';
  import Settings from './screens/Settings.svelte';
  import Toast from './components/Toast.svelte';
  import TabBar from './components/TabBar.svelte';
  import EditorSheet from './sheets/EditorSheet.svelte';
  import TargetSheet from './sheets/TargetSheet.svelte';
  import WeighSheet from './sheets/WeighSheet.svelte';
  import WeekSheet from './sheets/WeekSheet.svelte';
  import AddFoodSheet from './sheets/AddFoodSheet.svelte';
  import MemoryInfoSheet from './sheets/MemoryInfoSheet.svelte';
  import PolicySheet from './sheets/PolicySheet.svelte';
  import SaveMealSheet from './sheets/SaveMealSheet.svelte';
  import SavedMealsSheet from './sheets/SavedMealsSheet.svelte';
  import ImportSheet from './sheets/ImportSheet.svelte';
  import DataBanner from './components/DataBanner.svelte';
  import SetupSheet from './sheets/SetupSheet.svelte';
  import { db } from './lib/store.svelte.js';
  import { ui, reducedMotion } from './lib/ui.svelte.js';

  const FONTS = {
    manrope: "'Manrope Variable', system-ui, sans-serif",
    inter: "'Inter Variable', system-ui, sans-serif",
    system: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif",
    dm: "'DM Sans Variable', system-ui, sans-serif"
  };
  const SCALE = { S: 0.9, M: 1, L: 1.1, XL: 1.2 };

  // Settings live as CSS variables on <html>, so changing one restyles without re-rendering components.
  $effect(() => {
    const r = document.documentElement;
    const s = db.settings;
    const body = FONTS[s.font] || FONTS.manrope;
    r.style.setProperty('--body', body);
    r.style.setProperty('--label', s.labelFont === 'body' ? body : "'Oswald Variable', 'Arial Narrow', sans-serif");
    const wide = s.titleStyle !== 'condensed';
    r.style.setProperty('--title', wide ? "'Archivo Variable', 'Unbounded Variable', 'Arial Black', sans-serif" : "'Oswald Variable', 'Arial Narrow', sans-serif");
    r.style.setProperty('--title-stretch', wide ? '125%' : '100%');
    r.style.setProperty('--title-weight', wide ? '900' : '700');
    r.style.setProperty('--title-size', wide ? (s.lang === 'ru' ? '2em' : '2.375em') : '3em');
    r.style.setProperty('--title-track', wide ? '0' : '-0.01em');
    r.style.fontSize = 100 * (SCALE[s.size] || 1) + '%'; // a percentage, so the browser's own text size counts too
    r.lang = s.lang;
    r.classList.toggle('reduce', reducedMotion());
  });
</script>

<!-- Inert until a closing sheet has left, so the second tap of a double tap can't land on the page. -->
<div class="app" inert={ui.covered}>
  <DataBanner />
  <Fuel active={ui.tab === 'fuel'} />
  <Stats active={ui.tab === 'stats'} />
  <Trends active={ui.tab === 'trends'} />
  <Settings active={ui.tab === 'settings'} />
</div>

<TabBar />

{#if ui.sheet?.kind === 'edit'}
  {#key ui.sheet}<EditorSheet opts={ui.sheet} />{/key}
{:else if ui.sheet?.kind === 'weigh'}
  {#key ui.sheet}<WeighSheet opts={ui.sheet} />{/key}
{:else if ui.sheet?.kind === 'target'}
  <TargetSheet />
{:else if ui.sheet?.kind === 'week'}
  <WeekSheet opts={ui.sheet} />
{:else if ui.sheet?.kind === 'add'}
  {#key ui.sheet}<AddFoodSheet opts={ui.sheet} />{/key}
{:else if ui.sheet?.kind === 'memoryInfo'}
  <MemoryInfoSheet />
{:else if ui.sheet?.kind === 'policy'}
  <PolicySheet />
{:else if ui.sheet?.kind === 'saveMeal'}
  <SaveMealSheet opts={ui.sheet} />
{:else if ui.sheet?.kind === 'savedMeals'}
  <SavedMealsSheet opts={ui.sheet} />
{:else if ui.sheet?.kind === 'import'}
  <ImportSheet opts={ui.sheet} />
{:else if ui.sheet?.kind === 'setup'}
  <SetupSheet />
{/if}

<!-- Always mounted, so screen readers announce each message when its text appears. -->
<div class="toast-region" class:shielded={ui.covered && !ui.sheet} role="status" aria-live="polite">
  {#if ui.toast}{#key ui.toast.id}<Toast />{/key}{/if}
</div>
