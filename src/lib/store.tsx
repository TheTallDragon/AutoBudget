import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { View } from 'react-native';

import { colors } from '../theme';
import { todayISO } from './dates';
import { CURRENCIES } from './money';
import { advanceDate } from './recurring';
import {
  DEFAULT_SETTINGS,
  type CurrencyCode,
  type NewRecurring,
  type NewStatement,
  type NewTx,
  type Recurring,
  type Settings,
  type Statement,
  type Tx,
  type TxType,
} from './types';

const TX_KEY = 'budgee.transactions.v1';
const SETTINGS_KEY = 'budgee.settings.v1';
const RECURRING_KEY = 'budgee.recurring.v1';
const STATEMENTS_KEY = 'budgee.statements.v1';

type StoreValue = {
  ready: boolean;
  txs: Tx[];
  settings: Settings;
  recurring: Recurring[];
  statements: Statement[];
  addTx: (input: NewTx) => void;
  updateTx: (id: string, input: NewTx) => void;
  deleteTx: (id: string) => void;
  importStatement: (entries: NewTx[], statement: NewStatement) => void;
  addRecurring: (input: NewRecurring) => void;
  updateRecurring: (id: string, input: NewRecurring) => void;
  deleteRecurring: (id: string) => void;
  markRecurringPaid: (id: string) => void;
  setBudget: (minor: number) => void;
  setCurrency: (code: CurrencyCode) => void;
  setBalance: (minor: number) => void;
  resetAll: () => void;
};

const StoreContext = createContext<StoreValue | null>(null);

function isTxType(value: unknown): value is TxType {
  return value === 'expense' || value === 'income';
}

function isTx(value: unknown): value is Tx {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const tx = value as Partial<Tx>;
  return (
    typeof tx.id === 'string' &&
    isTxType(tx.type) &&
    typeof tx.amount === 'number' &&
    Number.isFinite(tx.amount) &&
    typeof tx.categoryId === 'string' &&
    typeof tx.note === 'string' &&
    typeof tx.date === 'string' &&
    typeof tx.createdAt === 'number'
  );
}

function isRecurring(value: unknown): value is Recurring {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const item = value as Partial<Recurring>;
  return (
    typeof item.id === 'string' &&
    isTxType(item.type) &&
    typeof item.amount === 'number' &&
    typeof item.name === 'string' &&
    typeof item.categoryId === 'string' &&
    typeof item.nextDate === 'string' &&
    (item.frequency === 'weekly' || item.frequency === 'monthly')
  );
}

function isStatement(value: unknown): value is Statement {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const item = value as Partial<Statement>;
  return (
    typeof item.id === 'string' &&
    typeof item.filename === 'string' &&
    typeof item.importedAt === 'number' &&
    typeof item.month === 'string' &&
    typeof item.debits === 'number' &&
    typeof item.credits === 'number'
  );
}

function readList<T>(raw: string | null, guard: (value: unknown) => value is T): T[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(guard) : [];
  } catch {
    return [];
  }
}

function readSettings(raw: string | null): Settings {
  if (!raw) {
    return DEFAULT_SETTINGS;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      budget:
        typeof parsed.budget === 'number' && parsed.budget >= 0
          ? parsed.budget
          : DEFAULT_SETTINGS.budget,
      currency: CURRENCIES.some((item) => item.code === parsed.currency)
        ? (parsed.currency as CurrencyCode)
        : DEFAULT_SETTINGS.currency,
      openingBalance:
        typeof parsed.openingBalance === 'number' ? parsed.openingBalance : 0,
      balanceDate: typeof parsed.balanceDate === 'string' ? parsed.balanceDate : '',
      balanceAt: typeof parsed.balanceAt === 'number' ? parsed.balanceAt : 0,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function sortTxs(list: Tx[]): Tx[] {
  return [...list].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? 1 : -1;
    }
    return b.createdAt - a.createdAt;
  });
}

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [recurring, setRecurring] = useState<Recurring[]>([]);
  const [statements, setStatements] = useState<Statement[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const entries = await AsyncStorage.multiGet([
          TX_KEY,
          SETTINGS_KEY,
          RECURRING_KEY,
          STATEMENTS_KEY,
        ]);
        const read = (key: string): string | null =>
          entries.find(([entryKey]) => entryKey === key)?.[1] ?? null;
        if (!cancelled) {
          setTxs(sortTxs(readList(read(TX_KEY), isTx)));
          setSettings(readSettings(read(SETTINGS_KEY)));
          setRecurring(readList(read(RECURRING_KEY), isRecurring));
          setStatements(readList(read(STATEMENTS_KEY), isStatement));
        }
      } catch {
        // Keep the app usable when storage is not available.
      } finally {
        if (!cancelled) {
          setReady(true);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(TX_KEY, JSON.stringify(txs)).catch(() => {});
  }, [txs, ready]);

  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)).catch(() => {});
  }, [settings, ready]);

  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(RECURRING_KEY, JSON.stringify(recurring)).catch(() => {});
  }, [recurring, ready]);

  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(STATEMENTS_KEY, JSON.stringify(statements)).catch(() => {});
  }, [statements, ready]);

  const addTx = useCallback((input: NewTx) => {
    const tx: Tx = { ...input, id: makeId(), createdAt: Date.now() };
    setTxs((list) => sortTxs([tx, ...list]));
  }, []);

  const updateTx = useCallback((id: string, input: NewTx) => {
    setTxs((list) =>
      sortTxs(list.map((tx) => (tx.id === id ? { ...tx, ...input, createdAt: tx.createdAt } : tx)))
    );
  }, []);

  const deleteTx = useCallback((id: string) => {
    setTxs((list) => list.filter((tx) => tx.id !== id));
  }, []);

  const importStatement = useCallback((entries: NewTx[], statement: NewStatement) => {
    const now = Date.now();
    const created = entries.map((entry, index) => ({
      ...entry,
      id: `${makeId()}-${index}`,
      createdAt: now,
    }));
    setTxs((list) => sortTxs([...created, ...list]));
    setStatements((list) =>
      [{ ...statement, id: makeId(), importedAt: now }, ...list].slice(0, 12)
    );
  }, []);

  const addRecurring = useCallback((input: NewRecurring) => {
    setRecurring((list) => [...list, { ...input, id: makeId() }]);
  }, []);

  const updateRecurring = useCallback((id: string, input: NewRecurring) => {
    setRecurring((list) => list.map((item) => (item.id === id ? { ...item, ...input } : item)));
  }, []);

  const deleteRecurring = useCallback((id: string) => {
    setRecurring((list) => list.filter((item) => item.id !== id));
  }, []);

  const markRecurringPaid = useCallback((id: string) => {
    setRecurring((list) =>
      list.map((item) => {
        if (item.id !== id) {
          return item;
        }
        const tx: Tx = {
          id: makeId(),
          type: item.type,
          amount: item.amount,
          categoryId: item.categoryId,
          note: item.name,
          date: todayISO(),
          createdAt: Date.now(),
          source: 'recurring',
        };
        setTxs((current) => sortTxs([tx, ...current]));
        return { ...item, nextDate: advanceDate(item.nextDate, item.frequency) };
      })
    );
  }, []);

  const setBudget = useCallback((minor: number) => {
    setSettings((current) => ({ ...current, budget: Math.max(0, Math.round(minor)) }));
  }, []);

  const setCurrency = useCallback((code: CurrencyCode) => {
    setSettings((current) => ({ ...current, currency: code }));
  }, []);

  const setBalance = useCallback((minor: number) => {
    setSettings((current) => ({
      ...current,
      openingBalance: Math.round(minor),
      balanceDate: todayISO(),
      balanceAt: Date.now(),
    }));
  }, []);

  const resetAll = useCallback(() => {
    setTxs([]);
    setRecurring([]);
    setStatements([]);
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const value = useMemo<StoreValue>(
    () => ({
      ready,
      txs,
      settings,
      recurring,
      statements,
      addTx,
      updateTx,
      deleteTx,
      importStatement,
      addRecurring,
      updateRecurring,
      deleteRecurring,
      markRecurringPaid,
      setBudget,
      setCurrency,
      setBalance,
      resetAll,
    }),
    [
      ready,
      txs,
      settings,
      recurring,
      statements,
      addTx,
      updateTx,
      deleteTx,
      importStatement,
      addRecurring,
      updateRecurring,
      deleteRecurring,
      markRecurringPaid,
      setBudget,
      setCurrency,
      setBalance,
      resetAll,
    ]
  );

  if (!ready) {
    return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const store = useContext(StoreContext);
  if (!store) {
    throw new Error('useStore must be used inside StoreProvider');
  }
  return store;
}
