<script lang="ts">
  /**
   * MonthHistory - What was left at the end of each of the last months, as columns,
   * with the month on screen picked out and the earlier months' average as a line.
   * Choosing another month's column opens that month.
   *
   * @prop history - The months to draw, oldest first
   * @prop projected - True while the month on screen is still under way
   * @event select - A month's column was chosen (YYYY-MM)
   */
  import { createEventDispatcher } from 'svelte';
  import type { MonthHistory } from '$lib/dashboard/overview';
  import { axisTicks, monthName, wholeDollars } from '$lib/dashboard/overview';
  import { formatCurrency } from '$lib/utils/format';

  export let history: MonthHistory;
  export let projected = true;

  const dispatch = createEventDispatcher<{ select: string }>();

  $: values = history.months
    .map((month) => month.value)
    .filter((value): value is number => value !== null);
  $: enough = values.length >= 2;
  $: ticks = axisTicks(
    Math.min(...values, history.average ?? 0),
    Math.max(...values, history.average ?? 0),
    3
  );
  $: low = ticks[0];
  $: high = ticks[ticks.length - 1];

  // Distance from the bottom of the plot, in percent
  function level(value: number, from: number, to: number): number {
    return to === from ? 0 : ((value - from) / (to - from)) * 100;
  }

  // Read out in place of the picture
  $: summary = history.months
    .map((month) =>
      month.value === null
        ? `${monthName(month.month)}: no balances`
        : `${monthName(month.month)}: ${formatCurrency(month.value)}`
    )
    .join(', ');

  $: current = history.months.find((month) => month.current);
</script>

{#if !enough}
  <p class="empty">
    Once two months have their bank balances entered, this compares what was left at the end of
    each.
  </p>
{:else}
  <div class="chart" role="group" aria-label="Left at month end, by month. {summary}">
    <div class="plot">
      {#each ticks as tick (tick)}
        <div class="grid-line" class:zero={tick === 0} style="bottom: {level(tick, low, high)}%">
          <span class="grid-label">{wholeDollars(tick)}</span>
        </div>
      {/each}

      {#if history.average !== null}
        <div class="average" style="bottom: {level(history.average, low, high)}%"></div>
      {/if}

      <div class="columns">
        {#each history.months as month (month.month)}
          {@const zero = level(0, low, high)}
          {@const top = month.value === null ? zero : level(month.value, low, high)}
          <button
            class="column"
            class:current={month.current}
            disabled={month.current}
            on:click={() => dispatch('select', month.month)}
            aria-label={month.value === null
              ? `${monthName(month.month)}: no balances entered`
              : `${monthName(month.month)}: ${formatCurrency(month.value)} left at month end`}
            aria-current={month.current ? 'true' : undefined}
          >
            {#if month.value === null}
              <span class="missing" style="bottom: {zero}%">–</span>
              <span class="tip" style="bottom: calc({zero}% + var(--space-5))">
                No balances entered
              </span>
            {:else}
              <span
                class="bar"
                class:negative={month.value < 0}
                style="bottom: {Math.min(zero, top)}%; height: {Math.abs(top - zero)}%"
              ></span>
              {#if month.current}
                <span class="value" style="bottom: calc({Math.max(zero, top)}% + var(--space-1))">
                  {wholeDollars(month.value)}
                </span>
              {:else}
                <span class="tip" style="bottom: calc({Math.max(zero, top)}% + var(--space-1))">
                  {monthName(month.month)} · {formatCurrency(month.value)}
                </span>
              {/if}
            {/if}
          </button>
        {/each}
      </div>
    </div>

    <div class="labels" aria-hidden="true">
      {#each history.months as month (month.month)}
        <span class="label" class:current={month.current}>{month.label}</span>
      {/each}
    </div>
  </div>

  <p class="caption">
    {#if history.average !== null}
      <span class="average-key">
        <span class="average-swatch" aria-hidden="true"></span>
        {history.averageCount}-month average {wholeDollars(history.average)}
      </span>
    {/if}
    <span>
      {#if projected && current}
        {current.label} is projected; earlier months are what was left.
      {:else}
        What was left at the end of each month.
      {/if}
    </span>
  </p>
{/if}

<style>
  .chart {
    /* Room on the left for the dollar labels of the grid lines */
    --gutter: calc(var(--space-8) + var(--space-5));
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    /* Space above the plot for the value over the tallest column */
    padding-top: var(--space-5);
  }

  .plot {
    position: relative;
    height: calc(var(--space-8) * 4);
    margin-left: var(--gutter);
  }

  .grid-line {
    position: absolute;
    left: 0;
    right: 0;
    height: 0;
    border-top: 1px solid var(--border-subtle);
  }

  .grid-line.zero {
    border-top-color: var(--border-default);
  }

  .grid-label {
    position: absolute;
    right: calc(100% + var(--space-2));
    top: 0;
    transform: translateY(-50%);
    font-size: var(--font-size-2xs);
    color: var(--text-tertiary);
    white-space: nowrap;
  }

  .average {
    position: absolute;
    left: 0;
    right: 0;
    height: 0;
    border-top: 1px dashed var(--text-secondary);
    pointer-events: none;
  }

  .average-key {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-primary);
    white-space: nowrap;
  }

  /* A short piece of the dashed line, as its key */
  .average-swatch {
    width: var(--space-5);
    height: 0;
    border-top: 1px dashed var(--text-secondary);
  }

  .columns {
    position: absolute;
    inset: 0;
    display: flex;
  }

  .column {
    position: relative;
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: none;
    border-radius: var(--radius-xs);
    background: transparent;
    font: inherit;
    cursor: pointer;
  }

  .column:disabled {
    cursor: default;
  }

  .column:hover:not(:disabled) {
    background: var(--bg-hover);
  }

  .bar {
    position: absolute;
    left: 28%;
    right: 28%;
    min-height: calc(var(--space-1) / 2);
    border-radius: var(--radius-xs) var(--radius-xs) 0 0;
    background: var(--text-tertiary);
  }

  .bar.negative {
    border-radius: 0 0 var(--radius-xs) var(--radius-xs);
  }

  .column.current .bar {
    background: var(--accent);
  }

  .value,
  .tip,
  .missing {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    white-space: nowrap;
  }

  .value {
    font-size: var(--font-size-sm);
    font-weight: 600;
    color: var(--text-primary);
  }

  .missing {
    font-size: var(--font-size-sm);
    color: var(--text-tertiary);
  }

  .tip {
    z-index: var(--z-sticky);
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border-default);
    border-radius: var(--radius-sm);
    background: var(--bg-elevated);
    box-shadow: var(--shadow-md);
    color: var(--text-primary);
    font-size: var(--font-size-xs);
    pointer-events: none;
    opacity: 0;
  }

  .column:hover .tip,
  .column:focus-visible .tip {
    opacity: 1;
  }

  .labels {
    display: flex;
    margin-left: var(--gutter);
  }

  .label {
    flex: 1;
    min-width: 0;
    text-align: center;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
  }

  .label.current {
    font-weight: 600;
    color: var(--text-primary);
  }

  .caption,
  .empty {
    margin: var(--space-3) 0 0;
    font-size: var(--font-size-xs);
    color: var(--text-secondary);
  }

  .caption {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
  }

  .empty {
    margin-top: 0;
  }
</style>
