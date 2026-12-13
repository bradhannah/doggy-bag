<script lang="ts">
  /**
   * Dashboard - Where the month stands at a glance: what will be left at month
   * end, money in and out so far, what is late, what is due next, how the month
   * compares with earlier ones, and what is in the bank.
   *
   * Every number comes from the month data the Budget page uses.
   */
  import { onDestroy, onMount } from 'svelte';
  import { currentMonth, formatMonthDisplay, goToMonth } from '../../stores/ui';
  import { monthsStore } from '../../stores/months';
  import type { DetailedMonthData } from '../../stores/detailed-month';
  import {
    loadPaymentSources,
    loadPaymentSourcesIfNeeded,
    paymentSources,
  } from '../../stores/payment-sources';
  import { success, error as showError, removeToast } from '../../stores/toast';
  import { apiClient, ApiError } from '$lib/api/client';
  import { formatCurrency, getTodayDateString } from '$lib/utils/format';
  import {
    addDays,
    addMonths,
    bankLabel,
    bankSummary,
    comparedWith,
    countLine,
    isFinished,
    lateLine,
    latePayments,
    moneyFlow,
    monthHistory,
    monthName,
    monthPosition,
    monthPositionLine,
    openPayments,
    sumOf,
    upcomingPayments,
    type MonthSummary,
    type OpenPayment,
  } from '$lib/dashboard/overview';
  import Spinner from '../shared/Spinner.svelte';
  import ConfirmDialog from '../shared/ConfirmDialog.svelte';
  import MonthNotCreated from '../MonthNotCreated.svelte';
  import EditCloseModal from '../DetailedView/EditCloseModal.svelte';
  import MoneyFlow from './MoneyFlow.svelte';
  import MonthHistory from './MonthHistory.svelte';

  // Longer lists end with a link to the rest in the Budget
  const LIST_LIMIT = 6;

  let today = getTodayDateString();
  let detail: DetailedMonthData | null = null;
  // The month after, when the next seven days reach into it
  let nextDetail: DetailedMonthData | null = null;
  let nextMonthMissing = false;
  let summaries: MonthSummary[] = [];
  let previousFinished = false;
  let loadedMonth = '';
  let loading = false;
  let loadError = '';
  let requestId = 0;

  async function fetchDetail(month: string): Promise<DetailedMonthData | null> {
    try {
      return (await apiClient.get(`/api/months/${month}/detailed`)) as DetailedMonthData;
    } catch (err) {
      // A month that has not been created yet
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  }

  async function load(month: string) {
    const id = ++requestId;
    loading = true;
    loadError = '';
    // Another month starts from nothing; the same month keeps its numbers until
    // the new ones arrive, so recording a payment does not blank the page
    if (month !== loadedMonth) {
      detail = null;
      nextDetail = null;
      nextMonthMissing = false;
      previousFinished = false;
    }

    try {
      today = getTodayDateString();
      const [monthDetail, list] = await Promise.all([
        fetchDetail(month),
        apiClient.get('/api/months') as Promise<{ months?: MonthSummary[] }>,
      ]);
      if (id !== requestId) return;
      detail = monthDetail;
      summaries = list.months ?? [];
      loadedMonth = month;

      const next = addMonths(month, 1);
      const reachesNext =
        month === today.substring(0, 7) && addDays(today, 6).substring(0, 7) === next;
      const previous = summaries.find((summary) => summary.month === addMonths(month, -1));
      const [following, before] = await Promise.all([
        monthDetail && reachesNext ? fetchDetail(next) : null,
        monthDetail && previous && !previous.is_read_only ? fetchDetail(previous.month) : null,
      ]);
      if (id !== requestId) return;
      nextDetail = following;
      nextMonthMissing = Boolean(monthDetail) && reachesNext && following === null;
      previousFinished = before !== null && isFinished(before);
    } catch (err) {
      if (id !== requestId) return;
      loadError = err instanceof Error ? err.message : 'Could not load the dashboard';
    } finally {
      if (id === requestId) loading = false;
    }
  }

  /** Reloads everything; the month bar's refresh button calls this. */
  export function refresh() {
    if (!$currentMonth) return;
    loadPaymentSources();
    load($currentMonth);
  }

  onMount(() => {
    loadPaymentSourcesIfNeeded();
  });

  $: if ($currentMonth) load($currentMonth);

  $: month = $currentMonth;
  $: budgetHref = `/month/${month}`;
  $: position = monthPosition(month, today);
  $: isThisMonth = position.kind === 'current';
  $: readOnly = summaries.find((summary) => summary.month === month)?.is_read_only ?? false;
  $: breakdown = detail?.leftoverBreakdown ?? null;
  $: open = detail ? openPayments(detail) : [];
  $: late = latePayments(open, today);
  $: upcoming = upcomingPayments([...open, ...(nextDetail ? openPayments(nextDetail) : [])], today);
  $: flow = detail ? moneyFlow(detail, late) : null;
  $: bank = detail ? bankSummary(detail, $paymentSources) : null;
  $: stillOpen = detail ? !isFinished(detail) : false;
  $: history = monthHistory(summaries, month, breakdown?.isValid ? breakdown.leftover : null);
  $: compared = breakdown?.isValid
    ? comparedWith(
        breakdown.leftover,
        summaries.find((summary) => summary.month === addMonths(month, -1))
      )
    : null;
  // One name for the money in the accounts, wherever it appears
  $: bankName = bankLabel(month, today);

  // "$4,789" and ".05", so the cents can sit smaller beside the dollars
  $: leftoverText = formatCurrency(breakdown?.leftover ?? 0);
  $: leftoverDollars = leftoverText.substring(0, leftoverText.lastIndexOf('.'));
  $: leftoverCents = leftoverText.substring(leftoverText.lastIndexOf('.'));

  // ---- Late --------------------------------------------------------------
  $: lateBills = late.filter((payment) => payment.type === 'bill');
  $: lateIncome = late.filter((payment) => payment.type === 'income');
  $: lateAside = [
    lateBills.length > 0
      ? `${countLine(lateBills.length, 'bill')} · ${formatCurrency(sumOf(late, 'bill'))}`
      : '',
    lateIncome.length > 0
      ? `${countLine(lateIncome.length, 'income')} · ${formatCurrency(sumOf(late, 'income'))}`
      : '',
  ].filter(Boolean);
  $: lateFooter =
    lateBills.length > 0 && breakdown?.isValid
      ? `Paying ${
          lateBills.length === 1
            ? 'it'
            : lateBills.length === 2
              ? 'both'
              : `all ${lateBills.length}`
        } today leaves ${formatCurrency(breakdown.bankBalances - sumOf(late, 'bill'))} in the bank.`
      : '';

  // ---- Next 7 days ---------------------------------------------------------
  $: upcomingOut = sumOf(upcoming, 'bill');
  $: upcomingIn = sumOf(upcoming, 'income');
  $: upcomingAside = [
    upcomingOut > 0 ? `${formatCurrency(upcomingOut)} out` : '',
    upcomingIn > 0 ? `${formatCurrency(upcomingIn)} in` : '',
  ].filter(Boolean);

  function dayLabel(date: string): { weekday: string; day: string } {
    if (date === today) return { weekday: 'Today', day: '' };
    const [year, monthNumber, day] = date.split('-').map(Number);
    return {
      weekday: new Date(year, monthNumber - 1, day).toLocaleDateString('en-US', {
        weekday: 'short',
      }),
      day: String(day),
    };
  }

  // ---- Recording a payment -------------------------------------------------
  let paying: OpenPayment | null = null;
  let undoToastId: string | undefined;

  function recordVerb(payment: OpenPayment): string {
    return payment.type === 'bill' ? 'Pay' : 'Receive';
  }

  function handleRecorded(event: CustomEvent<{ toastId?: string } | undefined>) {
    undoToastId = event.detail?.toastId;
    paying = null;
    load(month);
  }

  function handlePlanSaved() {
    paying = null;
    load(month);
  }

  async function undoPayment(payment: OpenPayment) {
    try {
      await apiClient.post(
        `/api/months/${payment.month}/${payment.type}s/${payment.instanceId}/occurrences/${payment.occurrenceId}/reopen`,
        {}
      );
      load(month);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to reopen');
    }
  }

  // An Undo left on screen would reopen a payment on a page nobody is looking at
  onDestroy(() => {
    if (undoToastId) removeToast(undoToastId);
  });

  // ---- Locking last month ----------------------------------------------------
  $: previousMonth = addMonths(month, -1);
  $: previousName = monthName(previousMonth);
  let confirmingLock = false;
  let locking = false;

  async function lockPreviousMonth() {
    if (locking) return;
    locking = true;
    try {
      await apiClient.post(`/api/months/${previousMonth}/lock`, {});
      success(`${formatMonthDisplay(previousMonth)} locked`);
      confirmingLock = false;
      load(month);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to lock month');
    } finally {
      locking = false;
    }
  }

  // ---- Creating the month ----------------------------------------------------
  let creating = false;

  async function handleCreateMonth() {
    if (!month) return;
    creating = true;
    try {
      const created = await monthsStore.createMonth(month);
      if (created) {
        success(`${formatMonthDisplay(month)} created`);
        load(month);
      } else {
        showError('Failed to create month');
      }
    } finally {
      creating = false;
    }
  }
</script>

<div class="dashboard">
  {#if loadError && !detail}
    <div class="load-error" role="alert">
      <p>{loadError}</p>
      <button class="btn btn-secondary" on:click={() => load(month)}>Try again</button>
    </div>
  {:else if loading && loadedMonth !== month}
    <div class="loading-state">
      <Spinner size={36} label="Loading..." />
    </div>
  {:else if !detail || !breakdown || !flow || !bank}
    <MonthNotCreated
      monthDisplay={month ? formatMonthDisplay(month) : 'This month'}
      {creating}
      on:create={handleCreateMonth}
    />
  {:else}
    <header class="dash-head">
      <p class="dash-date">
        {monthPositionLine(position, today)}
        {#if readOnly}
          <span class="badge locked">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect
                x="3"
                y="11"
                width="18"
                height="11"
                rx="2"
                stroke="currentColor"
                stroke-width="2"
              />
              <path
                d="M7 11V7a5 5 0 0 1 10 0v4"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
            Locked
          </span>
        {/if}
      </p>
      <a class="btn btn-secondary" href={budgetHref}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M5 12h14m0 0l-6-6m6 6l-6 6"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        Open Budget
      </a>
    </header>

    {#if previousFinished}
      <div class="lock-prompt">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="11" width="18" height="11" rx="2" stroke="currentColor" stroke-width="2" />
          <path
            d="M7 11V7a5 5 0 0 1 10 0v4"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
        <span>{previousName} is finished but not locked yet.</span>
        <button class="link" on:click={() => (confirmingLock = true)}>Lock {previousName}</button>
      </div>
    {/if}

    <!-- Left at month end -->
    <section class="card hero" aria-label="Left at month end">
      {#if breakdown.isValid}
        <div class="hero-main">
          <span class="eyebrow">Left at month end</span>
          <span class="hero-amount" class:negative={breakdown.leftover < 0}>
            {leftoverDollars}<span class="hero-cents">{leftoverCents}</span>
          </span>
          {#if compared}
            <p class="hero-note">
              <span class="compared" class:up={compared.direction === 'more'}>
                {#if compared.direction !== 'same'}
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d={compared.direction === 'more'
                        ? 'M3 17l6-6 4 4 8-8m0 0h-5m5 0v5'
                        : 'M3 7l6 6 4-4 8 8m0 0h-5m5 0v-5'}
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                {/if}
                <span>
                  {compared.direction === 'same'
                    ? `The same as ${compared.month}`
                    : `${formatCurrency(compared.difference)} ${compared.direction} than ${compared.month}`}
                </span>
              </span>
            </p>
          {/if}
          <p class="hero-note">
            {stillOpen ? 'If everything planned happens.' : 'Nothing is still to come.'}
          </p>
        </div>
        <dl class="equation">
          <div>
            <dt><span class="op" aria-hidden="true">&nbsp;</span>{bankName}</dt>
            <dd>{formatCurrency(breakdown.bankBalances)}</dd>
          </div>
          <div>
            <dt><span class="op">+</span>Income still to come</dt>
            <dd>{formatCurrency(breakdown.remainingIncome)}</dd>
          </div>
          <div>
            <dt><span class="op">−</span>Expenses still to pay</dt>
            <dd>{formatCurrency(breakdown.remainingExpenses)}</dd>
          </div>
          <div class="result">
            <dt><span class="op">=</span>Left at month end</dt>
            <dd>{leftoverText}</dd>
          </div>
        </dl>
      {:else}
        <div class="hero-warning" role="status">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path
              d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"
            />
          </svg>
          <div class="warning-copy">
            <p class="warning-title">What's left at month end can't be worked out yet</p>
            <p class="warning-text">
              {breakdown.errorMessage ?? 'Enter the bank balances to work it out.'}
            </p>
          </div>
          <a class="btn btn-sm btn-secondary" href={budgetHref}>Enter balances</a>
        </div>
      {/if}
    </section>

    <!-- Money in and out -->
    <section class="card" aria-labelledby="flow-title">
      <header class="card-head">
        <h2 id="flow-title">Money in and out</h2>
      </header>
      <MoneyFlow {flow} />
    </section>

    {#if isThisMonth || late.length > 0}
      <div class="pair" class:single={!isThisMonth}>
        <!-- Late -->
        <section class="card list-card" aria-labelledby="late-title">
          <header class="card-head">
            <h2 id="late-title" class:alert={late.length > 0}>
              {#if late.length > 0}
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path
                    d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"
                  />
                </svg>
              {/if}
              Late
            </h2>
            <span class="card-aside">
              {#each lateAside as part (part)}<span>{part}</span>{/each}
            </span>
          </header>
          {#if late.length === 0}
            <p class="all-clear">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M5 12l5 5L20 7"
                  stroke="currentColor"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Nothing is late.
            </p>
          {:else}
            <ul class="rows">
              {#each late.slice(0, LIST_LIMIT) as payment (payment.key)}
                <li class="row">
                  <div class="row-text">
                    <span class="row-title">
                      <span class="row-name">{payment.name}</span>
                      {#if payment.type === 'income'}
                        <span class="badge badge-success">Income</span>
                      {/if}
                    </span>
                    <span class="row-meta">{lateLine(payment, today)}</span>
                  </div>
                  <span class="row-amount">
                    {payment.type === 'income' ? '+' : ''}{formatCurrency(payment.amount)}
                  </span>
                  {#if !readOnly}
                    <button
                      class="btn btn-sm btn-secondary row-action"
                      aria-label="{recordVerb(payment)} {payment.name}"
                      on:click={() => (paying = payment)}
                    >
                      {recordVerb(payment)}
                    </button>
                  {/if}
                </li>
              {/each}
            </ul>
            {#if late.length > LIST_LIMIT}
              <a class="card-link" href={budgetHref}>
                {late.length - LIST_LIMIT} more in the Budget
              </a>
            {/if}
            {#if lateFooter}
              <p class="card-foot">{lateFooter}</p>
            {/if}
          {/if}
        </section>

        <!-- Next 7 days -->
        {#if isThisMonth}
          <section class="card list-card" aria-labelledby="upcoming-title">
            <header class="card-head">
              <h2 id="upcoming-title">Next 7 days</h2>
              <span class="card-aside">
                {#each upcomingAside as part (part)}<span>{part}</span>{/each}
              </span>
            </header>
            {#if upcoming.length === 0}
              <p class="all-clear quiet">Nothing is due in the next 7 days.</p>
            {:else}
              <ul class="rows">
                {#each upcoming.slice(0, LIST_LIMIT) as payment (payment.key)}
                  {@const label = dayLabel(payment.date)}
                  <li class="row">
                    <span class="row-day">
                      {label.weekday}
                      {#if label.day}<strong>{label.day}</strong>{/if}
                    </span>
                    <span class="row-name">{payment.name}</span>
                    {#if payment.type === 'income'}
                      <span class="badge badge-success">Income</span>
                    {/if}
                    <span class="row-amount">
                      {payment.type === 'income' ? '+' : ''}{formatCurrency(payment.amount)}
                    </span>
                  </li>
                {/each}
              </ul>
              {#if upcoming.length > LIST_LIMIT}
                <p class="card-foot">and {upcoming.length - LIST_LIMIT} more</p>
              {/if}
            {/if}
            {#if nextMonthMissing}
              <p class="card-foot">
                {monthName(addMonths(month, 1))} has not been created yet, so its first days are not shown.
              </p>
            {/if}
            <a class="card-link" href={budgetHref}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M5 12h14m0 0l-6-6m6 6l-6 6"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Everything in the Budget
            </a>
          </section>
        {/if}
      </div>
    {/if}

    <div class="pair">
      <!-- Month over month -->
      <section class="card" aria-labelledby="history-title">
        <header class="card-head">
          <h2 id="history-title">Month over month</h2>
          <span class="card-aside">left at month end</span>
        </header>
        <MonthHistory
          {history}
          projected={position.kind !== 'past' || stillOpen}
          on:select={(event) => goToMonth(event.detail)}
        />
      </section>

      <!-- In the bank -->
      <section class="card list-card" aria-labelledby="bank-title">
        <header class="card-head">
          <h2 id="bank-title">{bankName}</h2>
          <span class="card-aside">{bank.entered}</span>
        </header>
        {#if bank.rows.length === 0}
          <p class="all-clear quiet">No bank accounts are set up yet.</p>
        {:else}
          <dl class="bank-rows">
            {#each bank.rows as row (row.id)}
              <div>
                <dt>{row.name}</dt>
                <dd class:missing={row.balance === null}>
                  {row.balance === null ? 'Not entered' : formatCurrency(row.balance)}
                </dd>
              </div>
            {/each}
            <div class="total">
              <dt>Total</dt>
              <dd>{formatCurrency(bank.total)}</dd>
            </div>
          </dl>
        {/if}
        {#if !readOnly}
          <a class="card-link" href={budgetHref}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            Update balances
          </a>
        {/if}
      </section>
    </div>
  {/if}
</div>

<!-- The Budget's own dialog, so a payment is recorded the same way from either page -->
<EditCloseModal
  open={paying !== null}
  mode="record"
  type={paying?.type ?? 'bill'}
  month={paying?.month ?? month}
  instanceId={paying?.instanceId ?? ''}
  occurrenceId={paying?.occurrenceId ?? ''}
  itemName={paying?.name ?? ''}
  expectedAmount={paying?.amount ?? 0}
  expectedDate={paying?.date ?? ''}
  existingNotes={paying?.notes ?? ''}
  existingPaymentSourceId={paying?.paymentSourceId}
  onUndo={paying
    ? (
        (payment) => () =>
          undoPayment(payment)
      )(paying)
    : undefined}
  on:close={() => (paying = null)}
  on:saved={handlePlanSaved}
  on:closed={handleRecorded}
/>

<ConfirmDialog
  open={confirmingLock}
  title="Lock {formatMonthDisplay(previousMonth)}?"
  message="Locking stops changes to its bills, income and balances. You can unlock it again later."
  confirmText={locking ? 'Locking...' : `Lock ${previousName}`}
  confirmStyle="primary"
  on:confirm={lockPreviousMonth}
  on:cancel={() => (confirmingLock = false)}
/>

<style>
  .dashboard {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    max-width: var(--content-max-setup);
    margin: 0 auto;
    padding: var(--space-4) var(--content-padding) var(--content-padding);
  }

  .loading-state,
  .load-error {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-8) var(--space-5);
    color: var(--text-secondary);
    text-align: center;
  }

  .load-error p {
    margin: 0;
  }

  /* Date line and the way into the Budget */
  .dash-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .dash-date {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--font-size-md);
    color: var(--text-secondary);
  }

  .badge.locked {
    gap: var(--space-1);
    background: var(--purple-bg);
    color: var(--purple);
  }

  .lock-prompt {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-default);
    border-radius: var(--radius-md);
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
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

  /* Cards */
  .card {
    min-width: 0;
    padding: var(--space-5) var(--space-6);
    border: 1px solid var(--border-default);
    border-radius: var(--radius-lg);
    background: var(--bg-surface);
  }

  .card-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }

  .card-head h2 {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--font-size-lg);
    font-weight: 600;
    color: var(--text-primary);
  }

  .card-head h2.alert svg {
    color: var(--warning);
  }

  .card-aside {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0 var(--space-3);
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
    text-align: right;
  }

  .card-aside span {
    white-space: nowrap;
  }

  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--card-gap);
  }

  .pair.single {
    grid-template-columns: minmax(0, 1fr);
  }

  /* Left at month end */
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, calc(var(--space-8) * 11));
    align-items: center;
    gap: var(--space-6);
  }

  .hero-main {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }

  .eyebrow {
    font-size: var(--font-size-2xs);
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-secondary);
  }

  .hero-amount {
    font-size: calc(var(--font-size-xl) * 2.25);
    font-weight: 700;
    line-height: 1.1;
    letter-spacing: -0.02em;
    color: var(--text-primary);
  }

  .hero-amount.negative {
    color: var(--error);
  }

  .hero-cents {
    font-size: 0.45em;
    font-weight: 600;
    letter-spacing: 0;
    color: var(--text-secondary);
  }

  .hero-note {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  .compared {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-primary);
  }

  .compared.up svg {
    color: var(--success);
  }

  .equation {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
  }

  .equation div,
  .bank-rows div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .equation dt {
    display: flex;
    font-size: var(--font-size-md);
    color: var(--text-secondary);
  }

  .equation dd,
  .bank-rows dd {
    margin: 0;
    font-size: var(--font-size-md);
    color: var(--text-primary);
  }

  /* The signs line up in a column of their own */
  .op {
    flex-shrink: 0;
    width: var(--space-5);
    color: var(--text-secondary);
  }

  .equation .result,
  .bank-rows .total {
    margin-top: var(--space-1);
    padding-top: var(--space-2);
    border-top: 1px solid var(--border-default);
  }

  .equation .result dt,
  .equation .result dd,
  .bank-rows .total dt,
  .bank-rows .total dd {
    font-weight: 600;
    color: var(--text-primary);
  }

  .hero-warning {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    color: var(--warning);
  }

  .warning-copy {
    flex: 1;
    min-width: 0;
  }

  .warning-title {
    margin: 0;
    font-size: var(--font-size-md);
    font-weight: 600;
    color: var(--text-primary);
  }

  .warning-text {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  /* Lists: late, next 7 days, bank accounts */
  .list-card {
    display: flex;
    flex-direction: column;
  }

  .rows {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: calc(var(--control-height) + var(--space-1));
    padding: var(--space-1) 0;
    border-top: 1px solid var(--border-subtle);
  }

  .row:first-child {
    border-top: none;
  }

  .row-text {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .row-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--font-size-md);
    font-weight: 500;
    color: var(--text-primary);
  }

  .row-title {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  .row-title .row-name {
    flex: 0 1 auto;
  }

  /* Pay and Receive are the same width, so the amounts beside them line up */
  .row-action {
    flex-shrink: 0;
    min-width: calc(var(--space-8) * 2 + var(--space-3));
  }

  .row-meta {
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
  }

  .row-day {
    flex-shrink: 0;
    width: calc(var(--space-8) + var(--space-5));
    font-size: var(--font-size-sm);
    color: var(--text-secondary);
  }

  .row-day strong {
    color: var(--text-primary);
  }

  .row-amount {
    flex-shrink: 0;
    font-size: var(--font-size-md);
    color: var(--text-primary);
  }

  .all-clear {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--font-size-md);
    color: var(--text-primary);
  }

  .all-clear svg {
    color: var(--success);
  }

  .all-clear.quiet {
    color: var(--text-secondary);
  }

  .card-foot {
    margin: var(--space-3) 0 0;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
  }

  /* A card's closing line sits at its foot, so paired cards end level */
  .list-card > .card-foot:last-child,
  .list-card > .card-link:last-child {
    margin-top: auto;
    padding-top: var(--space-3);
  }

  .card-link {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    gap: var(--space-2);
    margin-top: var(--space-3);
    font-size: var(--font-size-sm);
    font-weight: 600;
    color: var(--accent);
    text-decoration: none;
  }

  .card-link:hover {
    text-decoration: underline;
  }

  .bank-rows {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
  }

  .bank-rows dt {
    font-size: var(--font-size-md);
    color: var(--text-secondary);
  }

  .bank-rows dd.missing {
    color: var(--text-tertiary);
  }

  /* Side by side, a card needs room for a name, an amount and a button */
  @media (max-width: 1100px) {
    .pair {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 860px) {
    .hero {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 768px) {
    .dashboard {
      padding: var(--space-3) var(--content-padding-mobile) var(--content-padding-mobile);
    }

    .card {
      padding: var(--space-4);
    }
  }
</style>
