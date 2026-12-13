<script lang="ts">
  /**
   * ClaimDocuments - The documents attached to a claim: view one beside the claim,
   * save copies to Downloads, add and delete.
   *
   * @prop openDocumentId - The document the viewer is showing, if any
   */
  import type { ClaimDocument, InsuranceClaim } from '../../types/insurance';
  import { deleteDocument } from '../../stores/insurance-claims';
  import {
    canShowInFolder,
    openInBrowser,
    savedCopies,
    saveToDownloads,
    showInFolder,
    SHOW_IN_FOLDER_LABEL,
  } from '../../stores/claim-documents';
  import { success, error as showError } from '../../stores/toast';
  import { createEventDispatcher } from 'svelte';
  import DocumentUploadModal from './DocumentUploadModal.svelte';
  import ConfirmDialog from '../shared/ConfirmDialog.svelte';
  import RowMenu from '../shared/RowMenu.svelte';
  import { listDate } from '$lib/insurance/claim-progress';
  import {
    DOCUMENT_KIND_LABELS,
    DOCUMENT_TYPE_LABELS,
    documentKind,
    documentPlanName,
    formatFileSize,
    uploadedOn,
  } from '$lib/insurance/documents';

  export let claim: InsuranceClaim;
  export let openDocumentId: string | null = null;

  const dispatch = createEventDispatcher<{ uploaded: void; deleted: void; view: string }>();

  let showUploadModal = false;
  let docToDelete: ClaimDocument | null = null;
  let saving = false;

  $: documents = claim.documents;
  const showsFolder = canShowInFolder();

  // "EOB · Blue Cross · PDF · 96 KB · added Dec 8"
  function meta(document: ClaimDocument): string {
    return [
      DOCUMENT_TYPE_LABELS[document.document_type],
      document.document_type === 'eob' ? documentPlanName(claim, document) : undefined,
      DOCUMENT_KIND_LABELS[documentKind(document)],
      formatFileSize(document.size_bytes),
      `added ${listDate(uploadedOn(document))}`,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  async function download(toSave: ClaimDocument[]) {
    saving = true;
    try {
      await saveToDownloads(claim.id, toSave);
    } finally {
      saving = false;
    }
  }

  async function confirmDelete() {
    if (!docToDelete) return;
    try {
      await deleteDocument(claim.id, docToDelete.id);
      success('Document deleted');
      dispatch('deleted');
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Failed to delete document');
    } finally {
      docToDelete = null;
    }
  }

  function handleUploadComplete() {
    showUploadModal = false;
    dispatch('uploaded');
  }
</script>

<section class="documents" class:compact={openDocumentId !== null} aria-label="Documents">
  <div class="documents-header">
    <h4>Documents{documents.length > 0 ? ` · ${documents.length}` : ''}</h4>
    <div class="header-actions">
      {#if documents.length > 1}
        <button class="btn btn-sm btn-ghost" on:click={() => download(documents)} disabled={saving}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M12 3v12m0 0l-5-5m5 5l5-5M4 21h16"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Download all
        </button>
      {/if}
      <button class="btn btn-sm btn-secondary" on:click={() => (showUploadModal = true)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 21V9m0 0l-5 5m5-5l5 5M4 3h16"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        Add document
      </button>
    </div>
  </div>

  {#if documents.length === 0}
    <p class="empty">
      Nothing attached yet. Add the receipt, and each plan's explanation of benefits when it
      arrives.
    </p>
  {:else}
    <ul class="document-list">
      {#each documents as doc (doc.id)}
        {@const copy = $savedCopies[doc.id]}
        <li class="document" class:open={doc.id === openDocumentId}>
          <span class="doc-icon" aria-hidden="true">
            {#if documentKind(doc) === 'image'}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <rect
                  x="3"
                  y="3"
                  width="18"
                  height="18"
                  rx="2"
                  stroke="currentColor"
                  stroke-width="2"
                />
                <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" />
                <path
                  d="M21 15l-5-5L5 21"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            {:else}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path
                  d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            {/if}
          </span>
          <div class="doc-text">
            <span class="doc-name" title={doc.original_filename}>{doc.original_filename}</span>
            {#if copy}
              <span class="doc-meta saved">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M5 12l5 5L20 7"
                    stroke="currentColor"
                    stroke-width="2.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                <span title={copy.filename}>Saved to Downloads</span>
                {#if showsFolder}
                  <button class="link" on:click={() => showInFolder([copy.path])}>
                    {SHOW_IN_FOLDER_LABEL}
                  </button>
                {/if}
              </span>
            {:else}
              <span class="doc-meta">{meta(doc)}</span>
            {/if}
            {#if doc.notes}
              <span class="doc-notes">{doc.notes}</span>
            {/if}
          </div>
          {#if doc.id === openDocumentId}
            <span class="open-note">Open on the left</span>
          {:else}
            <button
              class="btn btn-sm btn-secondary"
              aria-label="View {doc.original_filename}"
              on:click={() => dispatch('view', doc.id)}
            >
              View
            </button>
          {/if}
          <button
            class="btn btn-sm btn-secondary download"
            aria-label="Download {doc.original_filename}"
            title="Save a copy in Downloads"
            on:click={() => download([doc])}
            disabled={saving}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 3v12m0 0l-5-5m5 5l5-5M4 21h16"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span class="download-label">Download</span>
          </button>
          <RowMenu label="More options for {doc.original_filename}">
            <button class="menu-item" role="menuitem" on:click={() => openInBrowser(claim.id, doc)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Open in browser
            </button>
            <button class="menu-item danger" role="menuitem" on:click={() => (docToDelete = doc)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Delete
            </button>
          </RowMenu>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<DocumentUploadModal
  open={showUploadModal}
  claimId={claim.id}
  on:uploaded={handleUploadComplete}
  on:close={() => (showUploadModal = false)}
/>

<ConfirmDialog
  open={docToDelete !== null}
  title="Delete Document"
  message={docToDelete ? `Delete "${docToDelete.original_filename}"? This cannot be undone.` : ''}
  confirmText="Delete"
  confirmStyle="danger"
  on:confirm={confirmDelete}
  on:cancel={() => (docToDelete = null)}
/>

<style>
  .documents {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .documents-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .documents-header h4 {
    margin: 0;
    font-size: var(--font-size-md);
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .empty {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  .document-list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .document {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--control-height);
    padding: var(--space-2);
    border-radius: var(--radius-md);
  }

  /* The one the viewer is showing */
  .document.open {
    background: var(--accent-muted);
  }

  .doc-icon {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--control-height);
    height: var(--control-height);
    border-radius: var(--radius-md);
    background: var(--bg-elevated);
    color: var(--text-secondary);
  }

  .doc-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: calc(var(--space-1) / 2);
  }

  .doc-name {
    font-size: var(--font-size-md);
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .doc-meta,
  .doc-notes {
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .doc-notes {
    font-style: italic;
  }

  .doc-meta.saved {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--text-primary);
  }

  .doc-meta.saved svg {
    flex-shrink: 0;
    color: var(--success);
  }

  .link {
    padding: 0;
    border: none;
    background: none;
    color: var(--accent);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .link:hover {
    text-decoration: underline;
  }

  .open-note {
    flex-shrink: 0;
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  .document .btn {
    flex-shrink: 0;
  }

  /* Beside an open document the claim is narrow: the download button keeps its icon */
  .compact .download-label {
    display: none;
  }

  .compact .download {
    width: var(--icon-button-size);
    padding: 0;
  }
</style>
