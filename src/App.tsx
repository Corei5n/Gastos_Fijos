import { useEffect, useMemo, useRef, useState } from 'react';
import { db } from './db';
import { DEFAULT_CATEGORIES, createDefaultSettings } from './db/seed';
import type { AppSettings, Category, DraftRecord, Expense, ExpenseStatus, Frequency, ThemeMode } from './types';
import { formatMoney, parseMoneyToCents } from './utils/money';
import { calculateBreakdown, computeSummary, expenseMonthlyCents, nextPaymentDate } from './services/calculations';
import { setupPwa } from './services/pwa';
import { startOfToday, toDateInputValue } from './utils/dates';
import { createExportPayload, findDuplicateIds, serializeExport, validateImportPayload } from './services/importExport';

type Tab = 'expenses' | 'summary' | 'settings';
type EditorMode = { mode: 'create' } | { mode: 'edit'; expenseId: string } | null;

type DraftExpense = {
  name: string;
  amount: string;
  frequency: Frequency;
  categoryId: string;
  approxPayDate: string;
  notes: string;
  status: ExpenseStatus;
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const EMPTY_DRAFT: DraftExpense = {
  name: '',
  amount: '',
  frequency: 'monthly',
  categoryId: DEFAULT_CATEGORIES[0].id,
  approxPayDate: toDateInputValue(startOfToday()),
  notes: '',
  status: 'active'
};

function newId(): string {
  return crypto.randomUUID();
}

function clampDraft(raw: Partial<DraftExpense> | null, categories: Category[]): DraftExpense {
  const categoryId = raw?.categoryId && categories.some((item) => item.id === raw.categoryId) ? raw.categoryId : categories[0]?.id ?? EMPTY_DRAFT.categoryId;
  return {
    ...EMPTY_DRAFT,
    ...raw,
    categoryId
  };
}

function frequencyFactor(frequency: Frequency): number {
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
    case 'one-time':
      return 1 / 12;
  }
}

function addMonthsSafe(date: Date, months: number): Date {
  const result = new Date(date);
  const targetDay = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(targetDay, lastDay));
  return result;
}

function calcNextPayment(expense: Expense): string | null {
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

export default function App() {
  const [tab, setTab] = useState<Tab>('expenses');
  const [settings, setSettings] = useState<AppSettings>(createDefaultSettings());
  const [categories, setCategories] = useState<Category[]>(DEFAULT_CATEGORIES);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [editor, setEditor] = useState<EditorMode>(null);
  const [draft, setDraft] = useState<DraftExpense>(EMPTY_DRAFT);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ExpenseStatus>('all');
  const [sortBy, setSortBy] = useState<'next' | 'name' | 'amount'>('next');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [installAvailable, setInstallAvailable] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  const [appVersion, setAppVersion] = useState('1.0.0');
  const installPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const updateSWRef = useRef<null | (() => Promise<void>)>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [storedSettings, storedCategories, storedExpenses, storedDraft] = await Promise.all([
        db.settings.get('app'),
        db.categories.toArray(),
        db.expenses.toArray(),
        db.drafts.get('expense-form')
      ]);
      if (!mounted) return;
      const nextSettings = storedSettings ?? createDefaultSettings();
      const nextCategories = storedCategories.length ? storedCategories : DEFAULT_CATEGORIES;
      if (!storedSettings) await db.settings.put(nextSettings);
      if (!storedCategories.length) await db.categories.bulkPut(DEFAULT_CATEGORIES);
      setSettings(nextSettings);
      setCategories(nextCategories);
      setExpenses(storedExpenses);
      setDraft(clampDraft(storedDraft ? JSON.parse(storedDraft.payload) as Partial<DraftExpense> : null, nextCategories));
      setDraftReady(true);
      setAppVersion(nextSettings.version);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const updateSW = setupPwa(() => setUpdateAvailable(true));
    updateSWRef.current = updateSW;
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      installPromptRef.current = event as BeforeInstallPromptEvent;
      setInstallAvailable(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  useEffect(() => {
    if (!draftReady) return;
    const record: DraftRecord = {
      id: 'expense-form',
      payload: JSON.stringify(draft),
      updatedAt: Date.now()
    };
    void db.drafts.put(record);
  }, [draft, draftReady]);

  const summary = useMemo(() => computeSummary(expenses, categories), [expenses, categories]);
  const breakdown = useMemo(() => calculateBreakdown(expenses, categories), [expenses, categories]);
  const upcoming = useMemo(() => {
    const today = startOfToday();
    const plus7 = new Date(today);
    plus7.setDate(plus7.getDate() + 7);
    const plus30 = new Date(today);
    plus30.setDate(plus30.getDate() + 30);
    let seven = 0;
    let thirty = 0;
    for (const expense of expenses) {
      if (expense.status !== 'active') continue;
      const next = calcNextPayment(expense);
      if (!next) continue;
      const due = new Date(`${next}T00:00:00`);
      if (due >= today && due <= plus7) seven += expense.amountCents;
      if (due >= today && due <= plus30) thirty += expense.amountCents;
    }
    return { seven, thirty };
  }, [expenses]);

  const summaryWithUpcoming = useMemo(
    () => ({
      ...summary,
      upcoming7DaysCents: upcoming.seven,
      upcoming30DaysCents: upcoming.thirty
    }),
    [summary, upcoming]
  );

  const filteredExpenses = useMemo(() => {
    const query = search.trim().toLowerCase();
    return expenses
      .filter((expense) => (categoryFilter === 'all' ? true : expense.categoryId === categoryFilter))
      .filter((expense) => (statusFilter === 'all' ? true : expense.status === statusFilter))
      .filter((expense) => {
        if (!query) return true;
        const category = categories.find((item) => item.id === expense.categoryId)?.name ?? '';
        return [expense.name, expense.notes, category].join(' ').toLowerCase().includes(query);
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name, settings.locale);
        if (sortBy === 'amount') return expenseMonthlyCents(b) - expenseMonthlyCents(a);
        return (calcNextPayment(a) ?? '9999-99-99').localeCompare(calcNextPayment(b) ?? '9999-99-99');
      });
  }, [expenses, categories, categoryFilter, statusFilter, search, sortBy, settings.locale]);

  const insights = useMemo(() => {
    const lines: string[] = [];
    if (summaryWithUpcoming.monthlyCents > 0 && breakdown[0]) {
      lines.push(`La categoria ${breakdown[0].name} representa el mayor porcentaje.`);
    }
    if (summaryWithUpcoming.annualCents > 0) {
      lines.push(`Gastas aproximadamente ${formatMoney(summaryWithUpcoming.annualCents, settings.locale, settings.currency)} al ano.`);
    }
    if (summaryWithUpcoming.upcoming7DaysCents > 0) {
      lines.push(`En los proximos 7 dias pagaras ${formatMoney(summaryWithUpcoming.upcoming7DaysCents, settings.locale, settings.currency)}.`);
    }
    const subscriptions = breakdown.find((item) => item.name === 'Suscripciones');
    if (subscriptions) {
      lines.push(`Tus suscripciones representan el ${subscriptions.percent}% de tus gastos.`);
    }
    return lines.slice(0, 4);
  }, [breakdown, settings.currency, settings.locale, summaryWithUpcoming]);

  async function reloadData() {
    const [nextSettings, nextCategories, nextExpenses] = await Promise.all([
      db.settings.get('app'),
      db.categories.toArray(),
      db.expenses.toArray()
    ]);
    if (nextSettings) {
      setSettings(nextSettings);
      setAppVersion(nextSettings.version);
    }
    setCategories(nextCategories.length ? nextCategories : DEFAULT_CATEGORIES);
    setExpenses(nextExpenses);
  }

  async function persistSettings(next: AppSettings) {
    setSettings(next);
    setAppVersion(next.version);
    await db.settings.put(next);
  }

  function openCreate() {
    setEditor({ mode: 'create' });
    setDraft(clampDraft(null, categories));
    setTab('expenses');
  }

  function openEdit(expenseId: string) {
    const expense = expenses.find((item) => item.id === expenseId);
    if (!expense) return;
    setEditor({ mode: 'edit', expenseId });
    setDraft({
      name: expense.name,
      amount: String(expense.amountCents / 100),
      frequency: expense.frequency,
      categoryId: expense.categoryId,
      approxPayDate: expense.approxPayDate ?? '',
      notes: expense.notes,
      status: expense.status
    });
  }

  async function saveExpense() {
    const amountCents = parseMoneyToCents(draft.amount);
    if (!draft.name.trim() || amountCents <= 0 || !draft.frequency) {
      setMessage('Completa nombre, cantidad y frecuencia.');
      return;
    }
    const now = Date.now();
    const existing = editor?.mode === 'edit' ? expenses.find((item) => item.id === editor.expenseId) : undefined;
    const expense: Expense = {
      id: editor?.mode === 'edit' ? editor.expenseId : newId(),
      name: draft.name.trim(),
      amountCents,
      frequency: draft.frequency,
      categoryId: draft.categoryId,
      approxPayDate: draft.approxPayDate || null,
      notes: draft.notes.trim(),
      status: draft.status,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    await db.expenses.put(expense);
    await db.drafts.delete('expense-form');
    setEditor(null);
    setDraft(EMPTY_DRAFT);
    setMessage('Gasto guardado.');
    await reloadData();
  }

  async function deleteExpense(expenseId: string) {
    if (!window.confirm('Eliminar este gasto?')) return;
    await db.expenses.delete(expenseId);
    setSelectedIds((current) => current.filter((id) => id !== expenseId));
    await reloadData();
  }

  async function toggleExpenseStatus(expenseId: string) {
    const expense = expenses.find((item) => item.id === expenseId);
    if (!expense) return;
    await db.expenses.put({
      ...expense,
      status: expense.status === 'active' ? 'paused' : 'active',
      updatedAt: Date.now()
    });
    await reloadData();
  }

  async function duplicateExpense(expenseId: string) {
    const expense = expenses.find((item) => item.id === expenseId);
    if (!expense) return;
    await db.expenses.add({
      ...expense,
      id: newId(),
      name: `${expense.name} (copy)`,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    await reloadData();
  }

  async function createCategory(name: string, icon: string, color: string) {
    await db.categories.add({ id: newId(), name, icon, color, createdAt: Date.now() });
    await reloadData();
  }

  async function removeCategory(categoryId: string) {
    const inUse = expenses.some((item) => item.categoryId === categoryId);
    if (inUse && !window.confirm('This category is in use. Reassign its expenses to "Otros"?')) return;
    if (inUse) {
      const otherId = categories.find((item) => item.name === 'Otros')?.id ?? categoryId;
      await db.expenses.where('categoryId').equals(categoryId).modify({ categoryId: otherId, updatedAt: Date.now() });
    }
    await db.categories.delete(categoryId);
    await reloadData();
  }

  async function exportJson() {
    const payload = createExportPayload(settings, categories, expenses);
    const blob = new Blob([serializeExport(payload)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `gastos-fijos-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function importJson(mode: 'replace' | 'merge') {
    try {
      const parsed = JSON.parse(importText);
      if (!validateImportPayload(parsed)) throw new Error('Formato invalido');
      if (findDuplicateIds(parsed.categories).length || findDuplicateIds(parsed.expenses).length) {
        throw new Error('El archivo contiene duplicados.');
      }
      if (mode === 'replace') {
        await db.transaction('rw', db.expenses, db.categories, db.settings, async () => {
          await db.expenses.clear();
          await db.categories.clear();
          await db.categories.bulkPut(parsed.categories);
          await db.expenses.bulkPut(parsed.expenses);
          await db.settings.put({
            id: 'app',
            currency: parsed.settings.currency,
            locale: parsed.settings.locale,
            theme: parsed.settings.theme,
            version: settings.version,
            lastSeenUpdate: parsed.settings.lastSeenUpdate ?? null
          });
        });
      } else {
        await db.categories.bulkPut(parsed.categories);
        await db.expenses.bulkPut(parsed.expenses);
        await db.settings.put({
          ...settings,
          currency: parsed.settings.currency,
          locale: parsed.settings.locale,
          theme: parsed.settings.theme
        });
      }
      setMessage(`Import completed in ${mode} mode.`);
      await reloadData();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Import failed.');
    }
  }

  async function clearAll() {
    if (!window.confirm('This will delete all local data. Continue?')) return;
    await db.transaction('rw', db.expenses, db.categories, db.settings, db.drafts, async () => {
      await db.expenses.clear();
      await db.categories.clear();
      await db.drafts.clear();
      await db.categories.bulkPut(DEFAULT_CATEGORIES);
      await db.settings.put(createDefaultSettings());
    });
    setDraft(EMPTY_DRAFT);
    setSelectedIds([]);
    setMessage('Data deleted.');
    await reloadData();
  }

  async function applyTheme(theme: ThemeMode) {
    await persistSettings({ ...settings, theme });
  }

  async function setCurrency(currency: string) {
    await persistSettings({ ...settings, currency });
  }

  async function setLocale(locale: string) {
    await persistSettings({ ...settings, locale });
  }

  async function checkForUpdates() {
    if (!updateSWRef.current) return;
    await updateSWRef.current();
    setUpdateAvailable(true);
  }

  async function updateNow() {
    if (!updateSWRef.current) return;
    await updateSWRef.current();
    setUpdateAvailable(false);
    window.location.reload();
  }

  async function installApp() {
    const prompt = installPromptRef.current;
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice;
    installPromptRef.current = null;
    setInstallAvailable(false);
  }

  async function bulkPauseOrActivate() {
    const targetStatus = selectedIds.some((id) => expenses.find((item) => item.id === id)?.status === 'active') ? 'paused' : 'active';
    for (const id of selectedIds) {
      const expense = expenses.find((item) => item.id === id);
      if (expense) {
        await db.expenses.put({ ...expense, status: targetStatus, updatedAt: Date.now() });
      }
    }
    setSelectedIds([]);
    await reloadData();
  }

  async function bulkDelete() {
    if (!window.confirm(`Delete ${selectedIds.length} expenses?`)) return;
    await db.expenses.bulkDelete(selectedIds);
    setSelectedIds([]);
    await reloadData();
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="container topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">+</div>
            <div>
              <h1>Gastos Fijos</h1>
              <p>Notas rapidas para administrar gastos fijos</p>
            </div>
          </div>
          <button className="button secondary" onClick={openCreate}>Nuevo</button>
        </div>
      </header>

      <main className="container main">
        {updateAvailable && (
          <div className="banner" role="status" aria-live="polite">
            <div>
              <strong>Hay una nueva version disponible</strong>
              <div className="muted">Instala la actualizacion para mantener tus datos y caches al dia.</div>
            </div>
            <button className="button" onClick={updateNow}>Actualizar ahora</button>
          </div>
        )}

        {installAvailable && (
          <div className="banner" role="status" aria-live="polite">
            <div>
              <strong>Instalar app</strong>
              <div className="muted">Agregala a la pantalla de inicio.</div>
            </div>
            <button className="button" onClick={installApp}>Instalar</button>
          </div>
        )}

        {message && (
          <div className="panel panel-pad">
            <div className="muted">{message}</div>
          </div>
        )}

        {tab === 'expenses' && (
          <section className="stack">
            <div className="panel panel-pad toolbar">
              <div className="grid-2">
                <input className="field" placeholder="Buscar" value={search} onChange={(event) => setSearch(event.target.value)} />
                <select className="select" value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}>
                  <option value="next">Proximo pago</option>
                  <option value="name">Nombre</option>
                  <option value="amount">Monto</option>
                </select>
              </div>
              <div className="toolbar-row">
                <select className="select" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
                  <option value="all">Todas las categorias</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </select>
                <select className="select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'all' | ExpenseStatus)}>
                  <option value="all">Todos</option>
                  <option value="active">Activos</option>
                  <option value="paused">Pausados</option>
                </select>
              </div>
            </div>

            {selectedIds.length > 0 && (
              <div className="panel panel-pad banner">
                <strong>{selectedIds.length} selected</strong>
                <div className="toolbar-row">
                  <button className="button secondary" onClick={bulkPauseOrActivate}>Pausar / reactivar</button>
                  <button className="button danger" onClick={bulkDelete}>Eliminar</button>
                </div>
              </div>
            )}

            {filteredExpenses.length === 0 ? (
              <div className="list-note panel">
                <h2>No tienes gastos registrados.</h2>
                <p className="muted">Pulsa el boton + para agregar el primero.</p>
              </div>
            ) : (
              <div className="cards">
                {filteredExpenses.map((expense) => {
                  const category = categories.find((item) => item.id === expense.categoryId);
                  const selected = selectedIds.includes(expense.id);
                  return (
                    <ExpenseCard
                      key={expense.id}
                      expense={expense}
                      categoryName={category?.name ?? 'Otros'}
                      categoryColor={category?.color ?? '#94a3b8'}
                      currency={settings.currency}
                      locale={settings.locale}
                      selected={selected}
                      onOpen={() => (selectedIds.length ? setSelectedIds((current) => current.includes(expense.id) ? current.filter((id) => id !== expense.id) : [...current, expense.id]) : openEdit(expense.id))}
                      onLongPress={() => setSelectedIds((current) => (current.includes(expense.id) ? current : [...current, expense.id]))}
                      onToggleSelect={() => setSelectedIds((current) => (current.includes(expense.id) ? current.filter((id) => id !== expense.id) : [...current, expense.id]))}
                      onPause={() => toggleExpenseStatus(expense.id)}
                      onDelete={() => deleteExpense(expense.id)}
                      onDuplicate={() => duplicateExpense(expense.id)}
                    />
                  );
                })}
              </div>
            )}
          </section>
        )}

        {tab === 'summary' && (
          <section className="stack">
            <div className="kpi">
              <small>Gasto fijo mensual</small>
              <strong>{formatMoney(summaryWithUpcoming.monthlyCents, settings.locale, settings.currency)}</strong>
            </div>

            <div className="stats-grid">
              <Stat label="Total semanal" value={formatMoney(summaryWithUpcoming.weeklyCents, settings.locale, settings.currency)} />
              <Stat label="Total quincenal" value={formatMoney(summaryWithUpcoming.fortnightlyCents, settings.locale, settings.currency)} />
              <Stat label="Total mensual" value={formatMoney(summaryWithUpcoming.monthlyCents, settings.locale, settings.currency)} />
              <Stat label="Total anual" value={formatMoney(summaryWithUpcoming.annualCents, settings.locale, settings.currency)} />
              <Stat label="Cantidad de gastos" value={String(summaryWithUpcoming.totalCount)} />
              <Stat label="Cantidad activos" value={String(summaryWithUpcoming.activeCount)} />
              <Stat label="Cantidad pausados" value={String(summaryWithUpcoming.pausedCount)} />
              <Stat label="Próximo pago" value={summaryWithUpcoming.upcoming7DaysCents > 0 ? formatMoney(summaryWithUpcoming.upcoming7DaysCents, settings.locale, settings.currency) : 'Sin datos'} />
              <Stat label="Total próximos 7 días" value={formatMoney(summaryWithUpcoming.upcoming7DaysCents, settings.locale, settings.currency)} />
              <Stat label="Total próximos 30 días" value={formatMoney(summaryWithUpcoming.upcoming30DaysCents, settings.locale, settings.currency)} />
              <Stat label="Promedio por gasto" value={formatMoney(summaryWithUpcoming.averagePerExpenseCents, settings.locale, settings.currency)} />
              <Stat label="Gasto mayor" value={summaryWithUpcoming.highestExpense ? formatMoney(summaryWithUpcoming.highestExpense.amountCents, settings.locale, settings.currency) : 'Sin datos'} />
            </div>

            <div className="panel panel-pad stack">
              <div className="section-title">
                <h2>Categorias</h2>
                <span className="muted">{breakdown.length ? `${breakdown[0].percent}% principal` : 'Sin datos'}</span>
              </div>
              {breakdown.length > 0 && (
                <div className="donut-wrap">
                  <DonutChart items={breakdown} />
                </div>
              )}
              {breakdown.length === 0 ? (
                <div className="muted">Aun no hay gastos para resumir.</div>
              ) : (
                <div className="stack">
                  {breakdown.map((item) => (
                    <div key={item.categoryId} className="card" style={{ boxShadow: 'none', background: 'rgba(255,255,255,0.64)' }}>
                      <div className="card-top">
                        <div>
                          <h3 className="card-title"><span className="category-dot" style={{ background: item.color }} /> {item.icon} {item.name}</h3>
                          <div className="muted">{formatMoney(item.totalMonthlyCents, settings.locale, settings.currency)}</div>
                        </div>
                        <strong>{item.percent}%</strong>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="panel panel-pad stack">
              <div className="section-title"><h2>Proximos pagos</h2></div>
              <UpcomingList expenses={expenses} categories={categories} currency={settings.currency} locale={settings.locale} />
            </div>

            <div className="panel panel-pad stack">
              <div className="section-title"><h2>Indicadores automaticos</h2></div>
              <div className="stack">
                {insights.map((line) => <div key={line} className="muted">{line}</div>)}
              </div>
            </div>
          </section>
        )}

        {tab === 'settings' && (
          <section className="stack">
            <div className="panel panel-pad stack">
              <div className="section-title"><h2>Configuracion</h2></div>
              <div className="form-grid">
                <label className="stack">
                  <span className="muted">Moneda</span>
                  <select className="select" value={settings.currency} onChange={(event) => void setCurrency(event.target.value)}>
                    <option value="MXN">MXN</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="COP">COP</option>
                    <option value="CLP">CLP</option>
                  </select>
                </label>
                <label className="stack">
                  <span className="muted">Idioma / region</span>
                  <select className="select" value={settings.locale} onChange={(event) => void setLocale(event.target.value)}>
                    <option value="es-MX">Español (Mexico)</option>
                    <option value="es-ES">Español (España)</option>
                    <option value="en-US">English (US)</option>
                  </select>
                </label>
                <label className="stack">
                  <span className="muted">Tema</span>
                  <select className="select" value={settings.theme} onChange={(event) => void applyTheme(event.target.value as ThemeMode)}>
                    <option value="system">Sistema</option>
                    <option value="light">Claro</option>
                    <option value="dark">Oscuro</option>
                  </select>
                </label>
                <div className="stack">
                  <span className="muted">Version instalada</span>
                  <div>{appVersion}</div>
                  <button className="button secondary" onClick={checkForUpdates}>Buscar actualizaciones</button>
                </div>
              </div>
            </div>

            <div className="panel panel-pad stack">
              <div className="section-title"><h2>Categorias</h2></div>
              <CategoryManager categories={categories} onCreate={createCategory} onRemove={removeCategory} />
            </div>

            <div className="panel panel-pad stack">
              <div className="section-title"><h2>Exportar / importar</h2></div>
              <div className="toolbar-row">
                <button className="button secondary" onClick={exportJson}>Exportar JSON</button>
                <button className="button danger" onClick={clearAll}>Eliminar todos los datos</button>
              </div>
              <textarea className="textarea" placeholder="Pega aqui el JSON para importar" value={importText} onChange={(event) => setImportText(event.target.value)} />
              <div className="toolbar-row">
                <button className="button" onClick={() => void importJson('replace')}>Importar y reemplazar</button>
                <button className="button secondary" onClick={() => void importJson('merge')}>Importar y combinar</button>
              </div>
            </div>
          </section>
        )}
      </main>

      {editor && (
        <EditorSheet
          draft={draft}
          categories={categories}
          currency={settings.currency}
          locale={settings.locale}
          onClose={async () => {
            setEditor(null);
            await db.drafts.put({ id: 'expense-form', payload: JSON.stringify(draft), updatedAt: Date.now() });
          }}
          onChange={setDraft}
          onSave={saveExpense}
        />
      )}

      <nav className="nav" aria-label="Navegacion principal">
        <div className="nav-inner">
          <button className={`nav-btn ${tab === 'expenses' ? 'active' : ''}`} onClick={() => setTab('expenses')}>Gastos</button>
          <button className={`nav-btn ${tab === 'summary' ? 'active' : ''}`} onClick={() => setTab('summary')}>Resumen</button>
          <button className={`nav-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>Configuracion</button>
        </div>
      </nav>

      <button className="fab" aria-label="Agregar gasto" onClick={openCreate}>+</button>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}

function UpcomingList({ expenses, categories, currency, locale }: { expenses: Expense[]; categories: Category[]; currency: string; locale: string }) {
  const items = expenses
    .map((expense) => ({ expense, next: calcNextPayment(expense) }))
    .filter(({ expense, next }) => expense.status === 'active' && Boolean(next))
    .sort((a, b) => (a.next ?? '').localeCompare(b.next ?? ''))
    .slice(0, 8);

  if (!items.length) {
    return <div className="muted">No hay proximos pagos calculables aun.</div>;
  }

  return (
    <div className="stack">
      {items.map(({ expense, next }) => {
        const category = categories.find((item) => item.id === expense.categoryId);
        return (
          <div key={expense.id} className="card" style={{ boxShadow: 'none', background: 'rgba(255,255,255,0.64)' }}>
            <div className="card-top">
              <div>
                <div className="muted">{next}</div>
                <h3 className="card-title">{expense.name}</h3>
                <div className="muted">{category?.name ?? 'Otros'}</div>
              </div>
              <strong>{formatMoney(expense.amountCents, locale, currency)}</strong>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DonutChart({ items }: { items: Array<{ totalMonthlyCents: number; color: string; name: string }> }) {
  const total = items.reduce((sum, item) => sum + item.totalMonthlyCents, 0);
  if (!total) return null;
  let accumulated = 0;
  const segments = items.map((item) => {
    const start = accumulated / total;
    accumulated += item.totalMonthlyCents;
    const end = accumulated / total;
    return `${item.color} ${start * 100}% ${end * 100}%`;
  });
  return (
    <div className="donut" role="img" aria-label="Distribucion por categorias">
      <div className="donut-core" />
      <div className="sr-only">
        {items.map((item) => item.name).join(', ')}
      </div>
      <div
        className="donut-ring"
        style={{
          background: `conic-gradient(${segments.join(', ')})`
        }}
      />
    </div>
  );
}

function CategoryManager({
  categories,
  onCreate,
  onRemove
}: {
  categories: Category[];
  onCreate: (name: string, icon: string, color: string) => Promise<void>;
  onRemove: (categoryId: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('✨');
  const [color, setColor] = useState('#b7c9d6');

  return (
    <div className="stack">
      <div className="form-grid">
        <input className="field" placeholder="Nueva categoria" value={name} onChange={(event) => setName(event.target.value)} />
        <input className="field" placeholder="Icono" value={icon} onChange={(event) => setIcon(event.target.value)} />
        <input className="field full" placeholder="Color suave" value={color} onChange={(event) => setColor(event.target.value)} />
      </div>
      <button
        className="button"
        onClick={async () => {
          if (!name.trim()) return;
          await onCreate(name.trim(), icon || '•', color);
          setName('');
        }}
      >
        Agregar categoria
      </button>
      <div className="cards">
        {categories.map((category) => (
          <div key={category.id} className="card" style={{ boxShadow: 'none', background: 'rgba(255,255,255,0.64)' }}>
            <div className="card-top">
              <div>
                <h3 className="card-title">
                  <span className="category-dot" style={{ background: category.color }} /> {category.icon} {category.name}
                </h3>
              </div>
              {category.name !== 'Otros' && (
                <button className="button danger" onClick={() => void onRemove(category.id)}>
                  Eliminar
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function EditorSheet({
  draft,
  categories,
  currency,
  locale,
  onClose,
  onChange,
  onSave
}: {
  draft: DraftExpense;
  categories: Category[];
  currency: string;
  locale: string;
  onClose: () => Promise<void>;
  onChange: React.Dispatch<React.SetStateAction<DraftExpense>>;
  onSave: () => Promise<void>;
}) {
  const amountCents = parseMoneyToCents(draft.amount);
  const monthlyCents = Math.round(amountCents * frequencyFactor(draft.frequency));
  const weeklyCents = Math.round((monthlyCents * 12) / 52);
  const annualCents = monthlyCents * 12;

  return (
    <section className="overlay" aria-label="Editor de gasto">
      <header className="overlay-header">
        <div className="container overlay-header-inner">
          <button className="button ghost" onClick={() => void onClose()}>
            Cerrar
          </button>
          <strong>{draft.name.trim() ? draft.name : 'Nuevo gasto'}</strong>
          <button className="button" onClick={() => void onSave()}>
            Guardar
          </button>
        </div>
      </header>
      <div className="container main" style={{ paddingBottom: '24px' }}>
        <div className="panel panel-pad stack">
          <div className="form-grid">
            <label className="stack full">
              <span className="muted">Nombre *</span>
              <input className="field" value={draft.name} onChange={(event) => onChange((current) => ({ ...current, name: event.target.value }))} />
            </label>
            <label className="stack">
              <span className="muted">Cantidad *</span>
              <input className="field" inputMode="decimal" value={draft.amount} onChange={(event) => onChange((current) => ({ ...current, amount: event.target.value }))} />
            </label>
            <label className="stack">
              <span className="muted">Frecuencia *</span>
              <select className="select" value={draft.frequency} onChange={(event) => onChange((current) => ({ ...current, frequency: event.target.value as Frequency }))}>
                <option value="weekly">Semanal</option>
                <option value="fortnightly">Quincenal</option>
                <option value="monthly">Mensual</option>
                <option value="bimonthly">Bimestral</option>
                <option value="quarterly">Trimestral</option>
                <option value="semiannual">Semestral</option>
                <option value="annual">Anual</option>
                <option value="one-time">Pago unico</option>
              </select>
            </label>
            <label className="stack">
              <span className="muted">Categoria</span>
              <select className="select" value={draft.categoryId} onChange={(event) => onChange((current) => ({ ...current, categoryId: event.target.value }))}>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.icon} {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="stack">
              <span className="muted">Fecha aproximada de pago</span>
              <input className="field" type="date" value={draft.approxPayDate} onChange={(event) => onChange((current) => ({ ...current, approxPayDate: event.target.value }))} />
            </label>
            <label className="stack">
              <span className="muted">Estado</span>
              <select className="select" value={draft.status} onChange={(event) => onChange((current) => ({ ...current, status: event.target.value as ExpenseStatus }))}>
                <option value="active">Activo</option>
                <option value="paused">Pausado</option>
              </select>
            </label>
            <label className="stack full">
              <span className="muted">Notas</span>
              <textarea className="textarea" value={draft.notes} onChange={(event) => onChange((current) => ({ ...current, notes: event.target.value }))} />
            </label>
          </div>
        </div>

        <div className="panel panel-pad stack">
          <div className="section-title">
            <h2>Equivalentes</h2>
          </div>
          <div className="stats-grid">
            <div className="stat">
              <small>Semanal</small>
              <strong>{formatMoney(weeklyCents, locale, currency)}</strong>
            </div>
            <div className="stat">
              <small>Mensual</small>
              <strong>{formatMoney(monthlyCents, locale, currency)}</strong>
            </div>
            <div className="stat">
              <small>Anual</small>
              <strong>{formatMoney(annualCents, locale, currency)}</strong>
            </div>
            <div className="stat">
              <small>Estado</small>
              <strong>{amountCents > 0 ? 'Listo' : 'Pendiente'}</strong>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function ExpenseCard({
  expense,
  categoryName,
  categoryColor,
  currency,
  locale,
  selected,
  onOpen,
  onLongPress,
  onToggleSelect,
  onPause,
  onDelete,
  onDuplicate
}: {
  expense: Expense;
  categoryName: string;
  categoryColor: string;
  currency: string;
  locale: string;
  selected: boolean;
  onOpen: () => void;
  onLongPress: () => void;
  onToggleSelect: () => void;
  onPause: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
}) {
  const pressRef = useRef<{ timer: number | null; x: number; y: number }>({ timer: null, x: 0, y: 0 });

  return (
    <article
      className="card"
      tabIndex={0}
      role="button"
      aria-selected={selected}
      style={{ outline: selected ? '2px solid rgba(123,178,116,0.55)' : 'none' }}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      onPointerDown={(event) => {
        pressRef.current.x = event.clientX;
        pressRef.current.y = event.clientY;
        pressRef.current.timer = window.setTimeout(onLongPress, 550);
      }}
      onPointerMove={(event) => {
        if (Math.abs(event.clientX - pressRef.current.x) > 14 || Math.abs(event.clientY - pressRef.current.y) > 14) {
          if (pressRef.current.timer) window.clearTimeout(pressRef.current.timer);
          pressRef.current.timer = null;
        }
      }}
      onPointerUp={(event) => {
        if (pressRef.current.timer) {
          window.clearTimeout(pressRef.current.timer);
          pressRef.current.timer = null;
        }
        const dx = event.clientX - pressRef.current.x;
        if (dx > 72) onPause();
        if (dx < -72) onDelete();
      }}
    >
      <div className="card-top">
        <div>
          <h3 className="card-title">{expense.name}</h3>
          <div className={`muted ${expense.status === 'active' ? 'status-active' : 'status-paused'}`}>
            {expense.status === 'active' ? 'Activo' : 'Pausado'}
          </div>
        </div>
        <div className="card-amount">{formatMoney(expense.amountCents, locale, currency)}</div>
      </div>

      <div className="meta">
        <span>{expense.frequency}</span>
        <span>
          <span className="category-dot" style={{ background: categoryColor }} /> {categoryName}
        </span>
        <span>Mensual: {formatMoney(expenseMonthlyCents(expense), locale, currency)}</span>
        {expense.approxPayDate && <span>Proximo pago: {calcNextPayment(expense) ?? expense.approxPayDate}</span>}
      </div>

      <div className="toolbar-row" style={{ marginTop: '12px' }}>
        <button className="chip" onClick={(event) => { event.stopPropagation(); onToggleSelect(); }}>
          {selected ? 'Deseleccionar' : 'Seleccionar'}
        </button>
        <button className="chip" onClick={(event) => { event.stopPropagation(); onDuplicate(); }}>
          Duplicar
        </button>
        <button className="chip" onClick={(event) => { event.stopPropagation(); onPause(); }}>
          {expense.status === 'active' ? 'Pausar' : 'Reactivar'}
        </button>
        <button className="chip" onClick={(event) => { event.stopPropagation(); onDelete(); }}>
          Eliminar
        </button>
      </div>
    </article>
  );
}
