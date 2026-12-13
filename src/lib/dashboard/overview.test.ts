import { describe, it, expect } from 'vitest';
import {
  addDays,
  addMonths,
  axisTicks,
  bankLabel,
  bankSummary,
  comparedWith,
  countLine,
  daysBetween,
  isFinished,
  lateLine,
  latePayments,
  moneyFlow,
  monthHistory,
  monthPosition,
  monthPositionLine,
  openAmounts,
  openPayments,
  sumOf,
  upcomingPayments,
  wholeDollars,
  type MonthSummary,
} from './overview';
import { bill, december, income, occ, section, source, tally } from './test-data';

const TODAY = '2026-12-12';

describe('dates', () => {
  it('counts whole days, across a clock change and a year end', () => {
    expect(daysBetween('2026-12-05', '2026-12-12')).toBe(7);
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(daysBetween('2026-12-12', '2027-01-02')).toBe(21);
    expect(daysBetween('2026-12-12', '2026-12-01')).toBe(-11);
  });

  it('steps days and months over a year end', () => {
    expect(addDays('2026-12-29', 6)).toBe('2027-01-04');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-02', -5)).toBe('2025-09');
  });

  it('writes whole dollars for axes', () => {
    expect(wholeDollars(478905)).toBe('$4,789');
    expect(wholeDollars(0)).toBe('$0');
    expect(wholeDollars(-12000)).toBe('-$120');
  });
});

describe('where today falls in the month', () => {
  it('counts the days left in the month on screen', () => {
    expect(monthPosition('2026-12', TODAY)).toEqual({ kind: 'current', daysLeft: 19 });
    expect(monthPositionLine(monthPosition('2026-12', TODAY), TODAY)).toBe(
      'Saturday, Dec 12 · 19 days left'
    );
    expect(monthPositionLine(monthPosition('2026-12', '2026-12-30'), '2026-12-30')).toBe(
      'Wednesday, Dec 30 · 1 day left'
    );
    expect(monthPositionLine(monthPosition('2026-12', '2026-12-31'), '2026-12-31')).toBe(
      'Thursday, Dec 31 · last day of the month'
    );
  });

  it('names the bank total "now" only while the month is not over', () => {
    expect(bankLabel('2026-12', TODAY)).toBe('In the bank now');
    expect(bankLabel('2027-01', TODAY)).toBe('In the bank now');
    expect(bankLabel('2026-11', TODAY)).toBe('In the bank');
  });

  it('says when another month ended or starts', () => {
    expect(monthPositionLine(monthPosition('2026-11', TODAY), TODAY)).toBe('Ended Nov 30');
    expect(monthPositionLine(monthPosition('2028-02', TODAY), TODAY)).toMatch(/^Starts Feb 1 · in/);
    expect(monthPositionLine(monthPosition('2027-01', TODAY), TODAY)).toBe(
      'Starts Jan 1 · in 20 days'
    );
    expect(monthPositionLine(monthPosition('2027-01', '2026-12-31'), '2026-12-31')).toBe(
      'Starts Jan 1 · in 1 day'
    );
  });
});

describe('payments still open', () => {
  const open = openPayments(december());

  it('lists every unrecorded payment by date, with what the dialog needs', () => {
    expect(open.map((p) => `${p.date.slice(8)} ${p.name}`)).toEqual([
      '05 Hydro',
      '05 Internet',
      '07 Gym Membership',
      '14 Car Insurance',
      '15 Salary',
      '17 Groceries',
      '18 Rewards Visa',
      '31 Groceries',
    ]);
    expect(open[0]).toMatchObject({
      key: 'bill:bill-Hydro:hydro',
      type: 'bill',
      month: '2026-12',
      instanceId: 'bill-Hydro',
      occurrenceId: 'hydro',
      amount: 11240,
      isPayoff: false,
      paymentSourceId: 'chequing',
    });
    expect(open.find((p) => p.name === 'Rewards Visa')?.isPayoff).toBe(true);
    expect(open.find((p) => p.name === 'Salary')?.type).toBe('income');
  });

  it('leaves out insurance lines, which follow their claim rather than a date', () => {
    const detail = december({
      billSections: [section([bill('Physio', [occ('p', 3, 9000)], { is_virtual: true })])],
      incomeSections: [],
    });
    expect(openPayments(detail)).toEqual([]);
  });

  it('calls a payment late the day after it was due', () => {
    const late = latePayments(open, TODAY);
    expect(late.map((p) => p.name)).toEqual(['Hydro', 'Internet', 'Gym Membership']);
    expect(sumOf(late, 'bill')).toBe(24238);
    expect(sumOf(late, 'income')).toBe(0);
    expect(lateLine(late[0], TODAY)).toBe('due Dec 5 · 7 days late');
    expect(latePayments(open, '2026-12-05')).toEqual([]);
    expect(latePayments(open, '2026-12-06').map((p) => p.name)).toEqual(['Hydro', 'Internet']);
  });

  it('never calls a credit card payoff late, as the Budget does not', () => {
    const names = latePayments(open, '2026-12-20').map((p) => p.name);
    expect(names).toContain('Groceries');
    expect(names).not.toContain('Rewards Visa');
  });

  it('words late income as expected, not due', () => {
    const salary = open.find((p) => p.name === 'Salary')!;
    expect(lateLine(salary, '2026-12-16')).toBe('expected Dec 15 · 1 day late');
    expect(countLine(1, 'income')).toBe('1 income');
    expect(countLine(1, 'bill')).toBe('1 bill');
    expect(countLine(3, 'bill')).toBe('3 bills');
  });

  it('takes the next seven days starting today', () => {
    const next = upcomingPayments(open, TODAY);
    expect(next.map((p) => `${p.date.slice(8)} ${p.name}`)).toEqual([
      '14 Car Insurance',
      '15 Salary',
      '17 Groceries',
      '18 Rewards Visa',
    ]);
    expect(sumOf(next, 'bill')).toBe(118041);
    expect(sumOf(next, 'income')).toBe(350000);
    // Today is in, the eighth day is not
    expect(upcomingPayments(open, '2026-12-14').map((p) => p.name)).toContain('Car Insurance');
    expect(upcomingPayments(open, '2026-12-11').map((p) => p.name)).not.toContain('Rewards Visa');
  });
});

describe('money in and out', () => {
  it('splits each side into done, late and still to come', () => {
    const detail = december();
    const flow = moneyFlow(detail, latePayments(openPayments(detail), TODAY));

    expect(flow.income).toEqual({ planned: 700000, done: 350000, late: 0, toCome: 350000 });
    expect(flow.expenses).toEqual({ planned: 380761, done: 194241, late: 24238, toCome: 162282 });
    expect(flow.unspoken).toBe(319239);
    // The open part is the equation's "still to pay"
    expect(flow.expenses.late + flow.expenses.toCome).toBe(
      detail.leftoverBreakdown.remainingExpenses
    );
  });

  it('counts late income, and expenses larger than income', () => {
    const detail = december({
      tallies: {
        ...december().tallies,
        totalIncome: tally(350000, 0),
        totalExpenses: tally(500000, 100000),
      },
      leftoverBreakdown: {
        bankBalances: 0,
        remainingIncome: 350000,
        remainingExpenses: 400000,
        leftover: -50000,
        isValid: true,
      },
    });
    const flow = moneyFlow(detail, latePayments(openPayments(detail), '2026-12-16'));
    expect(flow.income).toEqual({ planned: 350000, done: 0, late: 350000, toCome: 0 });
    expect(flow.unspoken).toBe(-150000);
  });

  describe('before the bank balances are entered', () => {
    // The leftover calculation answers with zeros until every balance is in
    const noBalances = {
      bankBalances: 0,
      remainingIncome: 0,
      remainingExpenses: 0,
      leftover: 0,
      isValid: false,
    };

    it('adds up what is still open the way the leftover calculation would', () => {
      const entered = december();
      expect(openAmounts(december({ leftoverBreakdown: noBalances }))).toEqual({
        income: entered.leftoverBreakdown.remainingIncome,
        expenses: entered.leftoverBreakdown.remainingExpenses,
      });
    });

    it('still draws the same bars', () => {
      const late = latePayments(openPayments(december()), TODAY);
      expect(moneyFlow(december({ leftoverBreakdown: noBalances }), late)).toEqual(
        moneyFlow(december(), late)
      );
    });

    it('counts a one-off bill, which the month totals leave out until it is paid', () => {
      const detail = december({
        billSections: [section([bill('Plumber', [occ('plumber', 9, 25000)], { is_adhoc: true })])],
        incomeSections: [],
        tallies: {
          ...december().tallies,
          totalExpenses: tally(0, 0),
          totalIncome: tally(0, 0),
        },
        leftoverBreakdown: noBalances,
      });
      const flow = moneyFlow(detail, latePayments(openPayments(detail), TODAY));

      expect(flow.expenses).toEqual({ planned: 25000, done: 0, late: 25000, toCome: 0 });
      expect(isFinished(detail)).toBe(false);
    });

    it('knows a month is finished from its rows alone', () => {
      const paid = december({
        billSections: [section([bill('Rent', [occ('rent', 1, 150000, true)])])],
        incomeSections: [section([income('Salary', [occ('s1', 1, 350000, true)])])],
        leftoverBreakdown: noBalances,
      });
      expect(isFinished(paid)).toBe(true);
      expect(isFinished(december({ leftoverBreakdown: noBalances }))).toBe(false);
    });

    it('counts a card payoff by its open payment, and insurance lines too', () => {
      const detail = december({
        billSections: [
          section([
            // Part paid: what is owed now is the open payment, not expected minus paid
            bill('Rewards Visa', [occ('paid', 3, 20000, true), occ('owed', 18, 45000)], {
              is_payoff_bill: true,
            }),
            bill('Rent', [occ('rent', 1, 150000, true)]),
          ]),
        ],
        incomeSections: [],
        insuranceExpenseSection: section([
          bill('Physio', [occ('physio', 3, 9000)], { is_virtual: true }),
        ]),
        insuranceReimbursementSection: section([income('Physio refund', [occ('refund', 3, 7200)])]),
        leftoverBreakdown: noBalances,
      });

      expect(openAmounts(detail)).toEqual({ income: 7200, expenses: 54000 });
    });
  });

  it('knows a month with nothing open is finished', () => {
    expect(isFinished(december())).toBe(false);
    expect(
      isFinished(
        december({
          leftoverBreakdown: {
            bankBalances: 296000,
            remainingIncome: 0,
            remainingExpenses: 0,
            leftover: 296000,
            isValid: true,
          },
        })
      )
    ).toBe(true);
  });
});

describe('in the bank now', () => {
  const sources = [
    source('chequing', 'Chequing'),
    source('savings', 'Savings'),
    source('cash', 'Cash', { type: 'cash' }),
    source('visa', 'Rewards Visa', { type: 'credit_card', pay_off_monthly: true }),
    source('nest', 'Nest egg', { exclude_from_leftover: true, is_savings: true }),
  ];

  it('lists the accounts the leftover counts, and they add up to its total', () => {
    const summary = bankSummary(december(), sources);
    expect(summary.rows).toEqual([
      { id: 'chequing', name: 'Chequing', balance: 171000 },
      { id: 'savings', name: 'Savings', balance: 120000 },
      { id: 'cash', name: 'Cash', balance: 5000 },
    ]);
    expect(summary.total).toBe(296000);
    expect(summary.entered).toBe('entered Dec 10');
  });

  it('gives the span when balances were entered on different days', () => {
    const detail = december({
      bankBalancesUpdatedAt: {
        chequing: new Date(2026, 11, 10, 9, 0).toISOString(),
        savings: new Date(2026, 11, 4, 9, 0).toISOString(),
        visa: new Date(2026, 11, 1, 9, 0).toISOString(),
      },
    });
    expect(bankSummary(detail, sources).entered).toBe('entered Dec 4 to Dec 10');
    expect(bankSummary(december({ bankBalancesUpdatedAt: {} }), sources).entered).toBe('');
  });

  it('shows an account with no balance yet, and totals what is entered', () => {
    const detail = december({
      bankBalances: { chequing: 171000 },
      leftoverBreakdown: {
        bankBalances: 0,
        remainingIncome: 0,
        remainingExpenses: 0,
        leftover: 0,
        isValid: false,
      },
    });
    const summary = bankSummary(detail, sources);
    expect(summary.rows.map((row) => row.balance)).toEqual([171000, null, null]);
    expect(summary.total).toBe(171000);
  });

  it('keeps a closed account that still has a balance, and one that was deleted', () => {
    const closed = [...sources, source('old', 'Old account', { is_active: false })];
    const detail = december({
      bankBalances: { ...december().bankBalances, old: 1000, gone: 2500 },
      leftoverBreakdown: { ...december().leftoverBreakdown, bankBalances: 299500 },
    });
    const summary = bankSummary(detail, closed);
    expect(summary.rows.slice(-2)).toEqual([
      { id: 'old', name: 'Old account', balance: 1000 },
      { id: '__other__', name: 'Other accounts', balance: 2500 },
    ]);
    expect(summary.rows.reduce((sum, row) => sum + (row.balance ?? 0), 0)).toBe(summary.total);
    // A closed account with nothing in it is not listed
    expect(bankSummary(december(), closed).rows.map((row) => row.id)).not.toContain('old');
  });
});

describe('month over month', () => {
  const summaries: MonthSummary[] = [
    { month: '2026-12', leftover: 111, isValid: true },
    { month: '2026-11', leftover: 431000, isValid: true },
    { month: '2026-10', leftover: 402000, isValid: true },
    { month: '2026-09', leftover: 343000, isValid: true },
    { month: '2026-08', leftover: 262000, isValid: true },
    { month: '2026-07', leftover: 308000, isValid: true },
    { month: '2026-06', leftover: 999999, isValid: true },
  ];

  it('takes six months ending with the one on screen, using its live number', () => {
    const history = monthHistory(summaries, '2026-12', 478905);
    expect(history.months.map((m) => m.label)).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(history.months.map((m) => m.value)).toEqual([
      308000, 262000, 343000, 402000, 431000, 478905,
    ]);
    expect(history.months.map((m) => m.current)).toEqual([false, false, false, false, false, true]);
    expect(history.average).toBe(349200);
    expect(history.averageCount).toBe(5);
  });

  it('leaves a gap for a month without balances, and starts at the first month with a number', () => {
    const patchy: MonthSummary[] = [
      { month: '2026-11', leftover: 431000, isValid: true },
      { month: '2026-10', leftover: 0, isValid: false },
      { month: '2026-09', leftover: 343000, isValid: true },
    ];
    const history = monthHistory(patchy, '2026-12', 478905);
    expect(history.months.map((m) => [m.label, m.value])).toEqual([
      ['Sep', 343000],
      ['Oct', null],
      ['Nov', 431000],
      ['Dec', 478905],
    ]);
    expect(history.average).toBe(387000);
    expect(history.averageCount).toBe(2);
  });

  it('gives no average from a single earlier month, and nothing without any numbers', () => {
    const one = monthHistory([{ month: '2026-11', leftover: 100, isValid: true }], '2026-12', 200);
    expect(one.months).toHaveLength(2);
    expect(one.average).toBeNull();
    expect(monthHistory([], '2026-12', null).months).toEqual([]);
  });

  it('compares this month with the one before', () => {
    expect(comparedWith(478905, summaries[1])).toEqual({
      difference: 47905,
      direction: 'more',
      month: 'November',
    });
    expect(comparedWith(400000, summaries[1])?.direction).toBe('less');
    expect(comparedWith(431000, summaries[1])?.direction).toBe('same');
    expect(comparedWith(1, { month: '2026-11', leftover: 0, isValid: false })).toBeNull();
    expect(comparedWith(1, undefined)).toBeNull();
  });
});

describe('axis ticks', () => {
  it('picks round steps and covers the tallest bar', () => {
    expect(axisTicks(0, 478905)).toEqual([0, 200000, 400000, 600000]);
    expect(axisTicks(0, 700000, 4, false)).toEqual([0, 200000, 400000, 600000]);
    expect(axisTicks(0, 700000)).toEqual([0, 200000, 400000, 600000, 800000]);
    expect(axisTicks(0, 90000)).toEqual([0, 25000, 50000, 75000, 100000]);
  });

  it('reaches below zero for a month that ended short', () => {
    expect(axisTicks(-120000, 300000)).toEqual([-200000, 0, 200000, 400000]);
  });

  it('is a single zero when there is nothing to show', () => {
    expect(axisTicks(0, 0)).toEqual([0]);
  });

  it('never steps by less than a dollar, so no two ticks read the same', () => {
    expect(axisTicks(0, 1, 4, false)).toEqual([0]);
    expect(axisTicks(0, 250)).toEqual([0, 100, 200, 300]);
  });
});
