import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import OccurrenceRow from './OccurrenceRow.svelte';
import { apiClient } from '../../lib/api/client';
import type { Occurrence } from '../../stores/detailed-month';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('../../lib/api/client', () => ({
  apiClient: { post: vi.fn().mockResolvedValue({}), put: vi.fn(), deletePath: vi.fn() },
}));
vi.mock('../../stores/toast', () => ({
  success: vi.fn(),
  error: vi.fn(),
  removeToast: vi.fn(),
}));
vi.mock('../../stores/insurance-claims', () => ({ updateSubmission: vi.fn() }));

function occurrence(overrides: Partial<Occurrence> = {}): Occurrence {
  return {
    id: 'occ-1',
    sequence: 1,
    expected_date: '2026-12-20',
    expected_amount: 12500,
    is_closed: false,
    is_adhoc: false,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function renderRow(props: Record<string, unknown> = {}, events: Record<string, () => void> = {}) {
  return render(OccurrenceRow, {
    props: {
      occurrence: occurrence(),
      month: '2026-12',
      instanceId: 'bill-1',
      itemName: 'Electric',
      ...props,
    },
    events,
  });
}

describe('OccurrenceRow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Dates only: the row compares the due day with today
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 12, 9, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('puts the record button in the Paid column of an open bill', () => {
    const { container } = renderRow();

    const paidCell = container.querySelector('[data-col="paid"]') as HTMLElement;
    const pay = within(paidCell).getByRole('button', { name: 'Pay Electric' });
    expect(pay).toHaveTextContent('Pay');
    expect(pay).toHaveClass('btn-tonal');
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Record payment/ })).not.toBeInTheDocument();
  });

  it('says Receive on income', () => {
    renderRow({ type: 'income', itemName: 'Salary' });

    expect(screen.getByRole('button', { name: 'Receive Salary' })).toHaveTextContent('Receive');
    expect(screen.getByText('Expected')).toBeInTheDocument();
  });

  it('flags a payment past its date as late and makes its button the filled one', () => {
    renderRow({ occurrence: occurrence({ expected_date: '2026-12-05' }) });

    expect(screen.getByText('7 days late')).toHaveClass('badge-warning');
    expect(screen.getByRole('button', { name: 'Pay Electric' })).toHaveClass('btn-primary');
  });

  it('is not late on the day it is due', () => {
    renderRow({ occurrence: occurrence({ expected_date: '2026-12-12' }) });

    expect(screen.queryByText(/late$/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay Electric' })).toHaveClass('btn-tonal');
  });

  it('counts a single day late without the plural', () => {
    renderRow({ occurrence: occurrence({ expected_date: '2026-12-11' }) });

    expect(screen.getByText('1 day late')).toBeInTheDocument();
  });

  it('shows the amount on a paid row and keeps Reopen in the menu', async () => {
    const updated = vi.fn();
    const { container } = renderRow(
      { occurrence: occurrence({ is_closed: true, closed_date: '2026-12-07' }) },
      { updated }
    );

    const paidCell = container.querySelector('[data-col="paid"]') as HTMLElement;
    expect(paidCell).toHaveTextContent('$125.00');
    expect(within(paidCell).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole('button', { name: 'More options for Electric' }));
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Reopen payment' }));

    await waitFor(() =>
      expect(apiClient.post).toHaveBeenCalledWith(
        '/api/months/2026-12/bills/bill-1/occurrences/occ-1/reopen',
        {}
      )
    );
    // A change made straight in the row must not let other rows move
    await waitFor(() => expect(updated).toHaveBeenCalledTimes(1));
    expect((updated.mock.calls[0] as unknown as [CustomEvent])[0].detail).toEqual({
      fromDialog: false,
    });
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
  });

  it('offers nothing to record in a locked month, but can still move the payment on', async () => {
    const { container } = renderRow({ readOnly: true });

    const paidCell = container.querySelector('[data-col="paid"]') as HTMLElement;
    expect(within(paidCell).queryByRole('button')).not.toBeInTheDocument();
    expect(paidCell).toHaveTextContent('—');

    await fireEvent.click(screen.getByRole('button', { name: 'More options for Electric' }));
    expect(screen.getByRole('menuitem', { name: 'Move to next month…' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Edit plan' })).not.toBeInTheDocument();
  });

  it('leaves card payoff payments to the item row', () => {
    const { container } = renderRow({ isPayoffBill: true });

    expect(container.querySelector('[data-col="paid"]')).toHaveTextContent('—');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
