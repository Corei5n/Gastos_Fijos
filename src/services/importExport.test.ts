import { describe, expect, it } from 'vitest';
import { createExportPayload, findDuplicateIds, serializeExport, validateImportPayload } from './importExport';
import { createDefaultSettings } from '../db/seed';
import type { Category, Expense } from '../types';

const categories: Category[] = [
  { id: 'housing', name: 'Vivienda', icon: '🏠', color: '#9bb7d4', createdAt: 0 }
];

const expenses: Expense[] = [
  {
    id: 'expense-1',
    name: 'Internet',
    amountCents: 59900,
    frequency: 'monthly',
    categoryId: 'housing',
    approxPayDate: '2026-07-20',
    notes: '',
    status: 'active',
    createdAt: 0,
    updatedAt: 0
  }
];

describe('import/export helpers', () => {
  it('creates and serializes a valid payload', () => {
    const payload = createExportPayload(createDefaultSettings(), categories, expenses);
    expect(validateImportPayload(payload)).toBe(true);
    expect(JSON.parse(serializeExport(payload)).expenses[0].name).toBe('Internet');
  });

  it('detects duplicate ids', () => {
    expect(findDuplicateIds([{ id: 'a' }, { id: 'b' }, { id: 'a' }])).toEqual(['a']);
  });
});

