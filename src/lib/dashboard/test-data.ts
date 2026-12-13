/**
 * A month for the dashboard's tests: December 2026 with three late bills and the
 * second half of the salary still to come.
 */
import type {
  BillInstanceDetailed,
  CategorySection,
  DetailedMonthData,
  IncomeInstanceDetailed,
  Occurrence,
  SectionTally,
} from '../../stores/detailed-month';
import type { PaymentSource } from '../../stores/payment-sources';

export function occ(id: string, day: number, amount: number, closed = false): Occurrence {
  return {
    id,
    sequence: 1,
    expected_date: `2026-12-${String(day).padStart(2, '0')}`,
    expected_amount: amount,
    is_closed: closed,
    is_adhoc: false,
    created_at: '',
    updated_at: '',
  };
}

export function bill(
  name: string,
  occurrences: Occurrence[],
  fields: Partial<BillInstanceDetailed> = {}
): BillInstanceDetailed {
  const expected = occurrences.reduce((sum, o) => sum + o.expected_amount, 0);
  const paid = occurrences.filter((o) => o.is_closed).reduce((s, o) => s + o.expected_amount, 0);
  return {
    id: `bill-${name}`,
    bill_id: name,
    name,
    billing_period: 'monthly',
    expected_amount: expected,
    actual_amount: null,
    occurrences,
    occurrence_count: occurrences.length,
    is_extra_occurrence_month: false,
    total_paid: paid,
    remaining: expected - paid,
    is_closed: occurrences.every((o) => o.is_closed),
    is_adhoc: false,
    is_payoff_bill: false,
    due_date: null,
    closed_date: null,
    is_overdue: false,
    days_overdue: null,
    payment_source: { id: 'chequing', name: 'Chequing' },
    category_id: 'c',
    ...fields,
  };
}

export function income(name: string, occurrences: Occurrence[]): IncomeInstanceDetailed {
  const expected = occurrences.reduce((sum, o) => sum + o.expected_amount, 0);
  const received = occurrences
    .filter((o) => o.is_closed)
    .reduce((s, o) => s + o.expected_amount, 0);
  return {
    id: `income-${name}`,
    income_id: name,
    name,
    billing_period: 'bi_weekly',
    expected_amount: expected,
    actual_amount: null,
    occurrences,
    occurrence_count: occurrences.length,
    is_extra_occurrence_month: false,
    total_received: received,
    remaining: expected - received,
    is_closed: occurrences.every((o) => o.is_closed),
    is_adhoc: false,
    due_date: null,
    closed_date: null,
    is_overdue: false,
    payment_source: null,
    category_id: 'c',
  };
}

export function section(items: BillInstanceDetailed[] | IncomeInstanceDetailed[]): CategorySection {
  return {
    category: { id: 'c', name: 'Category', color: '', sort_order: 0 },
    items,
    subtotal: { expected: 0, actual: 0 },
  };
}

export const tally = (expected: number, actual: number): SectionTally => ({
  expected,
  actual,
  remaining: expected - actual,
});

/** December as in the chosen design: three late bills, the salary's second half to come */
export function december(fields: Partial<DetailedMonthData> = {}): DetailedMonthData {
  const zero = tally(0, 0);
  return {
    month: '2026-12',
    billSections: [
      section([
        bill('Rent', [occ('rent', 1, 150000, true)]),
        bill('Hydro', [occ('hydro', 5, 11240)]),
        bill('Internet', [occ('internet', 5, 7999)]),
        bill('Gym Membership', [occ('gym', 7, 4999)]),
        bill('Car Insurance', [occ('car', 14, 13800)]),
        bill('Groceries', [occ('g1', 3, 44241, true), occ('g2', 17, 44241), occ('g3', 31, 44241)]),
        bill('Rewards Visa', [occ('visa', 18, 60000)], { is_payoff_bill: true }),
      ]),
    ],
    incomeSections: [
      section([income('Salary', [occ('s1', 1, 350000, true), occ('s2', 15, 350000)])]),
    ],
    tallies: {
      bills: zero,
      adhocBills: zero,
      ccPayoffs: zero,
      insuranceExpenses: zero,
      totalExpenses: tally(380761, 194241),
      income: zero,
      adhocIncome: zero,
      insuranceReimbursements: zero,
      totalIncome: tally(700000, 350000),
    },
    leftover: 459480,
    leftoverBreakdown: {
      bankBalances: 296000,
      remainingIncome: 350000,
      remainingExpenses: 186520,
      leftover: 459480,
      isValid: true,
    },
    overdue_bills: [],
    payoffSummaries: [],
    insuranceExpenseSection: null,
    insuranceReimbursementSection: null,
    bankBalances: { chequing: 171000, savings: 120000, cash: 5000, visa: -60000, nest: 900000 },
    bankBalancesUpdatedAt: {
      chequing: new Date(2026, 11, 10, 9, 0).toISOString(),
      savings: new Date(2026, 11, 10, 9, 5).toISOString(),
      cash: new Date(2026, 11, 10, 23, 30).toISOString(),
    },
    lastUpdated: '',
    ...fields,
  };
}

export function source(
  id: string,
  name: string,
  fields: Partial<PaymentSource> = {}
): PaymentSource {
  return {
    id,
    name,
    type: 'bank_account',
    is_active: true,
    created_at: '',
    updated_at: '',
    ...fields,
  };
}
