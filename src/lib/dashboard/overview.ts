/**
 * What the Dashboard shows, worked out from the same month data the Budget page
 * uses, so the two pages never disagree about a number.
 */
import type {
  BillInstanceDetailed,
  CategorySection,
  DetailedMonthData,
  IncomeInstanceDetailed,
} from '../../stores/detailed-month';
import type { PaymentSource } from '../../stores/payment-sources';

const DAY_MS = 86_400_000;

function utcDay(date: string): number {
  const [year, month, day] = date.substring(0, 10).split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Whole days from one YYYY-MM-DD date to another; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcDay(to) - utcDay(from)) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  return new Date(utcDay(date) + days * DAY_MS).toISOString().substring(0, 10);
}

export function addMonths(month: string, count: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + count, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function lastDayOf(month: string): string {
  return addDays(`${addMonths(month, 1)}-01`, -1);
}

function localDate(date: string): Date {
  const [year, month, day] = date.substring(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** "Dec 5" */
export function shortDate(date: string): string {
  return localDate(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "December", or "Dec" */
export function monthName(month: string, length: 'long' | 'short' = 'long'): string {
  return localDate(`${month}-01`).toLocaleDateString('en-US', { month: length });
}

/** Whole dollars for axes and bar labels: "$4,789", "-$120" */
export function wholeDollars(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Math.round(cents / 100));
}

// ---------------------------------------------------------------------------
// Where today falls in the month
// ---------------------------------------------------------------------------

export type MonthPosition =
  | { kind: 'current'; daysLeft: number }
  | { kind: 'past'; lastDay: string }
  | { kind: 'future'; firstDay: string; startsIn: number };

export function monthPosition(month: string, today: string): MonthPosition {
  const thisMonth = today.substring(0, 7);
  if (month === thisMonth)
    return { kind: 'current', daysLeft: daysBetween(today, lastDayOf(month)) };
  if (month < thisMonth) return { kind: 'past', lastDay: lastDayOf(month) };
  const firstDay = `${month}-01`;
  return { kind: 'future', firstDay, startsIn: daysBetween(today, firstDay) };
}

/**
 * The name for the money in the accounts, the same on the Dashboard and in the
 * Budget. A month that is over has no "now".
 */
export function bankLabel(month: string, today: string): string {
  return month < today.substring(0, 7) ? 'In the bank' : 'In the bank now';
}

/** "Saturday, Dec 12 · 19 days left" */
export function monthPositionLine(position: MonthPosition, today: string): string {
  if (position.kind === 'past') return `Ended ${shortDate(position.lastDay)}`;
  if (position.kind === 'future') {
    const { startsIn } = position;
    return `Starts ${shortDate(position.firstDay)} · in ${startsIn} day${startsIn === 1 ? '' : 's'}`;
  }
  const weekday = localDate(today).toLocaleDateString('en-US', { weekday: 'long' });
  const { daysLeft } = position;
  const left =
    daysLeft === 0 ? 'last day of the month' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;
  return `${weekday}, ${shortDate(today)} · ${left}`;
}

// ---------------------------------------------------------------------------
// Payments still open
// ---------------------------------------------------------------------------

/** One open payment of a bill or an income, as the Budget lists it. */
export interface OpenPayment {
  key: string;
  type: 'bill' | 'income';
  month: string;
  instanceId: string;
  occurrenceId: string;
  name: string;
  date: string;
  amount: number;
  /** A credit card's payoff: it is never called late */
  isPayoff: boolean;
  paymentSourceId?: string;
  notes?: string;
}

function sectionPayments(
  month: string,
  sections: CategorySection[],
  type: 'bill' | 'income'
): OpenPayment[] {
  const payments: OpenPayment[] = [];
  for (const section of sections) {
    for (const item of section.items as (BillInstanceDetailed | IncomeInstanceDetailed)[]) {
      // Insurance lines follow their claim, not a due date
      if (item.is_virtual) continue;
      for (const occurrence of item.occurrences ?? []) {
        if (occurrence.is_closed) continue;
        payments.push({
          key: `${type}:${item.id}:${occurrence.id}`,
          type,
          month,
          instanceId: item.id,
          occurrenceId: occurrence.id,
          name: item.name,
          date: occurrence.expected_date,
          amount: occurrence.expected_amount,
          isPayoff: type === 'bill' && (item as BillInstanceDetailed).is_payoff_bill === true,
          paymentSourceId: occurrence.payment_source_id ?? item.payment_source?.id,
          notes: occurrence.notes,
        });
      }
    }
  }
  return payments;
}

function byDate(a: OpenPayment, b: OpenPayment): number {
  return a.date.localeCompare(b.date) || a.name.localeCompare(b.name);
}

/** Every bill and income payment of the month that has not been recorded yet. */
export function openPayments(detail: DetailedMonthData): OpenPayment[] {
  return [
    ...sectionPayments(detail.month, detail.billSections, 'bill'),
    ...sectionPayments(detail.month, detail.incomeSections, 'income'),
  ].sort(byDate);
}

/**
 * Open payments whose day has passed, oldest first. A credit card's payoff is left
 * out, as it is in the Budget: it has no due date of its own to be late for.
 */
export function latePayments(payments: OpenPayment[], today: string): OpenPayment[] {
  return payments.filter((payment) => payment.date < today && !payment.isPayoff).sort(byDate);
}

/** Open payments from today through the next `days` days (today counts as the first). */
export function upcomingPayments(payments: OpenPayment[], today: string, days = 7): OpenPayment[] {
  const last = addDays(today, days - 1);
  return payments.filter((payment) => payment.date >= today && payment.date <= last).sort(byDate);
}

export function sumOf(payments: OpenPayment[], type: 'bill' | 'income'): number {
  return payments
    .filter((payment) => payment.type === type)
    .reduce((sum, payment) => sum + payment.amount, 0);
}

/** "due Dec 5 · 7 days late" */
export function lateLine(payment: OpenPayment, today: string): string {
  const days = daysBetween(payment.date, today);
  const verb = payment.type === 'bill' ? 'due' : 'expected';
  return `${verb} ${shortDate(payment.date)} · ${days} day${days === 1 ? '' : 's'} late`;
}

/** "3 bills · $242.38", "1 income · $3,250.00" */
export function countLine(count: number, type: 'bill' | 'income'): string {
  if (type === 'income') return `${count} income`;
  return `${count} bill${count === 1 ? '' : 's'}`;
}

// ---------------------------------------------------------------------------
// Money in and out
// ---------------------------------------------------------------------------

export interface FlowBar {
  /** Everything planned for the month: what has happened plus what is still open */
  planned: number;
  /** Received, or paid */
  done: number;
  /** Still open, and past its day */
  late: number;
  /** Still open, and not due yet */
  toCome: number;
}

export interface MoneyFlow {
  income: FlowBar;
  expenses: FlowBar;
  /** Planned income that no planned expense uses; negative when expenses are larger */
  unspoken: number;
}

function flowBar(done: number, remaining: number, lateAmount: number): FlowBar {
  const open = Math.max(0, remaining);
  const late = Math.min(open, Math.max(0, lateAmount));
  return { planned: Math.max(0, done) + open, done: Math.max(0, done), late, toCome: open - late };
}

/** What one bill still needs: nothing once closed, a card's open balance, else the unpaid part. */
function openExpense(item: BillInstanceDetailed): number {
  if (item.is_closed) return 0;
  if (item.is_payoff_bill) {
    return item.occurrences.find((occurrence) => !occurrence.is_closed)?.expected_amount ?? 0;
  }
  return item.remaining;
}

/**
 * Income still to come and expenses still to pay. The leftover calculation gives
 * both once the bank balances are entered. Until then it gives nothing, so they are
 * added up here the way it would: from every row of the month, one-off entries,
 * card payoffs and insurance lines included.
 */
export function openAmounts(detail: DetailedMonthData): { income: number; expenses: number } {
  const { leftoverBreakdown } = detail;
  if (leftoverBreakdown.isValid) {
    return {
      income: leftoverBreakdown.remainingIncome,
      expenses: leftoverBreakdown.remainingExpenses,
    };
  }
  const bills = [...detail.billSections, detail.insuranceExpenseSection].flatMap(
    (section) => (section?.items ?? []) as BillInstanceDetailed[]
  );
  const incomes = [...detail.incomeSections, detail.insuranceReimbursementSection].flatMap(
    (section) => (section?.items ?? []) as IncomeInstanceDetailed[]
  );
  return {
    income: incomes.reduce((sum, item) => sum + (item.is_closed ? 0 : item.remaining), 0),
    expenses: bills.reduce((sum, item) => sum + openExpense(item), 0),
  };
}

/**
 * Income and expenses for the month, each split into done, late and still to come.
 * The open part is the equation's "still to come" and "still to pay".
 */
export function moneyFlow(detail: DetailedMonthData, late: OpenPayment[]): MoneyFlow {
  const open = openAmounts(detail);
  const income = flowBar(detail.tallies.totalIncome.actual, open.income, sumOf(late, 'income'));
  const expenses = flowBar(detail.tallies.totalExpenses.actual, open.expenses, sumOf(late, 'bill'));
  return { income, expenses, unspoken: income.planned - expenses.planned };
}

/** True once nothing in the month is still open. */
export function isFinished(detail: DetailedMonthData): boolean {
  const open = openAmounts(detail);
  return open.income <= 0 && open.expenses <= 0;
}

// ---------------------------------------------------------------------------
// In the bank now
// ---------------------------------------------------------------------------

export interface BankRow {
  id: string;
  name: string;
  /** null until a balance is entered */
  balance: number | null;
}

export interface BankSummary {
  rows: BankRow[];
  total: number;
  /** When the balances were typed in: one day, or the oldest and the newest */
  entered: string;
}

function countsTowardLeftover(source: PaymentSource): boolean {
  return (
    source.pay_off_monthly !== true &&
    source.track_payments_manually !== true &&
    source.exclude_from_leftover !== true
  );
}

function localDay(stamp: string): string {
  const date = new Date(stamp);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

/**
 * The accounts behind "In the bank now": the ones the leftover calculation counts.
 * Savings set aside and cards paid off monthly are left out there, so they are here.
 */
export function bankSummary(detail: DetailedMonthData, sources: PaymentSource[]): BankSummary {
  const balances = detail.bankBalances ?? {};
  const rows: BankRow[] = sources
    .filter(countsTowardLeftover)
    .filter((source) => source.is_active || balances[source.id] !== undefined)
    .map((source) => ({ id: source.id, name: source.name, balance: balances[source.id] ?? null }));

  const listed = rows.reduce((sum, row) => sum + (row.balance ?? 0), 0);
  const total = detail.leftoverBreakdown.isValid ? detail.leftoverBreakdown.bankBalances : listed;
  // A balance kept for an account that has since been deleted still counts
  if (total !== listed)
    rows.push({ id: '__other__', name: 'Other accounts', balance: total - listed });

  const stamps = detail.bankBalancesUpdatedAt ?? {};
  const days = rows
    .map((row) => stamps[row.id])
    .filter((stamp): stamp is string => Boolean(stamp))
    .map(localDay)
    .sort();
  const entered =
    days.length === 0
      ? ''
      : days[0] === days[days.length - 1]
        ? `entered ${shortDate(days[0])}`
        : `entered ${shortDate(days[0])} to ${shortDate(days[days.length - 1])}`;

  return { rows, total, entered };
}

// ---------------------------------------------------------------------------
// Month over month
// ---------------------------------------------------------------------------

/** One month from GET /api/months */
export interface MonthSummary {
  month: string;
  is_read_only?: boolean;
  leftover: number;
  isValid: boolean;
}

export interface HistoryMonth {
  month: string;
  label: string;
  /** null when the month has no leftover to show: not created, or balances missing */
  value: number | null;
  current: boolean;
}

export interface MonthHistory {
  months: HistoryMonth[];
  /** Average of the earlier months, when there are at least two */
  average: number | null;
  averageCount: number;
}

/**
 * What was left at the end of each of the last `count` months, ending with the month
 * on screen. Months before the first one with a number are dropped.
 */
export function monthHistory(
  summaries: MonthSummary[],
  viewed: string,
  viewedLeftover: number | null,
  count = 6
): MonthHistory {
  const byMonth = new Map(summaries.map((summary) => [summary.month, summary]));
  let months: HistoryMonth[] = [];
  for (let back = count - 1; back >= 0; back--) {
    const month = addMonths(viewed, -back);
    const summary = byMonth.get(month);
    const value =
      month === viewed ? viewedLeftover : summary && summary.isValid ? summary.leftover : null;
    months.push({ month, label: monthName(month, 'short'), value, current: month === viewed });
  }
  const first = months.findIndex((month) => month.value !== null);
  months = first === -1 ? [] : months.slice(first);

  const earlier = months
    .filter((month) => !month.current && month.value !== null)
    .map((month) => month.value as number);
  const average =
    earlier.length >= 2
      ? Math.round(earlier.reduce((sum, value) => sum + value, 0) / earlier.length)
      : null;
  return { months, average, averageCount: earlier.length };
}

/** How this month's leftover compares with the month before: "$479.05 more than November" */
export function comparedWith(
  leftover: number,
  previous: MonthSummary | undefined
): { difference: number; direction: 'more' | 'less' | 'same'; month: string } | null {
  if (!previous || !previous.isValid) return null;
  const difference = leftover - previous.leftover;
  return {
    difference: Math.abs(difference),
    direction: difference > 0 ? 'more' : difference < 0 ? 'less' : 'same',
    month: monthName(previous.month),
  };
}

// ---------------------------------------------------------------------------
// Axes
// ---------------------------------------------------------------------------

/**
 * Round tick values, in cents, from `low` to `high` in about `target` steps, always
 * including zero. With `cover`, the ticks reach past both ends, so the tallest bar
 * has a line above it; without, they stop inside the range.
 */
export function axisTicks(low: number, high: number, target = 4, cover = true): number[] {
  const min = Math.min(0, low);
  const max = Math.max(0, high);
  if (max === min) return [0];
  // Labels are whole dollars, so a step is never less than one
  const rough = Math.max((max - min) / target, 100);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((s) => s >= rough)!;
  const ticks: number[] = [];
  for (let tick = Math.ceil(min / step) * step; tick <= max + step * 1e-9; tick += step) {
    // `|| 0` because rounding a tiny negative gives -0, which would print as "-$0"
    ticks.push(Math.round(tick) || 0);
  }
  if (cover) {
    if (ticks[ticks.length - 1] < max) ticks.push(Math.round(ticks[ticks.length - 1] + step));
    if (ticks[0] > min) ticks.unshift(Math.round(ticks[0] - step));
  }
  return ticks;
}
