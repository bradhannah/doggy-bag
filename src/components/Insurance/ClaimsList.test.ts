import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import ClaimsList from './ClaimsList.svelte';
import type { ClaimSubmission, InsuranceClaim } from '../../types/insurance';

const stores = vi.hoisted(() => ({ claims: [] as unknown[] }));

vi.mock('../../stores/insurance-claims', async () => {
  const { readable } = await import('svelte/store');
  return {
    insuranceClaims: readable(stores.claims),
    insuranceClaimsLoading: readable(false),
    loadInsuranceClaims: vi.fn(),
    updateSubmission: vi.fn(),
  };
});
vi.mock('../../stores/insurance-categories', async () => {
  const { readable } = await import('svelte/store');
  return { activeCategories: readable([]) };
});
vi.mock('../../stores/toast', () => ({ success: vi.fn(), error: vi.fn() }));

function sub(id: string, name: string, fields: Partial<ClaimSubmission>): ClaimSubmission {
  return {
    id,
    plan_id: id,
    plan_snapshot: { name },
    status: 'draft',
    amount_claimed: 9000,
    documents_sent: [],
    ...fields,
  };
}

function claim(fields: Partial<InsuranceClaim>): InsuranceClaim {
  return {
    id: `c${fields.claim_number}`,
    claim_number: 1,
    family_member_id: 'fm',
    family_member_name: 'Sam',
    category_id: 'physio',
    category_name: 'Physiotherapy',
    provider_name: 'Riverside Physio',
    service_date: '2026-12-03',
    total_amount: 9000,
    status: 'in_progress',
    documents: [],
    submissions: [],
    is_expected: false,
    bill_paid: true,
    created_at: '',
    updated_at: '',
    ...fields,
  };
}

function metaOf(title: string): HTMLElement {
  const row = screen.getByText(title).closest('.row') as HTMLElement;
  return row.querySelector('.row-meta') as HTMLElement;
}

describe('ClaimsList', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 12, 9, 0, 0));
    stores.claims.length = 0;
    stores.claims.push(
      claim({
        claim_number: 31,
        submissions: [sub('s31', 'Northern Health', { status: 'draft' })],
      }),
      claim({
        claim_number: 32,
        family_member_name: 'Robin',
        category_name: 'Dental',
        service_date: '2026-12-08',
        submissions: [
          sub('s32', 'Blue Cross', { status: 'pending', date_submitted: '2026-12-09' }),
        ],
      }),
      claim({
        claim_number: 28,
        family_member_name: 'Alex',
        category_name: 'Psychotherapy',
        service_date: '2025-11-12',
        submissions: [
          sub('s28', 'Blue Cross', {
            status: 'approved',
            amount_reimbursed: 12000,
            date_resolved: '2025-11-30',
          }),
        ],
      }),
      claim({
        claim_number: 40,
        family_member_name: 'Robin',
        category_name: 'Orthodontics',
        provider_name: 'Bright Smiles',
        service_date: '2027-01-14',
        status: 'expected',
        is_expected: true,
        expected_cost: 45000,
        expected_reimbursement: 31000,
      }),
      claim({
        claim_number: 20,
        category_name: 'Massage Therapy',
        service_date: '2026-10-02',
        status: 'closed',
        submissions: [
          sub('s20', 'Blue Cross', {
            status: 'paid',
            amount_reimbursed: 7200,
            date_paid: '2026-10-20',
          }),
        ],
      })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts every open row with the service date, then who it was for', () => {
    render(ClaimsList);

    expect(metaOf('#31 Physiotherapy')).toHaveTextContent('Dec 3 · Sam · Northern Health');
    expect(metaOf('#32 Dental')).toHaveTextContent('Dec 8 · Robin · Blue Cross · submitted Dec 9');
    // Another year: the service date and the decision both say which
    expect(metaOf('#28 Psychotherapy')).toHaveTextContent(
      'Nov 12, 2025 · Alex · Blue Cross · approved Nov 30, 2025'
    );
    expect(metaOf('Orthodontics')).toHaveTextContent(
      'Jan 14, 2027 · Robin · Bright Smiles · est. $310.00 back'
    );
  });

  it('marks the date so it stands out from the rest of the line', () => {
    render(ClaimsList);

    const date = within(metaOf('#31 Physiotherapy')).getByText('Dec 3');
    expect(date).toHaveClass('row-date');
    expect(date).toHaveAttribute('title', 'Service date');
    expect(within(metaOf('Orthodontics')).getByText('Jan 14, 2027')).toHaveAttribute(
      'title',
      'Appointment date'
    );
  });

  it('shows the service date and the person on finished claims too', async () => {
    render(ClaimsList);
    await fireEvent.click(screen.getByRole('tab', { name: 'Done' }));

    expect(metaOf('#20 Massage Therapy')).toHaveTextContent(
      'Oct 2 · Sam · Riverside Physio · received $72.00'
    );
  });
});
