<script lang="ts">
  /**
   * RowMenu - a ⋮ button that opens a small menu of actions for one row.
   *
   * Give the entries as <button class="menu-item" role="menuitem"> in the default
   * slot; choosing one closes the menu. The menu is fixed-position, so a panel's
   * edge or a scrolling list never clips it.
   *
   * @prop label - What the button is for, e.g. "More options for Hydro"
   */
  import { onMount, onDestroy, tick } from 'svelte';

  export let label: string;
  export let disabled = false;

  let open = false;
  let containerEl: HTMLDivElement | null = null;
  let buttonEl: HTMLButtonElement | null = null;
  let panelEl: HTMLDivElement | null = null;
  let menuStyle = '';

  const GAP = 4;
  const ESTIMATED_HEIGHT = 120;

  // Where the button was when the menu was placed
  let anchor = { top: 0, right: 0 };

  // Below the button, right edges aligned; above it when there is no room below.
  // Measured against the page area without its scrollbars, which is what a fixed
  // position counts from; the window's own width would shift the menu by a scrollbar.
  function place(menuHeight: number) {
    if (!buttonEl) return;
    const rect = buttonEl.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    anchor = { top: rect.top, right: rect.right };
    const right = clientWidth - rect.right;
    menuStyle =
      rect.bottom + GAP + menuHeight > clientHeight
        ? `bottom: ${clientHeight - rect.top + GAP}px; right: ${right}px;`
        : `top: ${rect.bottom + GAP}px; right: ${right}px;`;
  }

  async function toggle(event: MouseEvent) {
    event.stopPropagation();
    if (open) {
      open = false;
      return;
    }
    place(ESTIMATED_HEIGHT);
    open = true;
    await tick();
    if (panelEl) place(panelEl.offsetHeight);
  }

  function handleClickOutside(event: MouseEvent) {
    if (open && containerEl && !containerEl.contains(event.target as Node)) open = false;
  }

  // The menu doesn't follow the page, so close it once its button has moved. A scroll
  // event that leaves the button where it was is ignored: one arrives right after the
  // click when the page was still settling from a scroll, and it used to shut the menu
  // the moment it opened.
  function handleScroll() {
    if (!open || !buttonEl) return;
    const rect = buttonEl.getBoundingClientRect();
    if (Math.abs(rect.top - anchor.top) > 1 || Math.abs(rect.right - anchor.right) > 1) {
      open = false;
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (open && event.key === 'Escape') {
      event.stopPropagation();
      open = false;
      buttonEl?.focus();
    }
  }

  onMount(() => {
    document.addEventListener('click', handleClickOutside);
    window.addEventListener('scroll', handleScroll, true);
  });

  onDestroy(() => {
    document.removeEventListener('click', handleClickOutside);
    window.removeEventListener('scroll', handleScroll, true);
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="row-menu" bind:this={containerEl} on:keydown={handleKeydown}>
  <button
    type="button"
    class="icon-btn"
    bind:this={buttonEl}
    on:click={toggle}
    {disabled}
    aria-label={label}
    title="More options"
    aria-haspopup="true"
    aria-expanded={open}
  >
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="12" cy="19" r="1.75" />
    </svg>
  </button>

  {#if open}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div
      class="menu row-menu-panel"
      role="menu"
      tabindex="-1"
      style={menuStyle}
      bind:this={panelEl}
      on:click={() => (open = false)}
    >
      <slot />
    </div>
  {/if}
</div>

<style>
  .row-menu {
    position: relative;
    display: inline-flex;
  }

  .row-menu-panel {
    position: fixed;
    z-index: var(--z-dropdown);
  }
</style>
