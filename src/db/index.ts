import Dexie, { type Table } from 'dexie';
import type { AppSettings, Category, DraftRecord, Expense } from '../types';

export class GastosDatabase extends Dexie {
  expenses!: Table<Expense, string>;
  categories!: Table<Category, string>;
  settings!: Table<AppSettings, string>;
  drafts!: Table<DraftRecord, string>;

  constructor() {
    super('gastos-fijos-db');
    this.version(1).stores({
      expenses: 'id, createdAt, updatedAt, categoryId, status, frequency, amountCents',
      categories: 'id, createdAt, name',
      settings: 'id',
      drafts: 'id, updatedAt'
    });
  }
}

export const db = new GastosDatabase();

