import type { AppSettings, Category, Expense, ImportExportPayload } from '../types';

const EXPORT_VERSION = '1.0.0';

export function createExportPayload(settings: AppSettings, categories: Category[], expenses: Expense[]): ImportExportPayload {
  return {
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    settings: {
      currency: settings.currency,
      locale: settings.locale,
      theme: settings.theme,
      version: settings.version,
      lastSeenUpdate: settings.lastSeenUpdate
    },
    categories,
    expenses
  };
}

export function serializeExport(payload: ImportExportPayload): string {
  return JSON.stringify(payload, null, 2);
}

export function validateImportPayload(input: unknown): input is ImportExportPayload {
  if (!input || typeof input !== 'object') return false;
  const payload = input as Partial<ImportExportPayload>;
  if (typeof payload.version !== 'string') return false;
  if (typeof payload.exportedAt !== 'string') return false;
  if (!payload.settings || typeof payload.settings !== 'object') return false;
  if (!Array.isArray(payload.categories) || !Array.isArray(payload.expenses)) return false;
  return true;
}

export function findDuplicateIds<T extends { id: string }>(items: T[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) duplicates.add(item.id);
    seen.add(item.id);
  }
  return [...duplicates];
}

