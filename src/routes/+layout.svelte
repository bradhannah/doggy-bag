<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import '$lib/styles/controls.css';
  import '$lib/styles/ledger.css';
  import Navigation from '../components/Navigation.svelte';
  import ToastContainer from '../components/shared/ToastContainer.svelte';
  import Spinner from '../components/shared/Spinner.svelte';
  import SplashScreen from '../components/SplashScreen.svelte';
  import { isTauri, loadZoom, zoomIn, zoomOut, resetZoom } from '../stores/settings';
  import { navCollapsed } from '../stores/ui';
  import { initializeTheme } from '../stores/theme';
  import { setApiPort, apiClient } from '../lib/api/client';
  import { createLogger } from '../lib/logger';

  const log = createLogger('Layout');

  // Initialize theme system immediately (before mount to prevent flash)
  if (typeof window !== 'undefined') {
    initializeTheme();
  }

  let backendReady = false;
  let backendError: string | null = null;
  let unlistenReady: (() => void) | null = null;
  let unlistenError: (() => void) | null = null;

  // Splash screen state (Tauri desktop only)
  const SPLASH_MIN_DURATION = 4000; // 4 seconds minimum
  const inTauriMode = isTauri();
  let showSplash = inTauriMode;
  let splashFadeOut = false;
  let splashMinTimeElapsed = false;
  let splashStatus = 'Starting up...';
  let appVersion = '';

  // Handle keyboard shortcuts for zoom (Ctrl+/-/0)
  function handleKeydown(event: KeyboardEvent) {
    // Only handle zoom shortcuts in Tauri
    if (!isTauri()) return;

    const isMod = event.ctrlKey || event.metaKey;
    if (!isMod) return;

    // Zoom in: Ctrl/Cmd + = or Ctrl/Cmd + +
    if (event.key === '=' || event.key === '+') {
      event.preventDefault();
      zoomIn();
    }
    // Zoom out: Ctrl/Cmd + -
    else if (event.key === '-') {
      event.preventDefault();
      zoomOut();
    }
    // Reset zoom: Ctrl/Cmd + 0
    else if (event.key === '0') {
      event.preventDefault();
      resetZoom();
    }
  }

  // Fetch version from backend API
  async function fetchVersion() {
    try {
      const response = (await apiClient.get('/api/version')) as { current: string };
      appVersion = response.current;
    } catch (err) {
      log.warn('Failed to fetch version:', err);
      appVersion = ''; // Will show "..." in splash
    }
  }

  // Check if splash screen can be dismissed
  function checkSplashDismiss() {
    if (!showSplash || splashFadeOut) return;

    if (splashMinTimeElapsed && backendReady) {
      // Update status before fade
      splashStatus = 'Almost ready...';

      // Start fade out animation
      splashFadeOut = true;

      // Hide splash after fade completes (500ms)
      setTimeout(() => {
        showSplash = false;
      }, 500);
    }
  }

  // Update splash status based on current state
  function updateSplashStatus() {
    if (!showSplash) return;

    if (backendError) {
      splashStatus = 'Connection failed. Retrying...';
    } else if (backendReady && !splashMinTimeElapsed) {
      splashStatus = 'Almost ready...';
    } else if (!backendReady) {
      splashStatus = 'Connecting to backend...';
    }
  }

  onMount(async () => {
    // Load zoom setting on startup (applies zoom in Tauri)
    await loadZoom();

    // Add keyboard listener for zoom shortcuts
    window.addEventListener('keydown', handleKeydown);

    // In browser dev mode, backend is always ready (no splash screen)
    if (!isTauri()) {
      backendReady = true;
      return;
    }

    // Start minimum splash timer (Tauri only)
    if (showSplash) {
      // Update status after 1 second to show "Connecting..."
      setTimeout(() => {
        if (!backendReady && showSplash) {
          updateSplashStatus();
        }
      }, 1000);

      // Set minimum time elapsed after SPLASH_MIN_DURATION
      setTimeout(() => {
        splashMinTimeElapsed = true;
        checkSplashDismiss();
      }, SPLASH_MIN_DURATION);
    }

    try {
      const { listen } = await import('@tauri-apps/api/event');
      const { invoke } = await import('@tauri-apps/api/core');

      // Listen for sidecar ready event (payload contains port number)
      unlistenReady = await listen<number>('sidecar-ready', async (event) => {
        const port = event.payload;
        log.info(`Sidecar is ready on port: ${port}`);
        setApiPort(port);
        backendReady = true;
        updateSplashStatus();

        // Fetch version from API
        await fetchVersion();

        checkSplashDismiss();
      });

      // Listen for sidecar error event
      unlistenError = await listen('sidecar-error', (event) => {
        log.error('Sidecar error:', event.payload);
        backendError = event.payload as string;
        updateSplashStatus();
      });

      // Check if we missed the sidecar-ready event (race condition)
      // Poll for the port - sidecar may have started before listener was ready
      const checkPort = async () => {
        for (let i = 0; i < 30; i++) {
          if (backendReady) return; // Already got the event

          try {
            const port = await invoke<number | null>('get_sidecar_port');
            if (port) {
              log.info(`Got port from Tauri command: ${port}`);
              setApiPort(port);
              backendReady = true;
              updateSplashStatus();

              // Fetch version from API
              await fetchVersion();

              checkSplashDismiss();
              return;
            }
          } catch {
            // Command not available yet, keep polling
          }

          await new Promise((resolve) => setTimeout(resolve, 200));
        }

        // Timeout - show error
        if (!backendReady) {
          backendError = 'Backend failed to start (timeout)';
          updateSplashStatus();
        }
      };

      // Start polling in background
      checkPort();
    } catch (e) {
      log.error('Failed to set up Tauri listeners:', e);
      // Fallback: assume backend is ready
      backendReady = true;
      checkSplashDismiss();
    }
  });

  onDestroy(() => {
    window.removeEventListener('keydown', handleKeydown);
    unlistenReady?.();
    unlistenError?.();
  });
</script>

{#if showSplash && inTauriMode}
  <SplashScreen status={splashStatus} version={appVersion} visible={true} fadeOut={splashFadeOut} />
{/if}

{#if !backendReady && inTauriMode && !showSplash}
  <!-- Error state shown only after splash is dismissed (if backend still failing) -->
  <div class="loading-overlay">
    <div class="loading-content">
      {#if backendError}
        <div class="error-icon">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2" />
            <path d="M12 8V12" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            <circle cx="12" cy="16" r="1" fill="currentColor" />
          </svg>
        </div>
        <h2>Failed to Start Backend</h2>
        <p>{backendError}</p>
        <p class="hint">Please restart the app or check the logs.</p>
      {:else}
        <Spinner size={48} label="Starting Doggy Bag..." />
      {/if}
    </div>
  </div>
{:else if backendReady || !inTauriMode}
  <div class="app-layout" class:sidebar-collapsed={$navCollapsed}>
    <Navigation />
    <main class="main-content">
      <slot />
    </main>
  </div>
{/if}

<ToastContainer />

<style>
  :global(:is(button, a, input, select, textarea, [tabindex]):focus-visible) {
    outline: calc(var(--space-1) / 2) solid var(--border-focus);
    outline-offset: calc(var(--space-1) / 2);
  }
  :global(:root) {
    /* Typography: the platform UI font, with fixed-width digits so amounts line up */
    font-family:
      -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, Roboto, 'Helvetica Neue', Arial,
      sans-serif;
    font-size: 16px;
    line-height: 1.5;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    accent-color: var(--accent);

    /* Base Colors - Use CSS variables set by theme system, with fallbacks */
    color: var(--text-primary, #e4e4e7);
    background-color: var(--bg-base, #0f0f1a);

    font-synthesis: none;
    text-rendering: optimizeLegibility;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    -webkit-text-size-adjust: 100%;

    /* ========================================
       DESIGN TOKENS - Responsive Layout System
       ======================================== */

    /* Spacing Scale */
    --space-1: 4px;
    --space-2: 8px;
    --space-3: 12px;
    --space-4: 16px;
    --space-5: 20px;
    --space-6: 24px;
    --space-8: 32px;

    /* Layout Widths - Sidebars */
    --sidebar-width: 220px;
    --summary-sidebar-width: 260px;
    --tab-sidebar-width: 200px;

    /* Layout Widths - Overlays */
    --drawer-width: 400px;
    --modal-width: 500px;
    --modal-width-sm: 400px;

    /* Content Max Widths */
    --content-max-sm: 800px; /* Settings */
    --content-max-md: 1200px; /* Manage Months */
    --content-max-lg: 1800px; /* Details View */
    --content-max-setup: 900px; /* Dashboard, Entity Configuration */

    /* Content Min Widths */
    --main-content-min: 600px; /* Minimum width for main content column in Details View */

    /* Panel Widths - Bills/Income sections */
    --panel-width-medium: 660px; /* Fixed width in Medium mode */
    --panel-width-min-wide: 720px; /* Minimum width in Wide mode */

    /* Single Column Mode - 2/3 of total 2-column width */
    --panel-width-single-medium: 880px; /* 2/3 of (2 × 660px) = 880px */
    --panel-width-single-wide: 960px; /* 2/3 of (2 × 720px) = 960px */

    /* Content Padding */
    --content-padding: 24px;
    --content-padding-mobile: 16px;

    /* Font Sizes */
    --font-size-2xs: 0.6875rem; /* 11px: badges, column labels */
    --font-size-xs: 0.75rem; /* 12px: captions, hints */
    --font-size-sm: 0.8125rem; /* 13px: secondary text, table rows */
    --font-size-md: 0.875rem; /* 14px: body text, controls */
    --font-size-lg: 1rem; /* 16px: emphasis, section titles */
    --font-size-xl: 1.375rem; /* 22px: page titles */

    /* Component Sizes: every control in a row shares one of two heights */
    --control-height: 36px;
    --control-height-sm: 28px; /* rows, inline edits, icon buttons */
    --button-height: var(--control-height);
    --button-height-sm: var(--control-height-sm);
    --input-height: var(--control-height);
    --icon-button-size: var(--control-height-sm);
    --badge-height: 20px;
    --header-height: 56px; /* sticky month bar */

    /* Border Radius */
    --radius-xs: 4px;
    --radius-sm: 6px;
    --radius-md: 8px;
    --radius-lg: 12px;
    --radius-xl: 16px;
    --radius-pill: 999px;

    /* Elevation */
    --shadow-sm: 0 1px 2px var(--shadow-light);
    --shadow-md: 0 var(--space-1) var(--space-3) var(--shadow-medium);
    --shadow-lg: 0 var(--space-6) var(--space-8) var(--shadow-heavy);

    /* Stacking order */
    --z-sticky: 100;
    --z-dropdown: 900;
    --z-drawer: 1000;
    --z-modal: 1100;
    --z-dialog: 1150; /* confirmations opened from a modal */
    --z-toast: 1200;
    --z-splash: 1300;

    /* Budget ledger columns (label | expected | paid | actions), shared by every
       Budget row so amounts line up across categories, items and payments */
    --ledger-amount-width: 6rem;
    --ledger-actions-width: var(--icon-button-size); /* one ⋮ per row */

    /* Section Gaps */
    --section-gap: 24px;
    --card-gap: 16px;
    --form-field-gap: 16px;

    /* Sidebar Collapsed Width */
    --sidebar-collapsed-width: 60px;
  }

  /* Native controls (date pickers, scrollbars) follow the active theme, not the OS */
  :global(:root[data-theme-is-dark='true']) {
    color-scheme: dark;
  }

  :global(:root[data-theme-is-dark='false']) {
    color-scheme: light;
  }

  :global(body) {
    margin: 0;
    padding: 0;
    min-height: 100vh;
  }

  :global(*) {
    box-sizing: border-box;
  }

  /* Controls use the page font instead of the browser's control font */
  :global(:where(button, input, select, textarea)) {
    font-family: inherit;
    font-size: var(--font-size-md);
  }

  /* One height for every text field and select. :where() keeps specificity at
     zero, so a component opts into the compact size with .control-sm. */
  :global(
    :where(
      select,
      input:not([type='checkbox'], [type='radio'], [type='range'], [type='color'], [type='file'])
    )
  ) {
    height: var(--control-height) !important;
    min-height: 0 !important;
    padding-top: 0 !important;
    padding-bottom: 0 !important;
    box-sizing: border-box;
  }

  :global(.control-sm) {
    height: var(--control-height-sm) !important;
  }

  :global(:where(input[type='checkbox'], input[type='radio'])) {
    width: 1rem;
    height: 1rem;
    margin: 0;
    flex-shrink: 0;
  }

  :global(textarea) {
    box-sizing: border-box;
  }

  .loading-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: var(--bg-base);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: var(--z-splash);
  }

  .loading-content {
    text-align: center;
    max-width: 400px;
    padding: 32px;
  }

  .loading-content h2 {
    color: var(--text-primary);
    font-size: 1.25rem;
    margin: 24px 0 8px;
  }

  .loading-content p {
    color: var(--text-secondary);
    margin: 0;
  }

  .loading-content .hint {
    margin-top: 16px;
    font-size: 0.875rem;
  }

  .error-icon {
    color: var(--error);
  }

  .app-layout {
    display: flex;
    min-height: 100vh;
  }

  .main-content {
    flex: 1;
    min-width: 0;
    margin-left: var(--sidebar-width);
    padding: 0;
    min-height: 100vh;
    transition: margin-left 0.2s ease;
  }

  .sidebar-collapsed .main-content {
    margin-left: var(--sidebar-collapsed-width);
  }
</style>
