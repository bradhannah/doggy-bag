<script lang="ts">
  /**
   * OccurrenceRow - Displays a single occurrence within a bill/income instance
   *
   * In the occurrence-only model:
   * - Closing an occurrence = payment recorded
   * - The expected_amount becomes the paid amount when closed
   * - No separate payments array
   */
  import { createEventDispatcher, onDestroy, tick } from 'svelte';
  import { goto } from '$app/navigation';
  import type { Occurrence } from '../../stores/detailed-month';
  import { apiClient } from '../../lib/api/client';
  import { success, error as showError, removeToast } from '../../stores/toast';
  import EditCloseModal from './EditCloseModal.svelte';
  import ConfirmDialog from '../shared/ConfirmDialog.svelte';
  import CopyMoveModal from './CopyMoveModal.svelte';
  import RowMenu from '../shared/RowMenu.svelte';
  import { formatCurrency, getTodayDateString, parseLocalDate } from '$lib/utils/format';
  import { paymentSources } from '../../stores/payment-sources';
  import { getInsuranceLineDisplay } from '$lib/insurance/budget-line-status';
  import { updateSubmission } from '../../stores/insurance-claims';
  import { getNextMonth, formatMonthDisplay } from '../../stores/ui';

  export let occurrence: Occurrence;
  export let month: string;
  export let instanceId: string;
  export let itemName: string = '';
  export let defaultPaymentSourceId: string | undefined = undefined;
  export let type: 'bill' | 'income' = 'bill';
  export let readOnly: boolean = false;
  export let isPayoffBill: boolean = false;
  export let isVirtualInsurance: boolean = false;
  export let instanceIsAdhoc: boolean = false;

  // Protected items: payoff bills and virtual insurance items
  $: isProtected = isPayoffBill || isVirtualInsurance;

  // Check if this is a clickable insurance occurrence (has claim linking at occurrence level)
  $: isClickableInsuranceOccurrence = isVirtualInsurance && occurrence.claim_id;

  // fromDialog: the change was saved from a dialog, so the pointer is not on the list
  const dispatch = createEventDispatcher<{ updated: { fromDialog: boolean } }>();

  let saving = false;

  // Inline date editing state
  let editingDate = false;
  let editingDateValue = '';
  let savingDate = false;
  let dateInputEl: HTMLInputElement | null = null;
  let dateEditError = '';
  let showDeleteConfirm = false;
  let showMoveConfirm = false;
  let showEditCloseModal = false;
  let editMode: 'record' | 'plan' = 'record';
  let showCopyMoveModal = false;
  let undoToastId: string | undefined;

  // Navigate to insurance claim when clicking on a virtual insurance occurrence
  function handleOccurrenceClick() {
    if (!isClickableInsuranceOccurrence) return;

    const claimId = occurrence.claim_id;
    const submissionId = occurrence.claim_submission_id;

    if (submissionId) {
      goto(`/insurance?claim=${claimId}&submission=${submissionId}`);
    } else if (claimId) {
      goto(`/insurance?claim=${claimId}`);
    }
  }

  function formatDayOfMonth(dateStr: string | null): string {
    if (!dateStr) return '-';
    const day = parseInt(dateStr.split('-')[2], 10);
    const suffix = getDaySuffix(day);
    return `${day}${suffix}`;
  }

  function getDaySuffix(day: number): string {
    if (day >= 11 && day <= 13) return 'th';
    switch (day % 10) {
      case 1:
        return 'st';
      case 2:
        return 'nd';
      case 3:
        return 'rd';
      default:
        return 'th';
    }
  }

  /**
   * Get the maximum valid day for a given month string (YYYY-MM)
   */
  function getMaxDayForMonth(monthStr: string): number {
    const [year, monthNum] = monthStr.split('-').map(Number);
    // Day 0 of next month gives us last day of current month
    return new Date(year, monthNum, 0).getDate();
  }

  // Check if date editing is allowed (not closed, not read-only, not protected)
  $: canEditDate = !occurrence.is_closed && !readOnly && !isProtected;

  /**
   * Start inline date editing
   */
  async function startEditingDate() {
    if (!canEditDate || savingDate) return;

    // Extract current day from expected_date (YYYY-MM-DD)
    const currentDay = parseInt(occurrence.expected_date.split('-')[2], 10);
    editingDateValue = String(currentDay);
    dateEditError = '';
    editingDate = true;

    await tick();
    dateInputEl?.focus();
    dateInputEl?.select();
  }

  /**
   * Cancel date editing without saving
   */
  function cancelEditingDate() {
    editingDate = false;
    editingDateValue = '';
    dateEditError = '';
  }

  /**
   * Handle keydown events in the date input
   */
  function handleDateKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveDate();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancelEditingDate();
    }
  }

  /**
   * Validate and save the new date
   */
  async function saveDate() {
    if (savingDate) return;

    const newDay = parseInt(editingDateValue, 10);
    const maxDay = getMaxDayForMonth(month);

    // Validate
    if (isNaN(newDay) || newDay < 1) {
      dateEditError = 'Enter a valid day (1-' + maxDay + ')';
      return;
    }

    if (newDay > maxDay) {
      dateEditError = `Max ${maxDay} for this month`;
      return;
    }

    // Build new date string
    const paddedDay = String(newDay).padStart(2, '0');
    const newExpectedDate = `${month}-${paddedDay}`;

    // Skip save if date hasn't changed
    if (newExpectedDate === occurrence.expected_date) {
      cancelEditingDate();
      return;
    }

    savingDate = true;
    dateEditError = '';

    try {
      await apiClient.put(apiBase, '', {
        expected_date: newExpectedDate,
      });
      success('Date updated');
      editingDate = false;
      editingDateValue = '';
      dispatch('updated', { fromDialog: false });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to update date');
    } finally {
      savingDate = false;
    }
  }

  // API endpoint base
  $: apiBase = `/api/months/${month}/${type}s/${instanceId}/occurrences/${occurrence.id}`;

  // Open the unified Edit & Close modal
  function openEditCloseModal() {
    if (saving || readOnly) return;
    editMode = 'record';
    showEditCloseModal = true;
  }

  function handleEditCloseModalClose() {
    showEditCloseModal = false;
  }

  function handleEditCloseModalSaved() {
    showEditCloseModal = false;
    dispatch('updated', { fromDialog: true });
  }

  function handleEditCloseModalClosed(event: CustomEvent<{ toastId?: string } | undefined>) {
    showEditCloseModal = false;
    undoToastId = event.detail?.toastId;
    dispatch('updated', { fromDialog: true });
  }

  // quiet: from the toast's Undo, where the row changing back is confirmation enough
  async function handleReopen(quiet = false) {
    if (saving || readOnly) return;
    saving = true;

    try {
      await apiClient.post(`${apiBase}/reopen`, {});
      if (!quiet) success('Reopened');
      dispatch('updated', { fromDialog: false });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to reopen');
    } finally {
      saving = false;
    }
  }

  // An Undo that outlives its row would reopen a payment nobody is looking at
  onDestroy(() => {
    if (undoToastId) removeToast(undoToastId);
  });

  // Delete occurrence
  function confirmDelete() {
    if (readOnly) return;
    // Allow deletion for payoff bills (any occurrence) or adhoc occurrences for regular bills
    // Virtual insurance items cannot be deleted
    if (isVirtualInsurance) return;
    if (!isPayoffBill && !occurrence.is_adhoc) return;
    showDeleteConfirm = true;
  }

  function cancelDelete() {
    showDeleteConfirm = false;
  }

  async function handleDelete() {
    if (saving) return;
    saving = true;
    showDeleteConfirm = false;

    try {
      await apiClient.deletePath(apiBase);
      success('Occurrence deleted');
      dispatch('updated', { fromDialog: true });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to delete');
    } finally {
      saving = false;
    }
  }

  // Determine if delete is available
  // Can delete: ad-hoc occurrences only (NOT payoff bills or virtual insurance - those are auto-managed)
  $: canDelete = !readOnly && !isProtected && occurrence.is_adhoc;

  // Determine if copy/move to next month is available
  // Available for ad-hoc instances that are not protected
  $: canCopyToMonth = !readOnly && !isProtected && instanceIsAdhoc;

  // Any open payment can be carried forward, even out of a locked month: moving
  // unfinished business on is part of closing a month, so the lock does not apply.
  $: canMoveToNextMonth = !isProtected && !occurrence.is_closed;
  $: nextMonth = getNextMonth(month);
  $: nextMonthLabel = formatMonthDisplay(nextMonth);
  $: moveMessage =
    instanceIsAdhoc || occurrence.is_adhoc
      ? `Move this payment to ${nextMonthLabel}? It will be removed from this month.`
      : `Move this payment to ${nextMonthLabel}? This month will show it as skipped ($0) with a note.`;

  function handleMoveFromMenu() {
    showMoveConfirm = true;
  }

  async function handleMoveToNextMonth() {
    if (saving) return;
    saving = true;
    showMoveConfirm = false;
    try {
      const result = (await apiClient.post(`${apiBase}/move-to-next-month`, {})) as {
        message?: string;
      };
      success(result?.message ?? `Moved to ${nextMonthLabel}`);
      dispatch('updated', { fromDialog: true });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to move');
    } finally {
      saving = false;
    }
  }

  // Copy/Move to next month
  function handleCopyToMonth() {
    showCopyMoveModal = true;
  }

  function handleCopyMoveModalClose() {
    showCopyMoveModal = false;
  }

  function handleCopyMoveCompleted() {
    showCopyMoveModal = false;
    dispatch('updated', { fromDialog: true });
  }

  // Opens the same dialog without the payment fields, to change the amount or due day
  function handleEditPlan() {
    openEditCloseModal();
    editMode = 'plan';
  }

  // What the row offers. Recording sits in the Paid column; the rest is in the menu.
  $: canRecord = !readOnly && !isProtected && !occurrence.is_closed;
  $: canReopen = !readOnly && !isProtected && occurrence.is_closed;
  $: hasMenu = canRecord || canReopen || canMoveToNextMonth || canCopyToMonth || canDelete;
  $: recordLabel = type === 'bill' ? 'Pay' : 'Receive';

  // Days past the expected date for a payment that is still open
  $: daysLate =
    occurrence.is_closed || isProtected
      ? 0
      : Math.round(
          (parseLocalDate(getTodayDateString()).getTime() -
            parseLocalDate(occurrence.expected_date).getTime()) /
            86_400_000
        );
  $: isLate = daysLate > 0;

  function formatShortDate(dateStr: string): string {
    const [year, monthNum, day] = dateStr.split('-').map(Number);
    return new Date(year, monthNum - 1, day).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  }

  // Insurance reimbursement lines read as the plan's status ("Not submitted", "Approved ·
  // awaiting payment"); a plan that hasn't decided shows "—" instead of $0.
  $: insuranceDisplay = isVirtualInsurance ? getInsuranceLineDisplay(occurrence) : null;
  $: showExpectedAmount = insuranceDisplay?.showAmount ?? true;
  $: statusLabel = insuranceDisplay
    ? insuranceDisplay.label
    : occurrence.is_closed
      ? occurrence.expected_amount === 0
        ? 'Skipped'
        : type === 'bill'
          ? 'Paid'
          : 'Received'
      : isLate
        ? `${daysLate} day${daysLate === 1 ? '' : 's'} late`
        : type === 'bill'
          ? 'Open'
          : 'Expected';
  $: statusTone = insuranceDisplay
    ? insuranceDisplay.tone
    : occurrence.is_closed && occurrence.expected_amount > 0
      ? 'success'
      : isLate
        ? 'warning'
        : 'neutral';
  $: canMarkReceived =
    !readOnly &&
    occurrence.submission_status === 'approved' &&
    !!occurrence.claim_id &&
    !!occurrence.claim_submission_id;

  async function markReceived() {
    if (!canMarkReceived || saving) return;
    saving = true;
    try {
      await updateSubmission(occurrence.claim_id!, occurrence.claim_submission_id!, {
        status: 'paid',
        date_paid: getTodayDateString(),
      });
      success(`${occurrence.plan_name ?? 'Insurance'} payment received`);
      dispatch('updated', { fromDialog: false });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to mark received');
    } finally {
      saving = false;
    }
  }
  $: sourceName = $paymentSources.find((ps) => ps.id === occurrence.payment_source_id)?.name;
  $: closedNote =
    occurrence.is_closed && occurrence.closed_date
      ? [formatShortDate(occurrence.closed_date), sourceName].filter(Boolean).join(' · ')
      : '';
</script>

<div
  class="occurrence-row-container"
  class:closed={occurrence.is_closed}
  class:clickable={isClickableInsuranceOccurrence}
>
  <div class="ledger-row occurrence-row">
    <div class="ledger-label occ-label">
      <span class="occ-date">
        {#if editingDate}
          <span class="date-edit">
            <input
              type="number"
              bind:this={dateInputEl}
              bind:value={editingDateValue}
              on:keydown={handleDateKeydown}
              on:blur={saveDate}
              min="1"
              max={getMaxDayForMonth(month)}
              disabled={savingDate}
              class="date-input control-sm"
              aria-label={`Due day for ${itemName}`}
              aria-invalid={dateEditError ? true : undefined}
              class:has-error={dateEditError}
            />
            {#if dateEditError}
              <span class="date-edit-error" role="alert">{dateEditError}</span>
            {/if}
          </span>
        {:else if canEditDate}
          <button
            class="date-value editable"
            on:click|stopPropagation={startEditingDate}
            disabled={savingDate}
            title="Change due day"
          >
            {formatDayOfMonth(occurrence.expected_date)}
          </button>
        {:else}
          <span class="date-value">{formatDayOfMonth(occurrence.expected_date)}</span>
        {/if}
      </span>
      <span
        class="badge"
        class:badge-success={statusTone === 'success'}
        class:badge-warning={statusTone === 'warning'}
        class:badge-error={statusTone === 'error'}
        class:badge-accent={statusTone === 'accent'}
      >
        {statusLabel}
      </span>
      {#if occurrence.plan_name}
        {#if insuranceDisplay}
          <span class="occ-plan">{occurrence.plan_name}</span>
        {:else}
          <span class="badge badge-accent">{occurrence.plan_name}</span>
        {/if}
      {/if}
      {#if occurrence.is_adhoc && !instanceIsAdhoc}
        <span class="badge badge-purple">Ad-hoc</span>
      {/if}
      {#if closedNote}
        <span class="occ-meta">{closedNote}</span>
      {/if}
    </div>

    <span class="ledger-amount occ-amount" class:muted={!showExpectedAmount} data-col="expected">
      {showExpectedAmount ? formatCurrency(occurrence.expected_amount) : '—'}
    </span>
    <span class="ledger-amount occ-amount" class:paid={occurrence.is_closed} data-col="paid">
      {#if occurrence.is_closed}
        {formatCurrency(occurrence.expected_amount)}
      {:else if canMarkReceived}
        <button
          class="btn btn-sm btn-tonal"
          on:click={markReceived}
          disabled={saving}
          aria-label="Receive {occurrence.plan_name ?? itemName}"
          title="Mark received"
        >
          Receive
        </button>
      {:else if canRecord}
        <button
          class="btn btn-sm"
          class:btn-tonal={!isLate}
          class:btn-primary={isLate}
          on:click={openEditCloseModal}
          disabled={saving}
          aria-label="{recordLabel} {itemName}"
          title={type === 'bill' ? 'Record payment' : 'Record receipt'}
        >
          {recordLabel}
        </button>
      {:else}
        —
      {/if}
    </span>

    <div class="ledger-actions">
      {#if isClickableInsuranceOccurrence}
        <button
          class="icon-btn"
          on:click={handleOccurrenceClick}
          aria-label="View claim for {itemName}"
          title="View claim"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12h14" />
            <path d="M13 6l6 6-6 6" />
          </svg>
        </button>
      {:else if hasMenu}
        <RowMenu label="More options for {itemName}" disabled={saving}>
          {#if canReopen}
            <button class="menu-item" on:click={() => handleReopen()} role="menuitem">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M3 7v6h6" />
                <path d="M21 17a9 9 0 0 0-15-6.7L3 13" />
              </svg>
              {type === 'bill' ? 'Reopen payment' : 'Reopen receipt'}
            </button>
          {/if}
          {#if canRecord}
            <button class="menu-item" on:click={handleEditPlan} role="menuitem">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
              </svg>
              Edit plan
            </button>
          {/if}
          {#if canMoveToNextMonth}
            <button class="menu-item" on:click={handleMoveFromMenu} role="menuitem">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h14" />
                <path d="M13 6l6 6-6 6" />
              </svg>
              Move to next month…
            </button>
          {/if}
          {#if canCopyToMonth}
            <button class="menu-item" on:click={handleCopyToMonth} role="menuitem">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              Copy to next month…
            </button>
          {/if}
          {#if canDelete}
            <button class="menu-item danger" on:click={confirmDelete} role="menuitem">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <polyline points="3 6 5 6 21 6" />
                <path
                  d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
                />
              </svg>
              Delete
            </button>
          {/if}
        </RowMenu>
      {/if}
    </div>
  </div>

  {#if occurrence.notes}
    <p class="inline-note">{occurrence.notes}</p>
  {/if}
</div>

<!-- Edit & Close Modal -->
<EditCloseModal
  open={showEditCloseModal}
  mode={editMode}
  {type}
  {month}
  {instanceId}
  occurrenceId={occurrence.id}
  {itemName}
  expectedAmount={occurrence.expected_amount}
  expectedDate={occurrence.expected_date}
  existingNotes={occurrence.notes ?? ''}
  existingPaymentSourceId={occurrence.payment_source_id ?? defaultPaymentSourceId}
  onUndo={() => handleReopen(true)}
  on:close={handleEditCloseModalClose}
  on:saved={handleEditCloseModalSaved}
  on:closed={handleEditCloseModalClosed}
/>

<!-- Copy/Move to Next Month Modal -->
<CopyMoveModal
  open={showCopyMoveModal}
  {type}
  {month}
  {instanceId}
  {itemName}
  on:close={handleCopyMoveModalClose}
  on:completed={handleCopyMoveCompleted}
/>

<!-- Move to next month confirmation -->
<ConfirmDialog
  open={showMoveConfirm}
  title="Move to {nextMonthLabel}"
  message={moveMessage}
  confirmText="Move"
  confirmStyle="primary"
  on:confirm={handleMoveToNextMonth}
  on:cancel={() => (showMoveConfirm = false)}
/>

<!-- Delete Confirmation Dialog -->
<ConfirmDialog
  open={showDeleteConfirm}
  title="Delete occurrence"
  message="Delete this occurrence? This action cannot be undone."
  confirmText="Delete"
  on:confirm={handleDelete}
  on:cancel={cancelDelete}
/>

<style>
  .occurrence-row-container {
    border-radius: var(--radius-sm);
    transition: background-color 0.15s ease;
  }

  .occurrence-row-container:hover {
    background: var(--bg-hover);
  }

  .occurrence-row-container.clickable {
    cursor: pointer;
  }

  .occurrence-row {
    min-height: var(--control-height);
    padding-left: calc(var(--space-8) + var(--space-4));
    font-size: var(--font-size-sm);
  }

  .occ-date {
    display: inline-flex;
    align-items: center;
    min-width: calc(var(--space-8) + var(--space-1));
  }

  .date-value {
    color: var(--text-secondary);
  }

  /* Editable dates keep the same text position as plain ones */
  .date-value.editable {
    margin-left: calc(var(--space-1) * -1);
    padding: 0 var(--space-1);
    height: var(--badge-height);
    border: none;
    border-radius: var(--radius-xs);
    background: transparent;
    font-size: inherit;
    cursor: pointer;
    transition: background-color 0.15s ease;
  }

  .date-value.editable:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  .date-value.editable:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }

  /* The error floats below so editing never changes the row height */
  .date-edit {
    position: relative;
    display: inline-flex;
  }

  .date-input {
    width: calc(var(--space-8) + var(--space-3));
    padding: 0 var(--space-1);
    border: 1px solid var(--accent);
    border-radius: var(--radius-sm);
    background: var(--bg-base);
    color: var(--text-primary);
    text-align: center;
    appearance: textfield;
  }

  .date-input::-webkit-outer-spin-button,
  .date-input::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  .date-input:focus {
    outline: none;
    box-shadow: 0 0 0 2px var(--accent-muted);
  }

  .date-input.has-error {
    border-color: var(--error);
  }

  .date-input:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .date-edit-error {
    position: absolute;
    top: calc(100% + var(--space-1));
    left: 0;
    z-index: 1;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    background: var(--bg-elevated);
    box-shadow: var(--shadow-md);
    font-size: var(--font-size-xs);
    color: var(--error);
    white-space: nowrap;
  }

  .occ-plan {
    min-width: 0;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .occ-amount.muted {
    color: var(--text-secondary);
  }

  .occ-meta {
    min-width: 0;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .occ-amount {
    color: var(--text-primary);
  }

  .occ-amount.paid {
    color: var(--success);
  }

  .inline-note {
    margin: 0;
    padding: 0 var(--space-3) var(--space-2) calc(var(--space-8) + var(--space-4));
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
    font-style: italic;
  }
</style>
