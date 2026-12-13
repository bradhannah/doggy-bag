import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import MonthHistory from './MonthHistory.svelte';
import { monthHistory, type MonthSummary } from '$lib/dashboard/overview';

const summaries: MonthSummary[] = [
  { month: '2026-11', leftover: 431000, isValid: true },
  { month: '2026-10', leftover: 402000, isValid: true },
  { month: '2026-09', leftover: 343000, isValid: true },
  { month: '2026-08', leftover: 262000, isValid: true },
  { month: '2026-07', leftover: 308000, isValid: true },
];
const history = monthHistory(summaries, '2026-12', 478905);

describe('MonthHistory', () => {
  it('has a column for each month, with the month on screen picked out', () => {
    render(MonthHistory, { props: { history } });

    expect(screen.getByRole('button', { name: 'July: $3,080.00 left at month end' })).toBeEnabled();
    const current = screen.getByRole('button', { name: 'December: $4,789.05 left at month end' });
    expect(current).toBeDisabled();
    expect(current).toHaveAttribute('aria-current', 'true');
    // Only the month on screen carries its number on the chart
    expect(screen.getByText('$4,789')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(6);
  });

  it('opens a month when its column is chosen', async () => {
    const select = vi.fn();
    render(MonthHistory, {
      props: { history },
      events: { select: (event: CustomEvent<string>) => select(event.detail) },
    });

    await fireEvent.click(screen.getByRole('button', { name: /^October/ }));
    expect(select).toHaveBeenCalledWith('2026-10');
  });

  it('names the average line and says the month on screen is a projection', () => {
    render(MonthHistory, { props: { history } });

    expect(screen.getByText('5-month average $3,492')).toBeInTheDocument();
    expect(
      screen.getByText('Dec is projected; earlier months are what was left.')
    ).toBeInTheDocument();
  });

  it('drops "projected" once the month is over', () => {
    render(MonthHistory, { props: { history, projected: false } });
    expect(screen.getByText('What was left at the end of each month.')).toBeInTheDocument();
  });

  it('describes the whole chart for a screen reader', () => {
    render(MonthHistory, { props: { history } });
    expect(
      screen.getByRole('group', {
        name: /^Left at month end, by month\. July: \$3,080\.00, .*December: \$4,789\.05$/,
      })
    ).toBeInTheDocument();
  });

  it('marks a month whose balances were never entered', () => {
    const patchy = monthHistory(
      [
        { month: '2026-11', leftover: 431000, isValid: true },
        { month: '2026-10', leftover: 0, isValid: false },
        { month: '2026-09', leftover: 343000, isValid: true },
      ],
      '2026-12',
      478905
    );
    render(MonthHistory, { props: { history: patchy } });

    expect(screen.getByRole('button', { name: 'October: no balances entered' })).toBeEnabled();
    expect(screen.getByText('2-month average $3,870')).toBeInTheDocument();
  });

  it('draws a month that ended short below the line', () => {
    const short = monthHistory(
      [{ month: '2026-11', leftover: -120000, isValid: true }],
      '2026-12',
      300000
    );
    const { container } = render(MonthHistory, { props: { history: short } });

    expect(
      screen.getByRole('button', { name: 'November: -$1,200.00 left at month end' })
    ).toBeInTheDocument();
    expect(container.querySelectorAll('.bar.negative')).toHaveLength(1);
    expect(screen.getByText('-$2,000')).toBeInTheDocument();
    // One earlier month is not enough for an average
    expect(screen.queryByText(/average/)).not.toBeInTheDocument();
  });

  it('explains itself until two months have a number', () => {
    render(MonthHistory, { props: { history: monthHistory([], '2026-12', 478905) } });

    expect(
      screen.getByText(/Once two months have their bank balances entered/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
