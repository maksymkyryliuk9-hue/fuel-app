<script>
  import Screen from '../components/Screen.svelte';
  import Seg from '../components/Seg.svelte';
  import Icon from '../components/Icon.svelte';
  import { db, exportBackup, importBackup, eraseAll, forgetMemory, clearMemory, VERSION } from '../lib/store.svelte.js';
  import { t, fmt, toast, osReducedMotion, openSheet } from '../lib/ui.svelte.js';
  import { buildMemory } from '../lib/memory.js';
  import { LANGS } from '../lib/i18n.js';
  import { iso } from '../lib/dates.js';
  import { isNative, shareText } from '../lib/native.js';

  let { active } = $props();
  const s = $derived(db.settings);

  const FONTS = [
    { id: 'manrope', name: 'Manrope', stack: "'Manrope Variable', system-ui, sans-serif" },
    { id: 'inter', name: 'Inter', stack: "'Inter Variable', system-ui, sans-serif" },
    { id: 'system', name: 'SF Pro', stack: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif" },
    { id: 'dm', name: 'DM Sans', stack: "'DM Sans Variable', system-ui, sans-serif" }
  ];
  const SIZES = ['S', 'M', 'L', 'XL'];

  async function doExport() {
    const text = exportBackup();
    const name = `fuel-backup-${iso()}.json`;
    if (isNative()) {
      await shareText(name, text).catch(() => toast(t('settings.exportFail')));
      return;
    }
    const file = new File([text], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        return;
      } catch (e) {
        if (e?.name === 'AbortError') return;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  let fileInput;
  async function doImport(e) {
    const f = e.currentTarget.files?.[0];
    if (!f) return;
    const ok = importBackup(await f.text());
    toast(ok ? t('settings.importDone') : t('settings.importFail'));
    e.currentTarget.value = '';
  }

  const memory = $derived(buildMemory(db.days, db.memoryHidden));
  let showAllUsual = $state(false);
  const usualShown = $derived(showAllUsual ? memory.usual : memory.usual.slice(0, 6));

  function doClearMemory() {
    if (!confirm(t('memory.clearConfirm'))) return;
    clearMemory();
    toast(t('memory.cleared'));
  }

  function doErase() {
    if (confirm(t('settings.resetConfirm'))) eraseAll();
  }
</script>

<Screen {active} id="settings" label={t('tab.settings')}>
  <header class="titles rise" style="--i:0">
    <p class="eyebrow-top">{t('settings.eyebrow')}</p>
    <h1 class="page-title">{t('tab.settings')}</h1>
  </header>

  <h2 class="section rise" style="--i:1"><span class="num">01</span><span class="rule"></span><span>{t('settings.text')}</span></h2>
  <section class="card rise" style="--i:1" aria-label={t('settings.size')}>
    <div class="card-body">
      <div class="between"><span class="label h">{t('settings.size')}</span><span class="label muted">{{ S: 90, M: 100, L: 110, XL: 120 }[s.size]}%</span></div>
      <Seg options={SIZES.map((k, i) => ({ value: k, label: 'Aa', aria: t('settings.sizeAria', { size: k }), style: `text-transform:none; font-family:var(--body); font-weight:800; font-size:${0.75 + i * 0.15}em` }))} value={s.size} onchange={(v) => (db.settings.size = v)} label={t('settings.size')} />
      <div class="preview">
        <span class="pv label">{t('settings.preview', { pct: 61 })}</span>
        <span class="note">{t('settings.previewSub')}</span>
      </div>
    </div>
  </section>

  <section class="card list rise" style="--i:2" aria-label={t('settings.bodyFont')}>
    <span class="label h lh">{t('settings.bodyFont')}</span>
    {#each FONTS as f (f.id)}
      <button class="opt" aria-pressed={s.font === f.id} onclick={() => (db.settings.font = f.id)}>
        <span class="optt"><span style="font-family:{f.stack}" class="fname">{f.name}</span><span class="note">{t('settings.font.' + f.id)}</span></span>
        <span class="radio" class:on={s.font === f.id}>{#if s.font === f.id}<Icon name="check" size={14} stroke={3} />{/if}</span>
      </button>
    {/each}
  </section>

  <section class="card rise" style="--i:3" aria-label={t('settings.pageTitles')}>
    <div class="card-body">
      <span class="label h">{t('settings.pageTitles')}</span>
      <div class="grid2">
        {#each [['wide', "'Archivo Variable', 'Unbounded Variable', sans-serif", '125%', 900], ['condensed', "'Oswald Variable', sans-serif", '100%', 700]] as [k, fam, st, wt] (k)}
          <button class="pick" aria-pressed={s.titleStyle === k} onclick={() => (db.settings.titleStyle = k)}>
            <span style="font-family:{fam}; font-stretch:{st}; font-weight:{wt}" class="pick-big">{t('tab.fuel')}</span>
            <span class="note">{t('settings.title.' + k)}</span>
          </button>
        {/each}
      </div>
      <span class="label h">{t('settings.labels')}</span>
      <Seg options={[{ value: 'oswald', label: t('settings.labels.oswald') }, { value: 'body', label: t('settings.labels.body') }]} value={s.labelFont} onchange={(v) => (db.settings.labelFont = v)} label={t('settings.labels')} />
    </div>
  </section>

  <h2 class="section rise" style="--i:4"><span class="num">02</span><span class="rule"></span><span>{t('settings.motion')}</span></h2>
  <section class="card rise" style="--i:4" aria-label={t('settings.motion')}>
    <div class="card-body">
      <Seg options={['auto', 'full', 'reduced'].map((m) => ({ value: m, label: t('settings.motion.' + m) }))} value={s.motion} onchange={(v) => (db.settings.motion = v)} label={t('settings.motion')} />
      <p class="note">
        {s.motion === 'auto'
          ? t('settings.motion.noteAuto', { state: t(osReducedMotion() ? 'settings.motion.off' : 'settings.motion.on') })
          : t('settings.motion.note' + (s.motion === 'full' ? 'Full' : 'Reduced'))}
      </p>
    </div>
  </section>

  <h2 class="section rise" style="--i:5"><span class="num">03</span><span class="rule"></span><span>{t('settings.language')}</span></h2>
  <section class="card list rise" style="--i:5" aria-label={t('settings.language')}>
    {#each Object.entries(LANGS) as [code, name] (code)}
      <button class="opt" aria-pressed={s.lang === code} lang={code} onclick={() => (db.settings.lang = code)}>
        <span class="label fname up">{name}</span>
        {#if s.lang === code}<span class="check"><Icon name="check" size={20} stroke={2.6} /></span>{/if}
      </button>
    {/each}
  </section>

  <h2 class="section rise" style="--i:6"><span class="num">04</span><span class="rule"></span><span>{t('settings.data')}</span></h2>
  <section class="card rise" style="--i:6" aria-label={t('settings.data')}>
    <div class="card-body">
      <p class="note">{t('settings.storageNote')}</p>
      <div class="grid2">
        <button class="btn small" onclick={doExport}><Icon name="download" size={16} />{t('settings.export')}</button>
        <button class="btn small" onclick={() => fileInput.click()}><Icon name="upload" size={16} />{t('settings.import')}</button>
      </div>
      <input bind:this={fileInput} type="file" accept="application/json,.json" class="sr-only" tabindex="-1" aria-hidden="true" onchange={doImport} />
      {#if !isNative()}
        <label class="field">
          <span class="label h">{t('settings.accessCode')}</span>
          <input type="password" autocomplete="off" bind:value={db.settings.accessCode} />
          <span class="note">{t('settings.accessCodeHelp')}</span>
        </label>
      {/if}
      <button class="btn small danger" onclick={doErase}>{t('settings.reset')}</button>
    </div>
  </section>

  <h2 class="section rise" style="--i:7"><span class="num">05</span><span class="rule"></span><span>{t('memory.title')}</span></h2>
  <section class="card rise" style="--i:7" aria-label={t('memory.title')}>
    <div class="card-body">
      <p class="note">{t('memory.intro')} <button class="link" onclick={() => openSheet('memoryInfo')}>{t('memory.howItWorks')}</button></p>
      {#if !memory.usual.length && !memory.corrections.length}
        <p class="note empty">{t('memory.empty')}</p>
      {/if}
      {#if memory.corrections.length}
        <span class="label h">{t('memory.corrections')}</span>
        <ul class="mem">
          {#each memory.corrections as c (c.id)}
            <li>
              <span class="optt">
                <span class="mname">{c.title}</span>
                {#if c.note}<span class="note">{c.note}</span>{/if}
                {#if c.portion}<span class="note">{t('memory.portion', { x: fmt().one(c.portion) })}</span>{/if}
              </span>
              <button class="forget" aria-label={t('memory.forget', { name: c.title })} onclick={() => forgetMemory('notes', c.id)}><Icon name="close" size={16} /></button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if memory.usual.length}
        <span class="label h">{t('memory.usual')}</span>
        <ul class="mem">
          {#each usualShown as u (u.code)}
            <li>
              <span class="optt">
                <span class="mname">{u.name}</span>
                <span class="note">{[t('memory.picked', { n: u.count }), u.typical ? `~${fmt().int(u.typical)} ${u.unit}` : '', u.store].filter(Boolean).join(' · ')}</span>
              </span>
              <button class="forget" aria-label={t('memory.forget', { name: u.name })} onclick={() => forgetMemory('products', u.code)}><Icon name="close" size={16} /></button>
            </li>
          {/each}
        </ul>
        {#if memory.usual.length > 6}
          <button class="btn small" onclick={() => (showAllUsual = !showAllUsual)}>{showAllUsual ? t('memory.showLess') : t('memory.showAll', { n: memory.usual.length })}</button>
        {/if}
      {/if}
      {#if memory.usual.length || memory.corrections.length}
        <button class="btn small danger" onclick={doClearMemory}>{t('memory.clear')}</button>
      {/if}
    </div>
  </section>

  <button class="card policy rise" style="--i:7" onclick={() => openSheet('policy')}>
    <span class="label h">{t('settings.policy')}</span>
    <Icon name="chevR" size={18} />
  </button>

  <h2 class="section rise" style="--i:8"><span class="num">06</span><span class="rule"></span><span>{t('settings.comingNext')}</span></h2>
  <div class="grid3 rise" style="--i:8">
    {#each ['accent', 'units', 'sync'] as k (k)}
      <div class="dashed soon"><span class="label h">{t('settings.next.' + k)}</span><span class="note">{t('settings.next.' + k + 'Sub')}</span></div>
    {/each}
  </div>
  <p class="note ver">{t('settings.version', { v: VERSION })}</p>
</Screen>

<style>
  .titles { display: flex; flex-direction: column; gap: 6px; }
  .h { font-size: 1em; font-weight: 600; text-transform: uppercase; }
  .preview { background: var(--bg); border: 1px solid var(--line); border-radius: 18px; padding: 14px; display: flex; flex-direction: column; gap: 4px; }
  .pv { font-size: 1.5em; font-weight: 700; text-transform: uppercase; line-height: 1; }
  .list { padding: 4px 16px; display: flex; flex-direction: column; }
  .lh { padding: 12px 0 6px; }
  .opt { min-height: 56px; padding: 8px 0; border: 0; border-top: 1px solid var(--line); background: transparent; display: flex; align-items: center; justify-content: space-between; gap: 12px; text-align: left; }
  .list .opt:first-of-type:not(:nth-child(2)) { border-top: 0; }
  .optt { display: flex; flex-direction: column; gap: 2px; }
  .fname { font-size: 1.0625em; font-weight: 700; }
  .up { text-transform: uppercase; font-weight: 600; }
  .radio { width: 24px; height: 24px; border-radius: 12px; border: 2px solid var(--line-2); display: inline-flex; align-items: center; justify-content: center; color: var(--accent-ink); flex-shrink: 0; transition: background-color 0.3s, border-color 0.3s; }
  .radio.on { background: var(--accent); border-color: var(--accent); }
  .check { color: var(--accent); display: inline-flex; }
  .pick { min-height: 68px; border-radius: 18px; border: 1.5px solid var(--line); background: var(--bg); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; transition: border-color 0.3s; }
  .pick[aria-pressed='true'] { border-color: var(--accent); }
  .pick-big { font-size: 1.25em; text-transform: uppercase; line-height: 1; }
  .small { min-height: 48px; font-size: 0.8125em; padding: 0 12px; }
  .danger { color: var(--warn-text); border-color: var(--warn-a50); }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field input { min-height: 48px; border-radius: 14px; border: 1px solid var(--line-2); background: var(--bg); padding: 0 14px; font-size: 1em; }
  .soon { padding: 12px; display: flex; flex-direction: column; gap: 4px; border-radius: 18px; }
  .soon .h { font-size: 0.9375em; color: var(--text); }
  .ver { text-align: center; }
  .policy { margin-top: 8px; min-height: 48px; width: 100%; padding: 0 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; text-align: left; color: var(--text); }
  .policy .h { font-size: 0.875em; }
  .mem { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .mem li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 0; border-top: 1px solid var(--line); }
  .mem li:first-child { border-top: 0; }
  .mname { font-weight: 700; }
  .forget { width: 44px; height: 44px; border-radius: 22px; border: 1px solid var(--line-2); background: transparent; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; color: var(--muted); }
  .empty { font-style: italic; }
  .link { border: 0; background: none; padding: 0; font: inherit; color: var(--accent); font-weight: 700; text-decoration: underline; text-underline-offset: 2px; min-height: 24px; }
</style>
