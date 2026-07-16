export type Frequency =
  | 'weekly'
  | 'fortnightly'
  | 'monthly'
  | 'bimonthly'
  | 'quarterly'
  | 'semiannual'
  | 'annual'
  | 'one-time';

export type ExpenseStatus = 'active' | 'paused';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  createdAt: number;
}

export interface Expense {
  id: string;
  name: string;
  amountCents: number;
  frequency: Frequency;
  categoryId: string;
  approxPayDate: string | null;
  notes: string;
  status: ExpenseStatus;
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  id: 'app';
  currency: string;
  locale: string;
  theme: ThemeMode;
  version: string;
  lastSeenUpdate: string | null;
}

export interface DraftRecord {
  id: 'expense-form';
  payload: string;
  updatedAt: number;
}

export interface ImportExportPayload {
  version: string;
  exportedAt: string;
  settings: Omit<AppSettings, 'id'>;
  categories: Category[];
  expenses: Expense[];
}

export interface BreakdownItem {
  categoryId: string;
  name: string;
  color: string;
  icon: string;
  totalMonthlyCents: number;
  percent: number;
}

export interface SummaryMetrics {
  monthlyCents: number;
  weeklyCents: number;
  fortnightlyCents: number;
  annualCents: number;
  totalCount: number;
  activeCount: number;
  pausedCount: number;
  upcoming7DaysCents: number;
  upcoming30DaysCents: number;
  highestCategory: BreakdownItem | null;
  highestExpense: Expense | null;
  averagePerExpenseCents: number;
}

export interface AppData {
  settings: AppSettings;
  categories: Category[];
  expenses: Expense[];
  draft: Partial<Expense> | null;
}

