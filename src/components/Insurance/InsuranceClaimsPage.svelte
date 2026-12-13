<script lang="ts">
  import PageHeader from '../shared/PageHeader.svelte';
  /**
   * InsuranceClaimsPage - Main page component for insurance claims management
   * Layout: Left panel (claims list) + Right panel (claim detail or form)
   * Supports both regular claims and expected expenses
   */
  import { onMount } from 'svelte';
  import { page } from '$app/stores';
  import type { InsuranceClaim } from '../../types/insurance';
  import {
    loadInsuranceClaims,
    loadClaimsSummary,
    getClaimById,
  } from '../../stores/insurance-claims';
  import { loadInsurancePlans, activePlans } from '../../stores/insurance-plans';
  import { loadInsuranceCategories, activeCategories } from '../../stores/insurance-categories';
  import { loadInsuranceProviders } from '../../stores/insurance-providers';

  import ClaimsSummary from './ClaimsSummary.svelte';
  import ClaimsList from './ClaimsList.svelte';
  import ClaimDetail from './ClaimDetail.svelte';
  import DocumentViewer from './DocumentViewer.svelte';
  import ClaimForm from './ClaimForm.svelte';
  import ExpectedExpenseForm from './ExpectedExpenseForm.svelte';
  import ConvertToClaimModal from './ConvertToClaimModal.svelte';
  import Drawer from '../shared/Drawer.svelte';

  // Page state
  let selectedClaim: InsuranceClaim | null = null;
  let highlightSubmissionId: string | null = null;
  // The document shown beside the open claim, in the claims list's place
  let viewingDocumentId: string | null = null;
  let showNewClaimDrawer = false;
  let showEditClaimDrawer = false;
  let showNewExpectedDrawer = false;
  let showEditExpectedDrawer = false;
  let showConvertModal = false;
  let convertingClaim: InsuranceClaim | null = null;
  let editingClaim: InsuranceClaim | null = null;
  let claimFormComponent: ClaimForm;
  let expectedFormComponent: ExpectedExpenseForm;

  // Load all data on mount, and auto-select claim if URL param present
  onMount(async () => {
    await Promise.all([
      loadInsurancePlans(),
      loadInsuranceCategories(),
      loadInsuranceProviders(),
      loadInsuranceClaims({}), // the list's filters start cleared
      loadClaimsSummary(),
    ]);

    // Check for claim ID in URL query params
    const claimId = $page.url.searchParams.get('claim');
    const submissionId = $page.url.searchParams.get('submission');
    if (claimId) {
      const claim = await getClaimById(claimId);
      if (claim) {
        selectedClaim = claim;
        // If a specific submission was requested, highlight it
        if (submissionId) {
          highlightSubmissionId = submissionId;
        }
      }
    }
  });

  function handleSelectClaim(event: CustomEvent<InsuranceClaim>) {
    selectedClaim = event.detail;
    highlightSubmissionId = null; // Clear highlight when selecting a different claim
  }

  function handleCreateClaim() {
    editingClaim = null;
    showNewClaimDrawer = true;
  }

  function handleEditClaim() {
    if (selectedClaim) {
      editingClaim = selectedClaim;
      if (selectedClaim.status === 'expected') {
        showEditExpectedDrawer = true;
      } else {
        showEditClaimDrawer = true;
      }
    }
  }

  function handleCreateExpected() {
    editingClaim = null;
    showNewExpectedDrawer = true;
  }

  async function handleClaimSaved(saved?: InsuranceClaim) {
    showNewClaimDrawer = false;
    showEditClaimDrawer = false;
    showNewExpectedDrawer = false;
    showEditExpectedDrawer = false;
    await loadInsuranceClaims();
    await loadClaimsSummary();

    // Open the claim that was just created or edited
    const id = saved?.id ?? editingClaim?.id;
    if (id) {
      const updated = await getClaimById(id);
      if (updated) {
        selectedClaim = updated;
        highlightSubmissionId = null;
      }
    }
    editingClaim = null;
  }

  function handleClaimFormCancel() {
    showNewClaimDrawer = false;
    showEditClaimDrawer = false;
    showNewExpectedDrawer = false;
    showEditExpectedDrawer = false;
    editingClaim = null;
  }

  async function handleClaimDeleted() {
    selectedClaim = null;
    await loadInsuranceClaims();
    await loadClaimsSummary();
  }

  function handleConvertClaim() {
    if (selectedClaim && selectedClaim.status === 'expected') {
      convertingClaim = selectedClaim;
      showConvertModal = true;
    }
  }

  async function handleClaimConverted(event: CustomEvent<{ claim: InsuranceClaim }>) {
    showConvertModal = false;
    convertingClaim = null;
    await loadInsuranceClaims();
    await loadClaimsSummary();
    // Open the new claim so its first plan can be submitted
    selectedClaim = (await getClaimById(event.detail.claim.id)) ?? event.detail.claim;
  }

  async function handleOpenClaim(event: CustomEvent<{ claimId: string; submissionId?: string }>) {
    const claim = await getClaimById(event.detail.claimId);
    if (claim) {
      selectedClaim = claim;
      highlightSubmissionId = event.detail.submissionId ?? null;
    }
  }

  function closeConvertModal() {
    showConvertModal = false;
    convertingClaim = null;
  }

  async function handleClaimUpdated() {
    // Refresh the selected claim from the store
    if (selectedClaim) {
      const updated = await getClaimById(selectedClaim.id);
      if (updated) {
        selectedClaim = updated;
      }
    }
    await loadClaimsSummary();
  }

  function closeDetail() {
    selectedClaim = null;
  }

  // The viewer closes with its claim, and when its document is deleted
  $: if (
    viewingDocumentId &&
    !selectedClaim?.documents.some((document) => document.id === viewingDocumentId)
  ) {
    viewingDocumentId = null;
  }
  $: viewing = selectedClaim !== null && viewingDocumentId !== null;

  // Check if setup is needed
  $: needsSetup = $activePlans.length === 0 || $activeCategories.length === 0;
</script>

<div class="insurance-page">
  <PageHeader title="Insurance" subtitle="Claims, what each plan owes you, and what has arrived" />

  <!-- Summary Cards: put away while a document is open, to give it the height -->
  {#if !viewing}
    <ClaimsSummary />
  {/if}

  <!-- Setup Notice -->
  {#if needsSetup}
    <div class="setup-notice">
      <h3>Get Started</h3>
      <p>Before you can track claims, you need to set up your insurance plans and categories.</p>
      <a
        href={$activePlans.length === 0
          ? '/setup?tab=insurance-plans'
          : '/setup?tab=insurance-categories'}
        class="btn btn-primary">Set up insurance</a
      >
    </div>
  {/if}

  <!-- Main Content -->
  <div class="main-content" class:with-detail={selectedClaim} class:viewing>
    <!-- Claims List Panel: kept while a document takes its place, so its tab and filters stay -->
    <div class="list-panel">
      <ClaimsList
        {selectedClaim}
        on:select={handleSelectClaim}
        on:open={handleOpenClaim}
        on:changed={handleClaimUpdated}
        on:create={handleCreateClaim}
        on:createExpected={handleCreateExpected}
      />
    </div>

    <!-- A document of the open claim, read beside it -->
    {#if selectedClaim && viewingDocumentId}
      <div class="viewer-panel">
        <DocumentViewer
          claim={selectedClaim}
          documentId={viewingDocumentId}
          on:select={(event) => (viewingDocumentId = event.detail)}
          on:close={() => (viewingDocumentId = null)}
        />
      </div>
    {/if}

    <!-- Detail Panel (shown when a claim is selected) -->
    {#if selectedClaim}
      <div class="detail-panel">
        <div class="detail-content">
          <ClaimDetail
            claim={selectedClaim}
            onEdit={handleEditClaim}
            onClose={closeDetail}
            {highlightSubmissionId}
            openDocumentId={viewingDocumentId}
            on:deleted={handleClaimDeleted}
            on:updated={handleClaimUpdated}
            on:convert={handleConvertClaim}
            on:viewDocument={(event) => (viewingDocumentId = event.detail)}
          />
        </div>
      </div>
    {/if}
  </div>
</div>

<!-- New Claim Drawer -->
<Drawer
  isOpen={showNewClaimDrawer}
  title="New Claim"
  onClose={handleClaimFormCancel}
  isDirty={() => claimFormComponent?.isDirty() ?? false}
  onSave={() => claimFormComponent?.handleSubmit()}
>
  <ClaimForm
    bind:this={claimFormComponent}
    editingItem={null}
    onSave={handleClaimSaved}
    onCancel={handleClaimFormCancel}
  />
</Drawer>

<!-- Edit Claim Drawer -->
<Drawer
  isOpen={showEditClaimDrawer}
  title="Edit Claim"
  onClose={handleClaimFormCancel}
  isDirty={() => claimFormComponent?.isDirty() ?? false}
  onSave={() => claimFormComponent?.handleSubmit()}
>
  <ClaimForm
    bind:this={claimFormComponent}
    editingItem={editingClaim}
    onSave={handleClaimSaved}
    onCancel={handleClaimFormCancel}
  />
</Drawer>

<!-- New Expected Expense Drawer -->
<Drawer
  isOpen={showNewExpectedDrawer}
  title="Schedule Expected Expense"
  onClose={handleClaimFormCancel}
  isDirty={() => expectedFormComponent?.isDirty() ?? false}
  onSave={() => expectedFormComponent?.handleSubmit()}
>
  <ExpectedExpenseForm
    bind:this={expectedFormComponent}
    editingItem={null}
    onSave={handleClaimSaved}
    onCancel={handleClaimFormCancel}
  />
</Drawer>

<!-- Edit Expected Expense Drawer -->
<Drawer
  isOpen={showEditExpectedDrawer}
  title="Edit Expected Expense"
  onClose={handleClaimFormCancel}
  isDirty={() => expectedFormComponent?.isDirty() ?? false}
  onSave={() => expectedFormComponent?.handleSubmit()}
>
  <ExpectedExpenseForm
    bind:this={expectedFormComponent}
    editingItem={editingClaim}
    onSave={handleClaimSaved}
    onCancel={handleClaimFormCancel}
  />
</Drawer>

<!-- Convert to Claim Modal -->
{#if showConvertModal && convertingClaim}
  <ConvertToClaimModal
    claim={convertingClaim}
    open={showConvertModal}
    onClose={closeConvertModal}
    on:converted={handleClaimConverted}
  />
{/if}

<style>
  .insurance-page {
    max-width: var(--content-max-md);
    margin: 0 auto;
    padding: var(--content-padding);
    display: flex;
    flex-direction: column;
    height: 100vh;
  }

  .setup-notice {
    background: var(--accent-muted);
    border: 1px solid var(--accent-border, var(--accent));
    border-radius: var(--radius-md);
    padding: var(--space-6);
    text-align: center;
    margin-bottom: var(--space-4);
  }

  .setup-notice h3 {
    margin: 0 0 var(--space-2);
    color: var(--text-primary);
  }

  .setup-notice p {
    margin: 0 0 var(--space-4);
    color: var(--text-secondary);
  }

  .main-content {
    flex: 1;
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--card-gap);
    min-height: 0;
  }

  .main-content.with-detail {
    grid-template-columns: minmax(0, 26rem) minmax(0, 1fr);
  }

  /* A document takes the list's place and most of the room; the claim keeps a working width */
  .main-content.viewing {
    grid-template-columns: minmax(0, 1fr) minmax(0, 30rem);
  }

  .main-content.viewing .list-panel {
    display: none;
  }

  .viewer-panel {
    background: var(--bg-surface);
    border: 1px solid var(--border-default);
    border-radius: var(--radius-lg);
    overflow: hidden;
    min-height: 0;
  }

  .list-panel {
    background: var(--bg-surface);
    border: 1px solid var(--border-default);
    border-radius: var(--radius-lg);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    min-height: 400px;
  }

  .detail-panel {
    background: var(--bg-surface);
    border: 1px solid var(--border-default);
    border-radius: var(--radius-lg);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .detail-content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-4);
  }

  /* Narrow windows show one panel at a time: the list, or the open claim */
  @media (max-width: 900px) {
    .main-content.with-detail {
      grid-template-columns: 1fr;
    }

    .main-content.with-detail .list-panel {
      display: none;
    }
  }

  /* Without room for a readable page beside the claim, the document has the page
     to itself until it is closed. A media query, because a container query's
     container can take over position: fixed for the dialogs inside it. */
  @media (max-width: 1280px) {
    .main-content.viewing {
      grid-template-columns: 1fr;
    }

    .main-content.viewing .detail-panel {
      display: none;
    }
  }

  @media (max-width: 768px) {
    .insurance-page {
      padding: var(--content-padding-mobile, var(--space-3));
    }
  }
</style>
