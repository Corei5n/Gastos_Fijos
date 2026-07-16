import { describe, expect, it } from 'vitest';
import { computeSummary, expenseMonthlyCents, nextPaymentDate } from './calculations';
import type { Category, Expense } from '../types';

const categories: Category[] = [
  { id: 'housing', name: 'Vivienda', icon: '🏠', color: '#9bb7d4', createdAt: 0 },
  { id: 'subscriptions', name: 'Suscripciones', icon: '📺', color: '#f0a7a7', createdAt: 0 }
];

function expense(partial: Partial<Expense>): Expense {
  return {
    id: partial.id ?? crypto.randomUUID(),
    name: partial.name ?? 'Expense',
    amountCents: partial.amountCents ?? 10000,
    frequency: partial.frequency ?? 'monthly',
    categoryId: partial.categoryId ?? 'housing',
    approxPayDate: partial.approxPayDate ?? null,
    notes: partial.notes ?? '',
    status: partial.status ?? 'active',
    createdAt: 0,
    updatedAt: 0
  };
}

describe('calculation helpers', () => {
  it('converts frequency to monthly cents', () => {
    expect(expenseMonthlyCents(expense({ amountCents: 10000, frequency: 'weekly' }))).toBe(43333);
    expect(expenseMonthlyCents(expense({ amountCents: 10000, frequency: 'fortnightly' }))).toBe(21667);
    expect(expenseMonthlyCents(expense({ amountCents: 10000, frequency: 'monthly' }))).toBe(10000);
    expect(expenseMonthlyCents(expense({ amountCents: 120000, frequency: 'annual' }))).toBe(10000);
  });

  it('calculates upcoming payment dates', () => {
    expect(nextPaymentDate(expense({ frequency: 'monthly', approxPayDate: '2026-07-20' }))).toBe('2026-07-20');
    expect(nextPaymentDate(expense({ frequency: 'weekly', approxPayDate: '2026-07-01' }))).toBe('2026-07-22');
  });

  it('builds a summary with upcoming totals', () => {
    const expenses = [
      expense({ id: '1', name: 'Internet', amountCents: 59900, frequency: 'monthly', categoryId: 'housing', approxPayDate: '2026-07-20' }),
      expense({ id: '2', name: 'Netflix', amountCents: 21900, frequency: 'monthly', categoryId: 'subscriptions', approxPayDate: '2026-07-18' }),
      expense({ id: '3', name: 'Old', amountCents: 99900, frequency: 'monthly', categoryId: 'housing', status: 'paused' })
    ];

    const summary = computeSummary(expenses, categories);
    expect(summary.totalCount).toBe(3);
    expect(summary.activeCount).toBe(2);
    expect(summary.pausedCount).toBe(1);
    expect(summary.monthlyCents).toBe(81800);
    expect(summary.upcoming7DaysCents).toBe(81800);
    expect(summary.highestCategory?.name).toBe('Vivienda');
  });
});

