<script lang="ts">
  import { onMount, onDestroy, afterUpdate } from 'svelte';
  import {
    detailedMonth,
    detailedMonthData,
    detailedMonthLoading,
    detailedMonthError,
  } from '../../stores/detailed-month';
  import CategorySection from './CategorySection.svelte';
  import SummarySidebar from './SummarySidebar.svelte';
  import AdHocForm from './AdHocForm.svelte';
  import OverdueBillsBanner from '../OverdueBillsBanner.svelte';
  import FilterBar from './FilterBar.svelte';
  import TabBar from '../shared/TabBar.svelte';
  import DataTableView from './views/DataTableView.svelte';

  import MonthNotCreated from '../MonthNotCreated.svelte';
  import { success, error as showError } from '../../stores/toast';
  import {
    widthMode,
    hidePaidItems,
    goToMonth,
    columnMode,
    filterScope,
    budgetTab,
    viewMode,
  } from '../../stores/ui';
  import type { BudgetTab } from '../../stores/ui';
  import { paymentSources, loadPaymentSourcesIfNeeded } from '../../stores/payment-sources';
  import { filterSectionsByQuery } from '../../lib/filter-sections';
  import { monthsStore, monthExists, monthlyLoading, monthIsReadOnly } from '../../stores/months';
  import Spinner from '../shared/Spinner.svelte';

  const BUDGET_TABS: { id: string; label: string }[] = [
    { id: 'expenses', label: 'Bills' },
    { id: 'income', label: 'Income' },
    { id: 'combined', label: 'Combined' },
  ];

  function handleTabChange(e: CustomEvent<string>) {
    budgetTab.set(e.detail as BudgetTab);
  }

  export let month: string;

  // AdHocForm state (Add bill / Add income at the top of each panel)
  let showAdHocForm = false;
  let adHocFormType: 'bill' | 'income' = 'bill';

  let pendingFilterCheck = false; // Auto-clear stale filter after refresh when no matches remain

  // Rows changed in this visit keep their place until the next payment is saved from a
  // dialog. Otherwise a paid row sinks to the end of its category or vanishes (Hide
  // completed), a finished category jumps to Completed, and another row's button slides
  // under the pointer.
  let heldItemIds = new Set<string>();
  // By category id: how the category was laid out before one of its rows changed
  type HeldSection = { wasComplete: boolean; order: string[] };
  let heldSections = new Map<string, HeldSection>();

  let filterQuery = '';
  let isFilterOpen = false;
  let filterBarRef: FilterBar | null = null;
  let scopeCategories = true;
  let scopeItems = true;
  let scopeBills = true;
  let scopeIncome = true;
  let scopeInitialized = false;
  let lastScopeSerialized = '';

  function _formatCurrency(cents: number): string {
    const dollars = cents / 100;
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
    }).format(dollars);
  }

  function formatMonthDisplay(monthStr: string): string {
    const [year, monthNum] = monthStr.split('-');
    const date = new Date(parseInt(year), parseInt(monthNum) - 1);
    return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }

  onMount(() => {
    // Sync URL month param to the global store
    goToMonth(month);
    // Note: detailedMonth.loadMonth() and monthsStore.loadMonth() are handled
    // by the reactive block `$: if (month)` below — no need to duplicate here.
    loadPaymentSourcesIfNeeded();

    window.addEventListener('keydown', handleGlobalKeydown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeydown);
    };
  });

  onDestroy(() => {
    detailedMonth.clear();
  });

  // Reload when month changes
  $: if (month) {
    releaseHeldRows();
    detailedMonth.loadMonth(month);
    monthsStore.loadMonth(month);
  }

  // Turning Hide completed on or off is a request to lay the list out again
  $: layOutAgain($hidePaidItems);

  // A reload of the month already on screen updates the list in place. Swapping it for a
  // spinner loses the click that lands meanwhile and rebuilds Find with the cursor in it.
  $: listOnScreen = $monthExists && $detailedMonthData?.month === month;

  $: if (!scopeInitialized) {
    scopeCategories = $filterScope.categories;
    scopeItems = $filterScope.items;
    scopeBills = $filterScope.bills;
    scopeIncome = $filterScope.income;
    scopeInitialized = true;
  }

  $: if (!scopeItems) {
    scopeBills = false;
    scopeIncome = false;
  }

  $: if (scopeItems && !scopeBills && !scopeIncome) {
    scopeBills = true;
    scopeIncome = true;
  }

  $: if (scopeInitialized) {
    const serialized = JSON.stringify({
      categories: scopeCategories,
      items: scopeItems,
      bills: scopeBills,
      income: scopeIncome,
    });
    if (serialized !== lastScopeSerialized) {
      lastScopeSerialized = serialized;
      filterScope.set({
        categories: scopeCategories,
        items: scopeItems,
        bills: scopeBills,
        income: scopeIncome,
      });
    }
  }

  type SectionLike = { category: { id: string }; items: { id: string; is_closed: boolean }[] };

  // Empty categories are available for planning, not completed work.
  // Use is_closed because that indicates the user has marked the item as done
  function allItemsClosed(section: SectionLike): boolean {
    return section.items.length > 0 && section.items.every((item) => item.is_closed);
  }

  // A category with a held row stays in the group it was in before the row changed
  function isSectionComplete(section: SectionLike, held: Map<string, HeldSection>): boolean {
    return held.get(section.category.id)?.wasComplete ?? allItemsClosed(section);
  }

  // Held rows stay visible even when completed items are hidden
  function isItemHidden(item: { id: string; is_closed: boolean }, held: Set<string>): boolean {
    return item.is_closed && !held.has(item.id);
  }

  // The server lists open items before paid ones. A category with a held row keeps the
  // order it had on screen; anything new goes after.
  function keepHeldOrder<T extends SectionLike>(
    sections: T[],
    held: Map<string, HeldSection>
  ): T[] {
    if (held.size === 0) return sections;
    return sections.map((section) => {
      const order = held.get(section.category.id)?.order;
      if (!order) return section;
      const rank = (id: string) => {
        const index = order.indexOf(id);
        return index === -1 ? order.length : index;
      };
      const items = [...section.items].sort((a, b) => rank(a.id) - rank(b.id));
      return { ...section, items };
    });
  }

  // Sort sections: incomplete first, complete/empty last
  function sortSections<T extends SectionLike>(sections: T[], held: Map<string, HeldSection>): T[] {
    return [...sections].sort((a, b) => {
      const aComplete = isSectionComplete(a, held);
      const bComplete = isSectionComplete(b, held);
      if (aComplete === bComplete) return 0;
      return aComplete ? 1 : -1;
    });
  }

  function releaseHeldRows() {
    if (heldItemIds.size > 0) heldItemIds = new Set();
    if (heldSections.size > 0) heldSections = new Map();
  }

  // Given the setting it follows only so that it runs again when the setting changes
  function layOutAgain(_hideCompleted: boolean) {
    releaseHeldRows();
  }

  // A row's payment, date or plan changed. Saving from a dialog lets earlier rows go at
  // that moment: the pointer is on the dialog, so the list can settle without a button
  // moving under it. Changes made straight in the row never move anything.
  function handleRowChanged(event: CustomEvent<{ itemId?: string; fromDialog?: boolean } | null>) {
    const { itemId, fromDialog } = event.detail ?? {};
    if (itemId) {
      if (fromDialog) releaseHeldRows();
      const data = $detailedMonthData;
      const section = data
        ? [...data.billSections, ...data.incomeSections].find((s) =>
            s.items.some((item) => item.id === itemId)
          )
        : undefined;
      heldItemIds = new Set([...heldItemIds, itemId]);
      if (section && !heldSections.has(section.category.id)) {
        heldSections = new Map<string, HeldSection>([
          ...heldSections,
          [
            section.category.id,
            {
              wasComplete: allItemsClosed(section),
              order: section.items.map((item) => item.id),
            },
          ],
        ]);
      }
    }
    refreshData();
  }

  function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tagName = target.tagName.toLowerCase();
    return (
      tagName === 'input' ||
      tagName === 'textarea' ||
      tagName === 'select' ||
      target.isContentEditable
    );
  }

  // Sorted sections (complete/empty at bottom)
  $: sortedBillSections = $detailedMonthData
    ? sortSections(keepHeldOrder($detailedMonthData.billSections, heldSections), heldSections)
    : [];
  $: sortedIncomeSections = $detailedMonthData
    ? sortSections(keepHeldOrder($detailedMonthData.incomeSections, heldSections), heldSections)
    : [];

  // Calculate total items for empty state checks
  $: totalBills = sortedBillSections.reduce((sum, section) => sum + section.items.length, 0);
  $: totalIncomes = sortedIncomeSections.reduce((sum, section) => sum + section.items.length, 0);

  // Calculate closed items for section header status
  $: closedBills = sortedBillSections.reduce(
    (sum, section) => sum + section.items.filter((item) => item.is_closed).length,
    0
  );
  $: closedIncomes = sortedIncomeSections.reduce(
    (sum, section) => sum + section.items.filter((item) => item.is_closed).length,
    0
  );

  // Separate active vs completed sections (always sorted: active first, completed last)
  $: activeBillSections = sortedBillSections.filter((s) => !isSectionComplete(s, heldSections));
  $: completedBillSections = sortedBillSections.filter((s) => isSectionComplete(s, heldSections));
  $: activeIncomeSections = sortedIncomeSections.filter((s) => !isSectionComplete(s, heldSections));
  $: completedIncomeSections = sortedIncomeSections.filter((s) =>
    isSectionComplete(s, heldSections)
  );

  // Calculate hidden counts for each active section (when toggle is on, this shows "X hidden" in header)
  // Map from section category id to hidden count
  $: billHiddenCounts = new Map(
    activeBillSections.map((s) => [
      s.category.id,
      $hidePaidItems ? s.items.filter((item) => isItemHidden(item, heldItemIds)).length : 0,
    ])
  );
  $: incomeHiddenCounts = new Map(
    activeIncomeSections.map((s) => [
      s.category.id,
      $hidePaidItems ? s.items.filter((item) => isItemHidden(item, heldItemIds)).length : 0,
    ])
  );

  // When toggle ON: filter closed items from active sections
  // When toggle OFF: show all items
  // Type assertion needed to maintain proper types after filter
  type BillSection = (typeof sortedBillSections)[number];
  type IncomeSection = (typeof sortedIncomeSections)[number];

  $: displayActiveBillSections = (
    $hidePaidItems
      ? activeBillSections.map((section) => ({
          ...section,
          items: section.items.filter((item) => !isItemHidden(item, heldItemIds)),
        }))
      : activeBillSections
  ) as BillSection[];

  $: displayActiveIncomeSections = (
    $hidePaidItems
      ? activeIncomeSections.map((section) => ({
          ...section,
          items: section.items.filter((item) => !isItemHidden(item, heldItemIds)),
        }))
      : activeIncomeSections
  ) as IncomeSection[];

  $: billScope = {
    categories: scopeCategories && scopeBills,
    items: scopeItems && scopeBills,
  };
  $: incomeScope = {
    categories: scopeCategories && scopeIncome,
    items: scopeItems && scopeIncome,
  };

  $: filteredActiveBillSections = filterSectionsByQuery(
    displayActiveBillSections as unknown as { items: { name?: string | null }[] }[],
    filterQuery,
    billScope,
    (section: unknown) => (section as BillSection).category.name
  ) as BillSection[];
  $: filteredCompletedBillSections = filterSectionsByQuery(
    completedBillSections as unknown as { items: { name?: string | null }[] }[],
    filterQuery,
    billScope,
    (section: unknown) => (section as BillSection).category.name
  ) as BillSection[];
  $: filteredActiveIncomeSections = filterSectionsByQuery(
    displayActiveIncomeSections as unknown as { items: { name?: string | null }[] }[],
    filterQuery,
    incomeScope,
    (section: unknown) => (section as IncomeSection).category.name
  ) as IncomeSection[];
  $: filteredCompletedIncomeSections = filterSectionsByQuery(
    completedIncomeSections as unknown as { items: { name?: string | null }[] }[],
    filterQuery,
    incomeScope,
    (section: unknown) => (section as IncomeSection).category.name
  ) as IncomeSection[];

  // Filter insurance sections through the same filter pipeline
  $: filteredInsuranceExpenseSection = (() => {
    const raw = $detailedMonthData?.insuranceExpenseSection;
    if (!raw || raw.items.length === 0) return null;
    const filtered = filterSectionsByQuery(
      [raw] as unknown as { items: { name?: string | null }[] }[],
      filterQuery,
      billScope,
      () => 'Insurance Expenses'
    );
    return (filtered.length > 0 ? filtered[0] : null) as typeof raw | null;
  })();

  $: filteredInsuranceReimbursementSection = (() => {
    const raw = $detailedMonthData?.insuranceReimbursementSection;
    if (!raw || raw.items.length === 0) return null;
    const filtered = filterSectionsByQuery(
      [raw] as unknown as { items: { name?: string | null }[] }[],
      filterQuery,
      incomeScope,
      () => 'Insurance Reimbursements'
    );
    return (filtered.length > 0 ? filtered[0] : null) as typeof raw | null;
  })();

  $: billMatchCount = filteredActiveBillSections.reduce(
    (sum, section) => sum + section.items.length,
    0
  );
  $: incomeMatchCount = filteredActiveIncomeSections.reduce(
    (sum, section) => sum + section.items.length,
    0
  );
  $: completedBillMatchCount = filteredCompletedBillSections.reduce(
    (sum, section) => sum + section.items.length,
    0
  );
  $: completedIncomeMatchCount = filteredCompletedIncomeSections.reduce(
    (sum, section) => sum + section.items.length,
    0
  );
  $: insuranceExpenseMatchCount = filteredInsuranceExpenseSection?.items.length ?? 0;
  $: insuranceReimbursementMatchCount = filteredInsuranceReimbursementSection?.items.length ?? 0;
  $: totalMatchCount =
    billMatchCount +
    incomeMatchCount +
    completedBillMatchCount +
    completedIncomeMatchCount +
    insuranceExpenseMatchCount +
    insuranceReimbursementMatchCount;
  $: filterHasQuery = filterQuery.trim().length > 0;
  $: hasMatches = totalMatchCount > 0;
  $: showNoMatches = filterHasQuery && !hasMatches;

  // Exported so the month header's Find button can open the same filter as Cmd/Ctrl+F
  export function openFilter() {
    if (!isFilterOpen) {
      isFilterOpen = true;
    }
    requestAnimationFrame(() => {
      filterBarRef?.focusAndSelect();
    });
  }

  function closeFilter() {
    filterQuery = '';
    isFilterOpen = false;
  }

  function handleFilterClear() {
    filterQuery = '';
    filterBarRef?.focusAndSelect();
  }

  function handleScopeChange() {
    // persisted via reactive sync
  }

  function handleFilterEscape() {
    closeFilter();
  }

  function handleFilterKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && isFilterOpen) {
      event.preventDefault();
      closeFilter();
    }
  }

  function handleGlobalKeydown(event: KeyboardEvent) {
    const isModKey = event.metaKey || event.ctrlKey;
    if (!isModKey) {
      return;
    }

    if (event.key.toLowerCase() !== 'f') {
      return;
    }

    if (isEditableTarget(event.target)) {
      return;
    }

    event.preventDefault();
    openFilter();
  }

  // Reload the month's data; the list stays on screen and updates in place.
  // Exported for the month header's Refresh button.
  export function refreshData() {
    pendingFilterCheck = true;

    detailedMonth.refresh();
    monthsStore.loadMonth(month);
  }

  // Auto-clear stale filter after refresh when last matched item was closed/changed.
  // Uses afterUpdate (imperative) instead of $: (reactive) to avoid a cyclical
  // dependency: filteredActiveBillSections → filterQuery → totalMatchCount → filterQuery.
  afterUpdate(() => {
    if (pendingFilterCheck && !$detailedMonthLoading) {
      pendingFilterCheck = false;
      if (filterQuery.trim().length > 0 && totalMatchCount === 0) {
        filterQuery = '';
      }
    }
  });

  // Create month data
  let creating = false;
  async function handleCreateMonth() {
    creating = true;
    try {
      const created = await monthsStore.createMonth(month);
      if (created) {
        success(`Month ${month} created`);
        // Reload detailed view
        detailedMonth.loadMonth(month);
      }
    } catch {
      showError('Failed to create month');
    } finally {
      creating = false;
    }
  }

  function openAdHocForm(type: 'bill' | 'income') {
    adHocFormType = type;
    showAdHocForm = true;
  }

  function handleAdHocCreated() {
    showAdHocForm = false;
    refreshData();
  }
</script>

<div class="detailed-view">
  <div
    class="content-wrapper"
    class:medium={$widthMode === 'medium'}
    class:wide={$widthMode === 'wide'}
    class:table-view={$viewMode === 'table'}
  >
    {#if $monthIsReadOnly && $monthExists}
      <div class="read-only-banner">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <rect x="3" y="11" width="18" height="11" rx="2" stroke="currentColor" stroke-width="2" />
          <path
            d="M7 11V7C7 4.23858 9.23858 2 12 2C14.7614 2 17 4.23858 17 7V11"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
        <span>This month is locked. Unlock it from Manage Months to make changes.</span>
      </div>
    {/if}

    {#if ($detailedMonthLoading || $monthlyLoading) && !listOnScreen}
      <div class="loading-state">
        <Spinner size={36} label="Loading detailed view..." />
      </div>
    {:else if !$monthExists}
      <MonthNotCreated
        monthDisplay={formatMonthDisplay(month)}
        {creating}
        on:create={handleCreateMonth}
      />
    {:else if $detailedMonthError}
      <div class="error-state">
        <p>{$detailedMonthError}</p>
        <button on:click={() => detailedMonth.loadMonth(month)}>Retry</button>
      </div>
    {:else if $detailedMonthData}
      <div class="detailed-layout" on:keydown={handleFilterKeydown}>
        <!-- Left: Summary Sidebar -->
        <SummarySidebar
          paymentSources={$paymentSources}
          bankBalances={$detailedMonthData.bankBalances}
          bankBalancesUpdatedAt={$detailedMonthData.bankBalancesUpdatedAt ?? {}}
          tallies={$detailedMonthData.tallies}
          leftoverBreakdown={$detailedMonthData.leftoverBreakdown}
          payoffSummaries={$detailedMonthData.payoffSummaries ?? []}
          {month}
          readOnly={$monthIsReadOnly}
          on:refresh={refreshData}
        />

        <!-- Right: Main Content -->
        <div class="main-content">
          <FilterBar
            bind:query={filterQuery}
            bind:categories={scopeCategories}
            bind:items={scopeItems}
            bind:bills={scopeBills}
            bind:income={scopeIncome}
            open={isFilterOpen}
            matchCount={totalMatchCount}
            bind:this={filterBarRef}
            on:clear={handleFilterClear}
            on:escape={handleFilterEscape}
            on:scopeChange={handleScopeChange}
          />
          <OverdueBillsBanner
            overdueBills={(
              $detailedMonthData as {
                overdue_bills?: { name: string; amount: number; due_date: string }[];
              }
            ).overdue_bills ?? []}
            description="These bills are past due and still unpaid."
          />

          <!-- Budget Tab Bar -->
          <div class="tab-bar-row">
            <TabBar tabs={BUDGET_TABS} active={$budgetTab} on:change={handleTabChange} />
          </div>

          {#if showNoMatches}
            <div class="no-matches">
              <h3>No matches</h3>
              <p>Try a different search, or press Esc to clear.</p>
            </div>
          {:else if $viewMode === 'classic'}
            <!-- ===== CLASSIC VIEW ===== -->
            <div class="sections-container" class:single-column={$columnMode === '1-col'}>
              {#if $budgetTab === 'expenses' || $budgetTab === 'combined'}
                <!-- Bills Section -->
                <section class="section bills-section">
                  <div class="section-header">
                    <div class="section-title">
                      <h2>Bills</h2>
                      {#if totalBills > 0}
                        <span class="section-status">{closedBills} of {totalBills} paid</span>
                      {/if}
                    </div>
                    {#if !$monthIsReadOnly}
                      <button
                        class="btn btn-sm btn-secondary"
                        on:click={() => openAdHocForm('bill')}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2.5"
                          stroke-linecap="round"
                          aria-hidden="true"
                        >
                          <path d="M12 5v14M5 12h14" />
                        </svg>
                        Add bill
                      </button>
                    {/if}
                  </div>
                  <div class="ledger-row ledger-column-labels" aria-hidden="true">
                    <span></span>
                    <span class="ledger-amount">Expected</span>
                    <span class="ledger-amount">Paid</span>
                    <span></span>
                  </div>

                  <!-- Insurance items still show when there are no bill categories -->
                  {#if sortedBillSections.length === 0}
                    <p class="empty-text">
                      No bill categories. <a href="/setup">Add categories in Manage.</a>
                    </p>
                  {/if}
                  {#each filteredActiveBillSections as section (section.category.id)}
                    <CategorySection
                      {section}
                      type="bills"
                      {month}
                      readOnly={$monthIsReadOnly}
                      hiddenCount={billHiddenCounts.get(section.category.id) ?? 0}
                      collapsed={false}
                      on:refresh={handleRowChanged}
                    />
                  {/each}

                  {#if filteredInsuranceExpenseSection && filteredInsuranceExpenseSection.items.length > 0}
                    <div class="insurance-divider">
                      <svg
                        class="insurance-icon"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                      >
                        <path
                          d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                      <span>Insurance Expenses</span>
                    </div>
                    <CategorySection
                      section={filteredInsuranceExpenseSection}
                      type="bills"
                      {month}
                      readOnly={$monthIsReadOnly}
                      hiddenCount={0}
                      collapsed={false}
                      on:refresh={handleRowChanged}
                    />
                  {/if}

                  {#if filteredCompletedBillSections.length > 0}
                    <div class="completed-divider">
                      <span>Completed</span>
                    </div>

                    {#each filteredCompletedBillSections as section (section.category.id)}
                      <CategorySection
                        {section}
                        type="bills"
                        {month}
                        readOnly={$monthIsReadOnly}
                        hiddenCount={0}
                        collapsed={$hidePaidItems}
                        on:refresh={handleRowChanged}
                      />
                    {/each}
                  {/if}
                </section>
              {/if}

              {#if $budgetTab === 'income' || $budgetTab === 'combined'}
                <!-- Income Section -->
                <section class="section income-section">
                  <div class="section-header">
                    <div class="section-title">
                      <h2>Income</h2>
                      {#if totalIncomes > 0}
                        <span class="section-status"
                          >{closedIncomes} of {totalIncomes} received</span
                        >
                      {/if}
                    </div>
                    {#if !$monthIsReadOnly}
                      <button
                        class="btn btn-sm btn-secondary"
                        on:click={() => openAdHocForm('income')}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2.5"
                          stroke-linecap="round"
                          aria-hidden="true"
                        >
                          <path d="M12 5v14M5 12h14" />
                        </svg>
                        Add income
                      </button>
                    {/if}
                  </div>
                  <div class="ledger-row ledger-column-labels" aria-hidden="true">
                    <span></span>
                    <span class="ledger-amount">Expected</span>
                    <span class="ledger-amount">Received</span>
                    <span></span>
                  </div>

                  <!-- Insurance items still show when there are no income categories -->
                  {#if sortedIncomeSections.length === 0}
                    <p class="empty-text">
                      No income categories. <a href="/setup">Add categories in Manage.</a>
                    </p>
                  {/if}
                  {#each filteredActiveIncomeSections as section (section.category.id)}
                    <CategorySection
                      {section}
                      type="income"
                      {month}
                      readOnly={$monthIsReadOnly}
                      hiddenCount={incomeHiddenCounts.get(section.category.id) ?? 0}
                      collapsed={false}
                      on:refresh={handleRowChanged}
                    />
                  {/each}

                  {#if filteredInsuranceReimbursementSection && filteredInsuranceReimbursementSection.items.length > 0}
                    <div class="insurance-divider">
                      <svg
                        class="insurance-icon"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                      >
                        <path
                          d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                      <span>Insurance Reimbursements</span>
                    </div>
                    <CategorySection
                      section={filteredInsuranceReimbursementSection}
                      type="income"
                      {month}
                      readOnly={$monthIsReadOnly}
                      hiddenCount={0}
                      collapsed={false}
                      on:refresh={handleRowChanged}
                    />
                  {/if}

                  {#if filteredCompletedIncomeSections.length > 0}
                    <div class="completed-divider">
                      <span>Completed</span>
                    </div>

                    {#each filteredCompletedIncomeSections as section (section.category.id)}
                      <CategorySection
                        {section}
                        type="income"
                        {month}
                        readOnly={$monthIsReadOnly}
                        hiddenCount={0}
                        collapsed={$hidePaidItems}
                        on:refresh={handleRowChanged}
                      />
                    {/each}
                  {/if}
                </section>
              {/if}
            </div>
          {:else}
            <!-- ===== ALTERNATE VIEWS (compact, accordion, table) ===== -->
            {#key $viewMode}
              <div class="alt-view-container">
                {#if $budgetTab === 'expenses' || $budgetTab === 'combined'}
                  <div class="alt-view-section">
                    <div class="alt-section-header">
                      <div class="section-title">
                        <h2>Bills</h2>
                        {#if totalBills > 0}
                          <span class="section-status">{closedBills} of {totalBills} paid</span>
                        {/if}
                      </div>
                      {#if !$monthIsReadOnly}
                        <button
                          class="btn btn-sm btn-secondary"
                          on:click={() => openAdHocForm('bill')}
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2.5"
                            stroke-linecap="round"
                            aria-hidden="true"
                          >
                            <path d="M12 5v14M5 12h14" />
                          </svg>
                          Add bill
                        </button>
                      {/if}
                    </div>
                    <DataTableView
                      sections={filteredActiveBillSections}
                      completedSections={filteredCompletedBillSections}
                      insuranceSection={filteredInsuranceExpenseSection}
                      hiddenCounts={billHiddenCounts}
                      type="bills"
                      {month}
                      readOnly={$monthIsReadOnly}
                      hidePaidItems={$hidePaidItems}
                      on:refresh={handleRowChanged}
                    />
                  </div>
                {/if}

                {#if $budgetTab === 'income' || $budgetTab === 'combined'}
                  <div class="alt-view-section">
                    <div class="alt-section-header">
                      <div class="section-title">
                        <h2>Income</h2>
                        {#if totalIncomes > 0}
                          <span class="section-status"
                            >{closedIncomes} of {totalIncomes} received</span
                          >
                        {/if}
                      </div>
                      {#if !$monthIsReadOnly}
                        <button
                          class="btn btn-sm btn-secondary"
                          on:click={() => openAdHocForm('income')}
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2.5"
                            stroke-linecap="round"
                            aria-hidden="true"
                          >
                            <path d="M12 5v14M5 12h14" />
                          </svg>
                          Add income
                        </button>
                      {/if}
                    </div>
                    <DataTableView
                      sections={filteredActiveIncomeSections}
                      completedSections={filteredCompletedIncomeSections}
                      insuranceSection={filteredInsuranceReimbursementSection}
                      hiddenCounts={incomeHiddenCounts}
                      type="income"
                      {month}
                      readOnly={$monthIsReadOnly}
                      hidePaidItems={$hidePaidItems}
                      on:refresh={handleRowChanged}
                    />
                  </div>
                {/if}
              </div>
            {/key}
          {/if}
        </div>
      </div>
    {/if}
  </div>
</div>

<!-- Quick Add Modal (from sidebar) -->
<AdHocForm
  bind:open={showAdHocForm}
  {month}
  type={adHocFormType}
  on:created={handleAdHocCreated}
  on:close={() => (showAdHocForm = false)}
/>

<style>
  .detailed-view {
    padding: var(--content-padding);
  }

  .content-wrapper {
    /* Note: container-type was removed because it breaks position:fixed for child drawers
       (fixed positioning becomes relative to the container instead of the viewport).
       Using media queries instead of container queries for responsive layout. */
    width: 100%;
    max-width: 100%;
    /* Center with auto margins */
    margin-left: auto;
    margin-right: auto;
    transition:
      width 0.3s ease,
      margin 0.3s ease;
  }

  .content-wrapper.medium {
    max-width: calc(
      var(--summary-sidebar-width) + var(--space-6) + (2 * var(--panel-width-medium)) +
        var(--space-6)
    );
  }

  .content-wrapper.medium.table-view {
    /* Table view is single-column, so narrower in medium mode */
    max-width: calc(
      var(--summary-sidebar-width) + var(--space-6) + var(--panel-width-single-medium)
    );
  }

  .content-wrapper.wide {
    /* Wide mode uses flexible width */
    width: 100%;
    max-width: 100%;
    margin-left: 0;
    margin-right: 0;
  }

  /* Main layout with sidebar */
  .detailed-layout {
    display: grid;
    grid-template-columns: var(--summary-sidebar-width) minmax(0, 1fr);
    gap: var(--space-6);
    align-items: start;
  }

  .main-content {
    min-width: 0; /* Prevent grid blowout */
  }

  /* Fit two panels when there is room; otherwise stack without horizontal overflow. */
  .sections-container {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--panel-width-medium)), 1fr));
    gap: var(--space-6);
  }

  .no-matches {
    grid-column: 1 / -1;
    padding: var(--space-5);
    border: 1px dashed var(--border-subtle);
    border-radius: var(--radius-md);
    color: var(--text-secondary);
    background: var(--bg-surface);
  }

  .no-matches h3 {
    margin: 0 0 var(--space-2) 0;
    color: var(--text-primary);
  }

  .no-matches p {
    margin: 0;
  }

  /* Single column mode: stack vertically (Bills on top, Income below) */
  /* Uses 2/3 of the total 2-column width, centered */
  .sections-container.single-column {
    grid-template-columns: minmax(0, var(--panel-width-single-medium));
    justify-content: center;
  }

  .sections-container.single-column .section {
    width: 100%;
    min-width: 0;
    max-width: var(--panel-width-single-medium);
  }

  /* Wide mode: flexible grid with two columns */
  .content-wrapper.wide .sections-container {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--panel-width-min-wide)), 1fr));
  }

  /* Wide mode + Single column: use wider single column width, centered */
  .content-wrapper.wide .sections-container.single-column {
    grid-template-columns: minmax(0, var(--panel-width-single-wide));
    justify-content: center;
  }

  .content-wrapper.wide .sections-container.single-column .section {
    width: 100%;
    min-width: 0;
    max-width: var(--panel-width-single-wide);
  }

  .section {
    background: var(--bg-surface);
    border-radius: var(--radius-xl);
    border: 1px solid var(--border-default);
    padding: var(--space-5);
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }

  /* Wide mode: flexible panels */
  .content-wrapper.wide .section {
    width: auto;
    min-width: 0;
    max-width: none;
  }

  .section-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: var(--control-height-sm);
    margin-bottom: var(--space-3);
    flex-wrap: wrap;
    gap: var(--space-4);
  }

  /* Panel name with its count beside it, as on the category rows below */
  .section-title {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    min-width: 0;
  }

  .section .ledger-column-labels {
    margin-bottom: var(--space-2);
  }

  .section-header h2 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .section-status {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .loading-state,
  .error-state {
    text-align: center;
    padding: calc(var(--space-8) * 2) var(--space-5);
    color: var(--text-secondary);
  }

  .error-state {
    color: var(--error);
  }

  .error-state button {
    margin-top: var(--space-4);
    padding: var(--space-2) var(--space-4);
    background: var(--accent);
    border: none;
    border-radius: var(--radius-sm);
    color: var(--text-inverse);
    font-weight: 500;
    cursor: pointer;
    transition: opacity 0.2s;
  }

  .error-state button:hover {
    opacity: 0.9;
  }

  .empty-text {
    color: var(--text-secondary);
    text-align: center;
    padding: calc(var(--space-5) * 2) var(--space-5);
  }
  .empty-text a {
    color: var(--accent);
  }

  /* Completed categories divider */
  .completed-divider {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: var(--space-4) 0 var(--space-3) 0;
    color: var(--text-tertiary);
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }

  .completed-divider::before,
  .completed-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--border-default);
  }

  /* Insurance section divider */
  .insurance-divider {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: var(--space-5) 0 var(--space-3) 0;
    color: var(--purple);
    font-size: 0.75rem;
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .insurance-divider::before,
  .insurance-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--purple-border);
  }

  .insurance-divider .insurance-icon {
    flex-shrink: 0;
    color: var(--purple);
  }

  /* Read-only banner styles */
  .read-only-banner {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    background: var(--warning-bg);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    margin-bottom: var(--section-gap);
    color: var(--warning);
  }

  .read-only-banner svg {
    flex-shrink: 0;
  }

  .read-only-banner span {
    font-size: 0.875rem;
  }

  /* Responsive: stack summary sidebar on smaller screens
     Breakpoint = nav sidebar (220) + summary sidebar (260) + gap (24) + main content min (600) = 1104px
     Rounded to 1100px for cleaner value */
  @media (max-width: 68.75rem) {
    .detailed-layout {
      grid-template-columns: 1fr;
    }
  }

  /* Note: Container queries were removed because container-type breaks position:fixed
     for child elements (drawers). Layout is now controlled by the widthMode store
     which applies .medium or .wide classes directly. */

  /* Mobile responsive */
  @media (max-width: 48rem) {
    .detailed-view {
      padding: 0 var(--content-padding-mobile) var(--content-padding-mobile)
        var(--content-padding-mobile);
    }
  }

  /* Budget Tab Bar */
  .tab-bar-row {
    margin-bottom: var(--space-4);
  }

  /* Alternate view container (compact, accordion, table) */
  .alt-view-container {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .alt-view-section {
    background: var(--bg-surface);
    border-radius: var(--radius-xl);
    border: 1px solid var(--border-default);
    padding: var(--space-4);
  }

  .alt-section-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: var(--control-height-sm);
    margin-bottom: var(--space-3);
    flex-wrap: wrap;
    gap: var(--space-4);
  }

  .alt-section-header h2 {
    margin: 0;
    font-size: 1.1rem;
    font-weight: 600;
    color: var(--text-primary);
  }
</style>
