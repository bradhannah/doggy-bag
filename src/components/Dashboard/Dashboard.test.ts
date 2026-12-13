import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import Dashboard from './Dashboard.svelte';
import { apiClient, ApiError } from '$lib/api/client';
import { currentMonth } from '../../stores/ui';
import { monthsStore } from '../../stores/months';
import { removeToast, success } from '../../stores/toast';
import type { DetailedMonthData } from '../../stores/detailed-month';
import type { MonthSummary } from '$lib/dashboard/overview';
import { bill, december, occ, section, tally } from '$lib/dashboard/test-data';

vi.mock('$lib/api/client', () => {
  class ApiError extends Error {
    constructor(
      message: string,
      public readonly status: number
    ) {
      super(message);
    }
  }
  return { apiClient: { get: vi.fn(), post: vi.fn().mockResolvedValue({}) }, ApiError };
});
vi.mock('../../stores/toast', () => ({
  success: vi.fn(() => 'toast-1'),
  error: vi.fn(),
  removeToast: vi.fn(),
}));
vi.mock('../../stores/months', () => ({ monthsStore: { createMonth: vi.fn() } }));
vi.mock('../../stores/payment-sources', async () => {
  const { writable } = await import('svelte/store');
  const { source } = await import('$lib/dashboard/test-data');
  return {
    paymentSources: writable([
      source('chequing', 'Chequing'),
      source('savings', 'Savings'),
      source('cash', 'Cash', { type: 'cash' }),
      source('visa', 'Rewards Visa', { type: 'credit_card', pay_off_monthly: true }),
      source('nest', 'Nest egg', { exclude_from_leftover: true }),
    ]),
    loadPaymentSources: vi.fn(),
    loadPaymentSourcesIfNeeded: vi.fn(),
  };
});

const SUMMARIES: MonthSummary[] = [
  { month: '2026-12', leftover: 0, isValid: true },
  { month: '2026-11', leftover: 431000, isValid: true, is_read_only: true },
  { month: '2026-10', leftover: 402000, isValid: true, is_read_only: true },
];

/** A month with nothing left open */
function finished(month: string): DetailedMonthData {
  const base = december();
  return {
    ...base,
    month,
    billSections: [],
    incomeSections: [],
    tallies: {
      ...base.tallies,
      totalExpenses: tally(380761, 380761),
      totalIncome: tally(700000, 700000),
    },
    leftoverBreakdown: {
      bankBalances: 296000,
      remainingIncome: 0,
      remainingExpenses: 0,
      leftover: 296000,
      isValid: true,
    },
  };
}

/** Answers the dashboard's requests from a table of month → data */
function serve(months: Record<string, DetailedMonthData>, summaries: MonthSummary[] = SUMMARIES) {
  vi.mocked(apiClient.get).mockImplementation(async (path: string) => {
    if (path === '/api/months') return { months: summaries };
    const month = /^\/api\/months\/(\d{4}-\d{2})\/detailed$/.exec(path)?.[1];
    if (month && months[month]) return months[month];
    throw new ApiError('Month not found', 404);
  });
}

function detailRequests(): string[] {
  return vi
    .mocked(apiClient.get)
    .mock.calls.map(([path]) => path)
    .filter((path) => path.endsWith('/detailed'));
}

function today(year: number, month: number, day: number) {
  vi.setSystemTime(new Date(year, month - 1, day, 10, 0));
}

beforeEach(() => {
  vi.clearAllMocks();
  // Only the date is faked: timers still run, so waiting for the page works
  vi.useFakeTimers({ toFake: ['Date'] });
  today(2026, 12, 12);
  currentMonth.set('2026-12');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Dashboard', () => {
  it('leads with what will be left at month end, and how that adds up', async () => {
    serve({ '2026-12': december() });
    render(Dashboard);

    const hero = await screen.findByRole('region', { name: 'Left at month end' });
    expect(within(hero).getByText('$4,594')).toBeInTheDocument();
    expect(within(hero).getByText('.80')).toBeInTheDocument();
    expect(within(hero).getByText('$284.80 more than November')).toBeInTheDocument();
    expect(within(hero).getByText('If everything planned happens.')).toBeInTheDocument();

    const rows = within(hero)
      .getAllByRole('term')
      .map((term) => `${term.textContent?.trim()} ${term.nextElementSibling?.textContent}`);
    expect(rows).toEqual([
      'In the bank now $2,960.00',
      '+Income still to come $3,500.00',
      '−Expenses still to pay $1,865.20',
      '=Left at month end $4,594.80',
    ]);

    expect(screen.getByText('Saturday, Dec 12 · 19 days left')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Budget' })).toHaveAttribute(
      'href',
      '/month/2026-12'
    );
  });

  it('shows money in and out, with what is late split from what is still to come', async () => {
    serve({ '2026-12': december() });
    render(Dashboard);

    expect(
      await screen.findByRole('img', {
        name: 'Income: $3,500.00 received, $3,500.00 still to come',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: 'Expenses: $1,942.41 paid, $242.38 late, $1,622.82 still to pay',
      })
    ).toBeInTheDocument();
  });

  it('lists what is late, oldest first, with a button to record each', async () => {
    serve({ '2026-12': december() });
    render(Dashboard);

    const late = await screen.findByRole('region', { name: 'Late' });
    const items = within(late).getAllByRole('listitem');
    expect(items.map((item) => item.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Hydro due Dec 5 · 7 days late $112.40 Pay',
      'Internet due Dec 5 · 7 days late $79.99 Pay',
      'Gym Membership due Dec 7 · 5 days late $49.99 Pay',
    ]);
    expect(within(late).getByText('3 bills · $242.38')).toBeInTheDocument();
    expect(
      within(late).getByText('Paying all 3 today leaves $2,717.62 in the bank.')
    ).toBeInTheDocument();
  });

  it('lists the next seven days, income marked as income', async () => {
    serve({ '2026-12': december() });
    render(Dashboard);

    const upcoming = await screen.findByRole('region', { name: 'Next 7 days' });
    const items = within(upcoming).getAllByRole('listitem');
    expect(items.map((item) => item.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Mon 14 Car Insurance $138.00',
      'Tue 15 Salary Income +$3,500.00',
      'Thu 17 Groceries $442.41',
      'Fri 18 Rewards Visa $600.00',
    ]);
    expect(within(upcoming).getByText('$1,180.41 out')).toBeInTheDocument();
    expect(within(upcoming).getByText('$3,500.00 in')).toBeInTheDocument();
    // Nothing to record here: these are not due yet
    expect(within(upcoming).queryByRole('button')).not.toBeInTheDocument();
  });

  it('lists the accounts behind "In the bank now", adding up to the same total', async () => {
    serve({ '2026-12': december() });
    render(Dashboard);

    const bank = await screen.findByRole('region', { name: 'In the bank now' });
    const rows = within(bank)
      .getAllByRole('term')
      .map((term) => `${term.textContent} ${term.nextElementSibling?.textContent?.trim()}`);
    expect(rows).toEqual([
      'Chequing $1,710.00',
      'Savings $1,200.00',
      'Cash $50.00',
      'Total $2,960.00',
    ]);
    expect(within(bank).getByText('entered Dec 10')).toBeInTheDocument();
    expect(within(bank).getByRole('link', { name: 'Update balances' })).toHaveAttribute(
      'href',
      '/month/2026-12'
    );
  });

  it('says when nothing is late and nothing is coming up', async () => {
    serve({ '2026-12': finished('2026-12') });
    render(Dashboard);

    expect(await screen.findByText('Nothing is late.')).toBeInTheDocument();
    expect(screen.getByText('Nothing is due in the next 7 days.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pay / })).not.toBeInTheDocument();
  });

  it('caps a long list and points to the Budget for the rest', async () => {
    const many = Array.from({ length: 9 }, (_, index) =>
      bill(`Bill ${index + 1}`, [occ(`b${index}`, index + 1, 1000)])
    );
    serve({ '2026-12': december({ billSections: [section(many)], incomeSections: [] }) });
    render(Dashboard);

    const late = await screen.findByRole('region', { name: 'Late' });
    expect(within(late).getAllByRole('listitem')).toHaveLength(6);
    expect(within(late).getByRole('link', { name: '3 more in the Budget' })).toHaveAttribute(
      'href',
      '/month/2026-12'
    );
    expect(within(late).getByText('9 bills · $90.00')).toBeInTheDocument();
  });

  describe('recording a payment', () => {
    it('opens the Budget’s payment dialog for the row, then reloads the numbers', async () => {
      serve({ '2026-12': december() });
      render(Dashboard);

      await fireEvent.click(await screen.findByRole('button', { name: 'Pay Hydro' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Hydro')).toBeInTheDocument();
      const before = detailRequests().length;

      await fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment $112.40' }));

      await waitFor(() =>
        expect(apiClient.post).toHaveBeenCalledWith(
          '/api/months/2026-12/bills/bill-Hydro/occurrences/hydro/close',
          expect.objectContaining({ expected_amount: 11240, payment_source_id: 'chequing' })
        )
      );
      await waitFor(() => expect(detailRequests().length).toBeGreaterThan(before));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('offers Undo, which reopens that payment', async () => {
      serve({ '2026-12': december() });
      render(Dashboard);

      await fireEvent.click(await screen.findByRole('button', { name: 'Pay Hydro' }));
      await fireEvent.click(await screen.findByRole('button', { name: 'Record payment $112.40' }));
      await waitFor(() => expect(success).toHaveBeenCalled());

      const action = vi.mocked(success).mock.calls[0][2];
      expect(action?.label).toBe('Undo');
      action?.run();

      await waitFor(() =>
        expect(apiClient.post).toHaveBeenCalledWith(
          '/api/months/2026-12/bills/bill-Hydro/occurrences/hydro/reopen',
          {}
        )
      );
    });

    it('takes its Undo away when the page is left', async () => {
      serve({ '2026-12': december() });
      const { unmount } = render(Dashboard);

      await fireEvent.click(await screen.findByRole('button', { name: 'Pay Hydro' }));
      await fireEvent.click(await screen.findByRole('button', { name: 'Record payment $112.40' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      unmount();

      expect(removeToast).toHaveBeenCalledWith('toast-1');
    });

    it('records income as received', async () => {
      today(2026, 12, 16);
      serve({ '2026-12': december() });
      render(Dashboard);

      const late = await screen.findByRole('region', { name: 'Late' });
      expect(within(late).getByText('expected Dec 15 · 1 day late')).toBeInTheDocument();
      expect(within(late).getByText('1 income · $3,500.00')).toBeInTheDocument();

      await fireEvent.click(within(late).getByRole('button', { name: 'Receive Salary' }));
      await fireEvent.click(await screen.findByRole('button', { name: /^Record receipt/ }));

      await waitFor(() =>
        expect(apiClient.post).toHaveBeenCalledWith(
          '/api/months/2026-12/incomes/income-Salary/occurrences/s2/close',
          expect.objectContaining({ expected_amount: 350000 })
        )
      );
    });
  });

  describe('before the bank balances are entered', () => {
    const missing = () =>
      december({
        bankBalances: {},
        bankBalancesUpdatedAt: {},
        leftoverBreakdown: {
          bankBalances: 0,
          remainingIncome: 0,
          remainingExpenses: 0,
          leftover: 0,
          isValid: false,
          errorMessage: 'Enter bank balances to calculate leftover. Missing: Chequing, Cash',
        },
      });

    it('says so instead of showing a number, and links to where they are entered', async () => {
      serve({ '2026-12': missing() });
      render(Dashboard);

      const hero = await screen.findByRole('region', { name: 'Left at month end' });
      expect(
        within(hero).getByText("What's left at month end can't be worked out yet")
      ).toBeInTheDocument();
      expect(within(hero).getByText(/Missing: Chequing, Cash/)).toBeInTheDocument();
      expect(within(hero).getByRole('link', { name: 'Enter balances' })).toHaveAttribute(
        'href',
        '/month/2026-12'
      );
      expect(within(hero).queryByText('$0')).not.toBeInTheDocument();
    });

    it('still shows the bars, what is late, and each account as not entered', async () => {
      serve({ '2026-12': missing() });
      render(Dashboard);

      expect(await screen.findByRole('img', { name: /^Expenses: .*\$242\.38 late/ })).toBeVisible();
      const late = screen.getByRole('region', { name: 'Late' });
      expect(within(late).getAllByRole('listitem')).toHaveLength(3);
      // Without a bank total there is nothing to say about what paying leaves
      expect(within(late).queryByText(/today leaves/)).not.toBeInTheDocument();

      const bank = screen.getByRole('region', { name: 'In the bank now' });
      expect(within(bank).getAllByText('Not entered')).toHaveLength(3);
    });
  });

  describe('another month', () => {
    it('offers to create a month that does not exist yet', async () => {
      serve({});
      vi.mocked(monthsStore.createMonth).mockResolvedValue(true);
      render(Dashboard);

      expect(await screen.findByText('Month Not Created')).toBeInTheDocument();
      serve({ '2026-12': december() });
      await fireEvent.click(screen.getByRole('button', { name: /Create Month/ }));

      expect(monthsStore.createMonth).toHaveBeenCalledWith('2026-12');
      expect(await screen.findByRole('region', { name: 'Left at month end' })).toBeInTheDocument();
    });

    it('drops Next 7 days for a month that is over, and calls its bank total "In the bank"', async () => {
      today(2027, 1, 5);
      serve({ '2026-12': december() });
      render(Dashboard);

      expect(await screen.findByText('Ended Dec 31')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Next 7 days' })).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'In the bank' })).toBeInTheDocument();
      // What is still open in it is all late by now
      const late = screen.getByRole('region', { name: 'Late' });
      // (the card's payoff is never called late)
      expect(within(late).getByText('6 bills · $1,265.20')).toBeInTheDocument();
      expect(within(late).getByText('1 income · $3,500.00')).toBeInTheDocument();
    });

    it('shows neither list for a finished month that is over', async () => {
      today(2027, 1, 5);
      serve({ '2026-12': finished('2026-12') });
      render(Dashboard);

      expect(await screen.findByText('Nothing is still to come.')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Late' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Next 7 days' })).not.toBeInTheDocument();
    });

    it('says when a month ahead starts', async () => {
      today(2026, 11, 20);
      serve({ '2026-12': december() });
      render(Dashboard);

      expect(await screen.findByText('Starts Dec 1 · in 11 days')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Late' })).not.toBeInTheDocument();
    });

    it('marks a locked month and offers nothing that would change it', async () => {
      today(2027, 1, 5);
      serve({ '2026-12': december() }, [
        { month: '2026-12', leftover: 0, isValid: true, is_read_only: true },
      ]);
      render(Dashboard);

      expect(await screen.findByText('Locked')).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Late' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Pay / })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Update balances' })).not.toBeInTheDocument();
    });

    it('opens the month chosen in the month-over-month chart', async () => {
      serve({ '2026-12': december(), '2026-11': finished('2026-11') });
      render(Dashboard);

      await fireEvent.click(
        await screen.findByRole('button', { name: 'November: $4,310.00 left at month end' })
      );

      expect(await screen.findByText('Ended Nov 30')).toBeInTheDocument();
    });

    it('ignores a slow answer for a month that is no longer on screen', async () => {
      let answerDecember: (detail: DetailedMonthData) => void = () => {};
      vi.mocked(apiClient.get).mockImplementation((path: string) => {
        if (path === '/api/months') return Promise.resolve({ months: SUMMARIES });
        if (path === '/api/months/2026-12/detailed') {
          return new Promise((resolve) => (answerDecember = resolve));
        }
        if (path === '/api/months/2026-11/detailed') return Promise.resolve(finished('2026-11'));
        return Promise.reject(new ApiError('Month not found', 404));
      });
      render(Dashboard);
      currentMonth.set('2026-11');

      expect(await screen.findByText('Ended Nov 30')).toBeInTheDocument();
      answerDecember(december());
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(screen.getByText('Ended Nov 30')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Late' })).not.toBeInTheDocument();
    });
  });

  describe('the days after month end', () => {
    it('includes the first days of next month in the next seven days', async () => {
      today(2026, 12, 29);
      const january: DetailedMonthData = {
        ...finished('2027-01'),
        billSections: [
          section([
            bill('Rent', [{ ...occ('jan-rent', 1, 150000), expected_date: '2027-01-01' }]),
            bill('Hydro', [{ ...occ('jan-hydro', 5, 11240), expected_date: '2027-01-05' }]),
          ]),
        ],
      };
      serve({ '2026-12': december(), '2027-01': january });
      render(Dashboard);

      const upcoming = await screen.findByRole('region', { name: 'Next 7 days' });
      await waitFor(() =>
        expect(
          within(upcoming)
            .getAllByRole('listitem')
            .map((item) => item.textContent?.replace(/\s+/g, ' ').trim())
        ).toEqual(['Thu 31 Groceries $442.41', 'Fri 1 Rent $1,500.00'])
      );
    });

    it('says so when next month does not exist yet', async () => {
      today(2026, 12, 29);
      serve({ '2026-12': december() });
      render(Dashboard);

      expect(
        await screen.findByText(
          'January has not been created yet, so its first days are not shown.'
        )
      ).toBeInTheDocument();
    });

    it('does not ask for next month while the seven days stay inside this one', async () => {
      serve({ '2026-12': december() });
      render(Dashboard);

      await screen.findByRole('region', { name: 'Next 7 days' });
      expect(detailRequests()).not.toContain('/api/months/2027-01/detailed');
    });
  });

  describe('locking last month', () => {
    const unlocked: MonthSummary[] = [
      { month: '2026-12', leftover: 0, isValid: true },
      { month: '2026-11', leftover: 431000, isValid: true },
    ];

    it('suggests it once last month is finished, and locks it on confirmation', async () => {
      serve({ '2026-12': december(), '2026-11': finished('2026-11') }, unlocked);
      render(Dashboard);

      expect(
        await screen.findByText('November is finished but not locked yet.')
      ).toBeInTheDocument();
      await fireEvent.click(screen.getByRole('button', { name: 'Lock November' }));

      const dialog = await screen.findByRole('dialog', { name: 'Lock November 2026?' });
      expect(apiClient.post).not.toHaveBeenCalled();
      await fireEvent.click(within(dialog).getByRole('button', { name: 'Lock November' }));

      await waitFor(() =>
        expect(apiClient.post).toHaveBeenCalledWith('/api/months/2026-11/lock', {})
      );
      await waitFor(() => expect(success).toHaveBeenCalledWith('November 2026 locked'));
    });

    it('says nothing while last month still has something open', async () => {
      serve({ '2026-12': december(), '2026-11': { ...december(), month: '2026-11' } }, unlocked);
      render(Dashboard);

      await screen.findByRole('region', { name: 'Left at month end' });
      await waitFor(() => expect(detailRequests()).toContain('/api/months/2026-11/detailed'));
      expect(screen.queryByText(/not locked yet/)).not.toBeInTheDocument();
    });

    it('does not look at a month that is already locked', async () => {
      serve({ '2026-12': december(), '2026-11': finished('2026-11') });
      render(Dashboard);

      await screen.findByRole('region', { name: 'Left at month end' });
      expect(detailRequests()).toEqual(['/api/months/2026-12/detailed']);
      expect(screen.queryByText(/not locked yet/)).not.toBeInTheDocument();
    });
  });

  it('offers to try again when the month cannot be loaded', async () => {
    vi.mocked(apiClient.get).mockRejectedValue(new Error('Backend not responding'));
    render(Dashboard);

    expect(await screen.findByRole('alert')).toHaveTextContent('Backend not responding');
    serve({ '2026-12': december() });
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('region', { name: 'Left at month end' })).toBeInTheDocument();
  });
});
