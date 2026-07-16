import type { BreakdownItem, Category, Expense, Frequency, SummaryMetrics } from '../types';
import { addMonthsSafe, startOfToday, toDateInputValue } from '../utils/dates';

const MONTHS_PER_YEAR = 12;

export function frequencyToMonthlyMultiplier(frequency: Frequency): number {
  switch (frequency) {
    case 'weekly':
      return 52 / 12;
    case 'fortnightly':
      return 26 / 12;
    case 'monthly':
      return 1;
    case 'bimonthly':
      return 1 / 2;
    case 'quarterly':
      return 1 / 3;
    case 'semiannual':
      return 1 / 6;
    case 'annual':
      return 1 / 12;
    case 'one-time':
      return 1 / 12;
  }
}

export function monthlyToFrequencyCents(monthlyCents: number, frequency: Frequency): number {
  switch (frequency) {
    case 'weekly':
      return Math.round((monthlyCents * 12) / 52);
    case 'fortnightly':
      return Math.round((monthlyCents * 12) / 26);
    case 'monthly':
      return monthlyCents;
    case 'bimonthly':
      return Math.round(monthlyCents * 2);
    case 'quarterly':
      return Math.round(monthlyCents * 3);
    case 'semiannual':
      return Math.round(monthlyCents * 6);
    case 'annual':
      return Math.round(monthlyCents * 12);
    case 'one-time':
      return Math.round(monthlyCents * 12);
  }
}

export function expenseMonthlyCents(expense: Expense): number {
  return Math.round(expense.amountCents * frequencyToMonthlyMultiplier(expense.frequency));
}

export function expenseAnnualCents(expense: Expense): number {
  return Math.round(expenseMonthlyCents(expense) * MONTHS_PER_YEAR);
}

export function calculateBreakdown(expenses: Expense[], categories: Category[]): BreakdownItem[] {
  const totals = new Map<string, number>();
  for (const expense of expenses.filter((item) => item.status === 'active')) {
    totals.set(expense.categoryId, (totals.get(expense.categoryId) ?? 0) + expenseMonthlyCents(expense));
  }
  const grandTotal = [...totals.values()].reduce((sum, value) => sum + value, 0);
  return [...totals.entries()]
    .map(([categoryId, totalMonthlyCents]) => {
      const category = categories.find((item) => item.id === categoryId);
      return {
        categoryId,
        name: category?.name ?? 'Otros',
        color: category?.color ?? '#94a3b8',
        icon: category?.icon ?? '•',
        totalMonthlyCents,
        percent: grandTotal ? Math.round((totalMonthlyCents / grandTotal) * 100) : 0
      };
    })
    .sort((a, b) => b.totalMonthlyCents - a.totalMonthlyCents);
}

export function computeSummary(expenses: Expense[], categories: Category[]): SummaryMetrics {
  const activeExpenses = expenses.filter((item) => item.status === 'active');
  const monthlyCents = activeExpenses.reduce((sum, expense) => sum + expenseMonthlyCents(expense), 0);
  const weeklyCents = Math.round((monthlyCents * 12) / 52);
  const fortnightlyCents = Math.round((monthlyCents * 12) / 26);
  const annualCents = monthlyCents * 12;
  const today = startOfToday();
  const plus7 = new Date(today);
  plus7.setDate(plus7.getDate() + 7);
  const plus30 = new Date(today);
  plus30.setDate(plus30.getDate() + 30);
  let upcoming7DaysCents = 0;
  let upcoming30DaysCents = 0;
  for (const expense of activeExpenses) {
    const next = nextPaymentDate(expense);
    if (!next) continue;
    const due = new Date(`${next}T00:00:00`);
    if (due >= today && due <= plus7) upcoming7DaysCents += expense.amountCents;
    if (due >= today && due <= plus30) upcoming30DaysCents += expense.amountCents;
  }
  const highestExpense = activeExpenses.reduce<Expense | null>((top, expense) => {
    if (!top) return expense;
    return expenseMonthlyCents(expense) > expenseMonthlyCents(top) ? expense : top;
  }, null);
  const breakdown = calculateBreakdown(expenses, categories);
  return {
    monthlyCents,
    weeklyCents,
    fortnightlyCents,
    annualCents,
    totalCount: expenses.length,
    activeCount: activeExpenses.length,
    pausedCount: expenses.length - activeExpenses.length,
    upcoming7DaysCents,
    upcoming30DaysCents,
    highestCategory: breakdown[0] ?? null,
    highestExpense,
    averagePerExpenseCents: expenses.length ? Math.round(monthlyCents / expenses.length) : 0
  };
}

export function categoryById(categories: Category[], id: string): Category | undefined {
  return categories.find((category) => category.id === id);
}

export function nextPaymentDate(expense: Expense): string | null {
  if (!expense.approxPayDate) return null;
  let current = new Date(`${expense.approxPayDate}T00:00:00`);
  if (Number.isNaN(current.getTime())) return null;
  const today = startOfToday();
  if (current >= today) return expense.approxPayDate;
  while (current < today) {
    switch (expense.frequency) {
      case 'weekly':
        current = new Date(current.getTime() + 7 * 24 * 60 * 60 * 1000);
        break;
      case 'fortnightly':
        current = new Date(current.getTime() + 14 * 24 * 60 * 60 * 1000);
        break;
      case 'monthly':
        current = addMonthsSafe(current, 1);
        break;
      case 'bimonthly':
        current = addMonthsSafe(current, 2);
        break;
      case 'quarterly':
        current = addMonthsSafe(current, 3);
        break;
      case 'semiannual':
        current = addMonthsSafe(current, 6);
        break;
      case 'annual':
      case 'one-time':
        current = addMonthsSafe(current, 12);
        break;
    }
  }
  return toDateInputValue(current);
}
