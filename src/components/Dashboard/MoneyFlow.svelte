<script lang="ts">
  /**
   * MoneyFlow - Income and expenses for the month as two bars on one scale.
   *
   * Each bar is split into what has happened (solid), what is late (striped) and
   * what is still to come (faint). Every part is also written out in words under
   * its bar, so nothing depends on telling the colours apart.
   *
   * @prop flow - The month's income and expenses
   */
  import type { FlowBar, MoneyFlow } from '$lib/dashboard/overview';
  import { axisTicks, wholeDollars } from '$lib/dashboard/overview';
  import { formatCurrency } from '$lib/utils/format';

  export let flow: MoneyFlow;

  type PartKind = 'done' | 'late' | 'to-come';
  interface Part {
    kind: PartKind;
    amount: number;
    word: string;
  }

  function parts(bar: FlowBar, done: string, toCome: string): Part[] {
    const all: Part[] = [
      { kind: 'done', amount: bar.done, word: done },
      { kind: 'late', amount: bar.late, word: 'late' },
      { kind: 'to-come', amount: bar.toCome, word: toCome },
    ];
    return all.filter((part) => part.amount > 0);
  }

  function percent(amount: number, of: number): number {
    return of > 0 ? (amount / of) * 100 : 0;
  }

  function describe(name: string, bar: FlowBar, list: Part[]): string {
    if (list.length === 0) return `${name}: nothing planned`;
    return `${name}: ${list.map((part) => `${formatCurrency(part.amount)} ${part.word}`).join(', ')}`;
  }

  // Both bars share the scale of the larger one
  $: scale = Math.max(flow.income.planned, flow.expenses.planned, 1);
  $: ticks = axisTicks(0, scale, 4, false);
  $: rows = [
    {
      key: 'income',
      name: 'Income',
      bar: flow.income,
      parts: parts(flow.income, 'received', 'still to come'),
    },
    {
      key: 'expenses',
      name: 'Expenses',
      bar: flow.expenses,
      parts: parts(flow.expenses, 'paid', 'still to pay'),
    },
  ];

  // The gap after the shorter expenses bar is the income nothing is planned for;
  // the note sits in it when there is room, and under the bar when there is not
  $: expensesShare = percent(flow.expenses.planned, scale);
  $: unspokenNote =
    flow.unspoken > 0
      ? `${formatCurrency(flow.unspoken)} of income not spoken for`
      : flow.unspoken < 0
        ? `Expenses are ${formatCurrency(-flow.unspoken)} more than income`
        : '';
  $: noteBesideBar = flow.unspoken > 0 && expensesShare <= 65;
</script>

<div class="flow">
  {#each rows as row (row.key)}
    <div class="flow-row {row.key}">
      <div class="flow-label">
        <span class="flow-name">{row.name}</span>
        <span class="flow-planned">{formatCurrency(row.bar.planned)} planned</span>
      </div>
      <div class="flow-plot">
        <div class="track">
          <div
            class="bar"
            role="img"
            aria-label={describe(row.name, row.bar, row.parts)}
            style="width: {percent(row.bar.planned, scale)}%"
          >
            {#each row.parts as part (part.kind)}
              <div class="part {part.kind}" style="width: {percent(part.amount, row.bar.planned)}%">
                <span class="tip" aria-hidden="true">
                  {formatCurrency(part.amount)}
                  {part.word} · {Math.round(percent(part.amount, row.bar.planned))}%
                </span>
              </div>
            {/each}
          </div>
          {#if row.key === 'expenses' && noteBesideBar}
            <span class="note beside">{unspokenNote}</span>
          {/if}
        </div>
        <ul class="legend">
          {#each row.parts as part (part.kind)}
            <li>
              <span class="swatch {part.kind}" aria-hidden="true"></span>
              <span class="legend-amount">{formatCurrency(part.amount)}</span>
              {part.word}
            </li>
          {:else}
            <li class="nothing">Nothing planned</li>
          {/each}
        </ul>
        {#if row.key === 'expenses' && unspokenNote && !noteBesideBar}
          <p class="note" class:short={flow.unspoken < 0}>{unspokenNote}</p>
        {/if}
      </div>
    </div>
  {/each}

  <div class="flow-row axis-row" aria-hidden="true">
    <div class="flow-label"></div>
    <div class="axis">
      {#each ticks as tick (tick)}
        <span
          class="tick"
          class:first={tick === 0}
          class:last={percent(tick, scale) > 95}
          style="left: {percent(tick, scale)}%"
        >
          {wholeDollars(tick)}
        </span>
      {/each}
    </div>
  </div>
</div>

<style>
  .flow {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    /* The sliver between two parts of a bar, and the width of a stripe */
    --flow-gap: calc(var(--space-1) / 2);
  }

  .flow-row {
    display: grid;
    grid-template-columns: calc(var(--space-8) * 4) minmax(0, 1fr);
    gap: var(--space-4);
    align-items: start;
  }

  /* One hue per side: its solid and faint parts are both made from it */
  .flow-row.income {
    --hue: var(--income-color);
  }

  .flow-row.expenses {
    --hue: var(--expense-color);
  }

  .flow-label {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .flow-name {
    font-size: var(--font-size-md);
    font-weight: 600;
    color: var(--text-primary);
    line-height: var(--space-5);
  }

  .flow-planned {
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
  }

  .flow-plot {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
  }

  .track {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    height: var(--space-5);
  }

  .bar {
    display: flex;
    flex-shrink: 0;
    height: 100%;
    min-width: var(--space-1);
  }

  .part {
    position: relative;
    box-sizing: border-box;
    height: 100%;
    min-width: var(--space-1);
    background: var(--hue);
  }

  /* A sliver of the card between neighbours keeps them apart */
  .part + .part {
    border-left: var(--flow-gap) solid var(--bg-surface);
    background-clip: padding-box;
  }

  .part:first-child {
    border-top-left-radius: var(--radius-xs);
    border-bottom-left-radius: var(--radius-xs);
  }

  .part:last-child {
    border-top-right-radius: var(--radius-xs);
    border-bottom-right-radius: var(--radius-xs);
  }

  /* Late: striped, so it reads as late without relying on its colour */
  .part.late,
  .swatch.late {
    background-color: var(--warning-bg);
    background-image: repeating-linear-gradient(
      135deg,
      var(--warning) 0,
      var(--warning) var(--flow-gap),
      transparent var(--flow-gap),
      transparent calc(var(--flow-gap) * 3)
    );
    box-shadow: inset 0 0 0 1px var(--warning);
  }

  /* Still to come: the same hue, faint, with an edge so its length is clear */
  .part.to-come,
  .swatch.to-come {
    position: relative;
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--hue);
  }

  .part.to-come::before,
  .swatch.to-come::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--hue);
    opacity: 0.25;
  }

  .tip {
    position: absolute;
    left: 50%;
    bottom: calc(100% + var(--space-2));
    transform: translateX(-50%);
    z-index: var(--z-sticky);
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border-default);
    border-radius: var(--radius-sm);
    background: var(--bg-elevated);
    box-shadow: var(--shadow-md);
    color: var(--text-primary);
    font-size: var(--font-size-xs);
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
  }

  .part:hover .tip {
    opacity: 1;
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
  }

  .legend li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }

  .legend-amount {
    color: var(--text-primary);
    font-weight: 500;
  }

  .swatch {
    flex-shrink: 0;
    width: var(--space-2);
    height: var(--space-2);
    margin-right: calc(var(--space-1) / 2);
    border-radius: calc(var(--radius-xs) / 2);
    background: var(--hue);
  }

  .note {
    margin: 0;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
  }

  .note.beside {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .note.short {
    color: var(--warning);
  }

  .axis {
    position: relative;
    height: var(--space-5);
    border-top: 1px solid var(--border-subtle);
  }

  .tick {
    position: absolute;
    top: var(--space-2);
    transform: translateX(-50%);
    font-size: var(--font-size-2xs);
    color: var(--text-tertiary);
    white-space: nowrap;
  }

  .tick.first {
    transform: none;
  }

  .tick.last {
    transform: translateX(-100%);
  }

  /* Narrow cards stack the label over its bar */
  @media (max-width: 640px) {
    .flow-row {
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-1);
    }

    .flow-label {
      flex-direction: row;
      align-items: baseline;
      gap: var(--space-2);
    }

    .axis-row .flow-label {
      display: none;
    }
  }
</style>
