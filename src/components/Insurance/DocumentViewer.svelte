<script lang="ts">
  /**
   * DocumentViewer - Shows one of a claim's documents inside the app, beside the
   * claim, with a tab for each of its other documents.
   *
   * PDFs are drawn by the window's own PDF viewer in a frame, images as images.
   * Both are sized by width, so zooming is a wider page in a scrolling stage.
   *
   * @prop claim - The claim whose documents are shown
   * @prop documentId - The document on screen
   */
  import type { InsuranceClaim } from '../../types/insurance';
  import { getDocumentUrl } from '../../stores/insurance-claims';
  import { openInBrowser, saveToDownloads } from '../../stores/claim-documents';
  import { createEventDispatcher } from 'svelte';
  import { documentKind, documentLabels } from '$lib/insurance/documents';

  export let claim: InsuranceClaim;
  export let documentId: string;

  const dispatch = createEventDispatcher<{ select: string; close: void }>();

  const ZOOM_STEPS = [50, 75, 100, 125, 150, 200, 300];
  let zoom = 100;
  let failed = false;
  let saving = false;

  $: current = claim.documents.find((d) => d.id === documentId);
  $: labels = documentLabels(claim);
  $: kind = current ? documentKind(current) : 'other';
  $: url = current ? getDocumentUrl(claim.id, current.id) : '';
  // A browser's PDF viewer brings its own toolbar and page list; the page is enough here
  $: pdfUrl = `${url}#toolbar=0&navpanes=0`;
  // A different document starts at fit-to-width again
  $: if (documentId) resetView();

  function resetView() {
    zoom = 100;
    failed = false;
  }

  function step(direction: 1 | -1) {
    const index = ZOOM_STEPS.indexOf(zoom) + direction;
    zoom = ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, index))];
  }

  async function download() {
    if (!current) return;
    saving = true;
    try {
      await saveToDownloads(claim.id, [current]);
    } finally {
      saving = false;
    }
  }

  // Escape goes back to the claims, unless a dialog or a menu is using it
  function handleKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (document.querySelector('[role="dialog"], [role="menu"]')) return;
    dispatch('close');
  }
</script>

<svelte:window on:keydown={handleKeydown} />

<section class="viewer" aria-label="Document viewer">
  <header class="viewer-header">
    <button class="btn btn-sm btn-ghost back" on:click={() => dispatch('close')}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M19 12H5m0 0l6-6m-6 6l6 6"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      Back
    </button>
    <div class="tabs" role="tablist" aria-label="Documents on this claim">
      {#each claim.documents as doc (doc.id)}
        <button
          role="tab"
          aria-selected={doc.id === documentId}
          title={doc.original_filename}
          on:click={() => dispatch('select', doc.id)}
        >
          {labels[doc.id]}
        </button>
      {/each}
    </div>
    <div class="viewer-actions">
      <button
        class="icon-btn"
        on:click={download}
        disabled={!current || saving}
        aria-label="Download this document"
        title="Save a copy in Downloads"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 3v12m0 0l-5-5m5 5l5-5M4 21h16"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <button
        class="icon-btn"
        on:click={() => current && openInBrowser(claim.id, current)}
        disabled={!current}
        aria-label="Open this document in your browser"
        title="Open in browser"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <button
        class="icon-btn"
        on:click={() => dispatch('close')}
        aria-label="Close document"
        title="Close"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M18 6L6 18M6 6l12 12"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </div>
  </header>

  <div class="stage">
    <div class="scroller">
      {#if !current}
        <p class="message">This document is no longer on the claim.</p>
      {:else if kind === 'pdf'}
        {#key current.id}
          <iframe class="page" src={pdfUrl} title={current.original_filename} style="width: {zoom}%"
          ></iframe>
        {/key}
      {:else if kind === 'image' && !failed}
        <img
          class="page"
          src={url}
          alt={current.original_filename}
          style="width: {zoom}%"
          on:error={() => (failed = true)}
        />
      {:else}
        <div class="message">
          <p>
            {failed
              ? 'This document could not be loaded.'
              : 'This kind of file cannot be shown here.'}
          </p>
          <button class="btn btn-sm btn-secondary" on:click={download} disabled={saving}>
            Download it
          </button>
        </div>
      {/if}
    </div>

    {#if current && kind !== 'other' && !failed}
      <div class="zoom" role="group" aria-label="Zoom">
        <button
          class="icon-btn"
          on:click={() => step(-1)}
          disabled={zoom === ZOOM_STEPS[0]}
          aria-label="Zoom out"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
        </button>
        <button
          class="zoom-value"
          on:click={() => (zoom = 100)}
          title="Fit to width"
          aria-label="Zoom {zoom}%, fit to width"
        >
          {zoom}%
        </button>
        <button
          class="icon-btn"
          on:click={() => step(1)}
          disabled={zoom === ZOOM_STEPS[ZOOM_STEPS.length - 1]}
          aria-label="Zoom in"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 5v14M5 12h14"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
    {/if}
  </div>
</section>

<style>
  .viewer {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .viewer-header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--border-default);
  }

  .back {
    flex-shrink: 0;
    padding: 0 var(--space-2);
  }

  /* One tab per document; many documents scroll sideways rather than wrap */
  .tabs {
    display: flex;
    gap: var(--space-1);
    min-width: 0;
    margin-right: auto;
    padding: calc(var(--space-1) / 2);
    border: 1px solid var(--border-default);
    border-radius: var(--radius-md);
    background: var(--bg-surface);
    overflow-x: auto;
    scrollbar-width: none;
  }

  .tabs button {
    flex-shrink: 0;
    max-width: 12rem;
    height: calc(var(--control-height-sm) - var(--space-1));
    padding: 0 var(--space-3);
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }

  .tabs button[aria-selected='true'] {
    background: var(--accent-muted);
    color: var(--accent);
    font-weight: 600;
  }

  .tabs button:hover:not([aria-selected='true']) {
    color: var(--text-primary);
  }

  .viewer-actions {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }

  /* The desk the page lies on */
  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    background: var(--bg-base);
  }

  .scroller {
    position: absolute;
    inset: 0;
    overflow: auto;
    padding: var(--space-4);
    box-sizing: border-box;
  }

  .page {
    display: block;
    margin: 0 auto;
    border: none;
    border-radius: var(--radius-xs);
    box-shadow: var(--shadow-md);
  }

  /* A PDF scrolls inside its frame, so the frame fills the height of the stage */
  iframe.page {
    height: 100%;
    background: var(--bg-elevated);
  }

  img.page {
    height: auto;
  }

  .message {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    margin: 0;
    padding: var(--space-8) var(--space-4);
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
    text-align: center;
  }

  .message p {
    margin: 0;
  }

  .zoom {
    position: absolute;
    left: 50%;
    bottom: var(--space-4);
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: calc(var(--space-1) / 2);
    border: 1px solid var(--border-default);
    border-radius: var(--radius-md);
    background: var(--bg-elevated);
    box-shadow: var(--shadow-md);
  }

  .zoom-value {
    min-width: 3.25rem;
    height: var(--icon-button-size);
    padding: 0 var(--space-1);
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }

  .zoom-value:hover {
    background: var(--bg-hover);
  }
</style>
