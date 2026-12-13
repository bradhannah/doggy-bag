import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import MoneyFlow from './MoneyFlow.svelte';
import type { MoneyFlow as Flow } from '$lib/dashboard/overview';

const flow: Flow = {
  income: { planned: 700000, done: 350000, late: 0, toCome: 350000 },
  expenses: { planned: 380761, done: 194241, late: 24238, toCome: 162282 },
  unspoken: 319239,
};

describe('MoneyFlow', () => {
  it('says in words what each bar shows', () => {
    render(MoneyFlow, { props: { flow } });

    expect(
      screen.getByRole('img', { name: 'Income: $3,500.00 received, $3,500.00 still to come' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: 'Expenses: $1,942.41 paid, $242.38 late, $1,622.82 still to pay',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('$7,000.00 planned')).toBeInTheDocument();
    expect(screen.getByText('$3,807.61 planned')).toBeInTheDocument();
  });

  it('names every part under its bar, so colour is never the only cue', () => {
    render(MoneyFlow, { props: { flow } });

    const legends = screen.getAllByRole('list');
    expect(legends[0]).toHaveTextContent('$3,500.00 received');
    expect(legends[0]).toHaveTextContent('$3,500.00 still to come');
    expect(legends[0]).not.toHaveTextContent('late');
    expect(legends[1]).toHaveTextContent('$1,942.41 paid');
    expect(legends[1]).toHaveTextContent('$242.38 late');
    expect(legends[1]).toHaveTextContent('$1,622.82 still to pay');
  });

  it('draws both bars on one scale', () => {
    render(MoneyFlow, { props: { flow } });

    const income = screen.getByRole('img', { name: /^Income/ });
    const expenses = screen.getByRole('img', { name: /^Expenses/ });
    expect(income.style.width).toBe('100%');
    expect(parseFloat(expenses.style.width)).toBeCloseTo((380761 / 700000) * 100, 3);
  });

  it('says how much income nothing is planned for', () => {
    render(MoneyFlow, { props: { flow } });
    expect(screen.getByText('$3,192.39 of income not spoken for')).toBeInTheDocument();
  });

  it('warns when expenses are more than income', () => {
    render(MoneyFlow, {
      props: {
        flow: {
          income: { planned: 350000, done: 0, late: 350000, toCome: 0 },
          expenses: { planned: 500000, done: 100000, late: 0, toCome: 400000 },
          unspoken: -150000,
        },
      },
    });

    expect(screen.getByText('Expenses are $1,500.00 more than income')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Income: $3,500.00 late' })).toBeInTheDocument();
    // The shorter bar is now the income one
    expect(parseFloat(screen.getByRole('img', { name: /^Income/ }).style.width)).toBe(70);
  });

  it('copes with a month that has nothing planned', () => {
    const empty = { planned: 0, done: 0, late: 0, toCome: 0 };
    render(MoneyFlow, { props: { flow: { income: empty, expenses: empty, unspoken: 0 } } });

    expect(screen.getByRole('img', { name: 'Income: nothing planned' })).toBeInTheDocument();
    expect(screen.getAllByText('Nothing planned')).toHaveLength(2);
    expect(screen.queryByText(/not spoken for/)).not.toBeInTheDocument();
  });
});
