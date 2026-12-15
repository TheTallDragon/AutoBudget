import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, View } from 'react-native';

import { colors } from '../theme';
import { todayISO } from './dates';
import { CURRENCIES } from './money';
import { affectsBalance, advanceDate, isCalendarDay, planDueRecurring } from './recurring';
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
  /** Goes up when a new credit or debit changes the balance shown on Home. */
  balancePulse: number;
  addTx: (input: NewTx) => void;
  updateTx: (id: string, input: NewTx) => void;
  deleteTx: (id: string) => void;
  importStatements: (batch: { entries: NewTx[]; statement: NewStatement }[]) => void;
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
    isCalendarDay(item.nextDate) &&
    (item.frequency === 'weekly' ||
      item.frequency === 'biweekly' ||
      item.frequency === 'monthly' ||
      item.frequency === 'yearly')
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

/** One entry for every recurring payment whose due day has come, up to `today`. */
function postDueRecurring(
  list: Recurring[],
  today: string
): { recurring: Recurring[]; txs: Tx[] } {
  const now = Date.now();
  const { recurring, due } = planDueRecurring(list, today);
  const created: Tx[] = [];
  for (const { item, dates } of due) {
    dates.forEach((date, index) => {
      created.push({
        id: `${makeId()}-${index}`,
        type: item.type,
        amount: item.amount,
        categoryId: item.categoryId,
        note: item.name,
        date,
        createdAt: now,
        source: 'recurring',
      });
    });
  }
  return { recurring, txs: created };
}

/** Net change to the Home balance from these entries, in minor units. */
function balanceDelta(entries: Tx[], settings: Settings): number {
  return entries.reduce((sum, tx) => {
    if (!affectsBalance(tx, settings)) {
      return sum;
    }
    return sum + (tx.type === 'income' ? tx.amount : -tx.amount);
  }, 0);
}

/** True when new entries change the balance the user can see on Home. */
function changesShownBalance(entries: Tx[], settings: Settings): boolean {
  return settings.balanceDate !== '' && balanceDelta(entries, settings) !== 0;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [recurring, setRecurring] = useState<Recurring[]>([]);
  const [statements, setStatements] = useState<Statement[]>([]);
  const [balancePulse, setBalancePulse] = useState(0);
  // Every write goes through saveState, which updates this ref in the same step.
  // Actions in one tap (for example import + save recurring) then build on each other.
  const latest = useRef<{ txs: Tx[]; recurring: Recurring[] }>({ txs: [], recurring: [] });

  const saveState = useCallback((next: { txs?: Tx[]; recurring?: Recurring[] }) => {
    const current = latest.current;
    const nextTxs = next.txs ?? current.txs;
    const nextRecurring = next.recurring ?? current.recurring;
    latest.current = { txs: nextTxs, recurring: nextRecurring };
    if (next.txs) {
      setTxs(nextTxs);
    }
    if (next.recurring) {
      setRecurring(nextRecurring);
    }
  }, []);

  /** Tell Home to count the balance when new entries change the shown balance. */
  const pulseFor = useCallback(
    (entries: Tx[]) => {
      if (changesShownBalance(entries, settings)) {
        setBalancePulse((count) => count + 1);
      }
    },
    [settings]
  );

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
        const savedTxs = sortTxs(readList(read(TX_KEY), isTx));
        const savedRecurring = readList(read(RECURRING_KEY), isRecurring);
        // Log recurring payments that became due while the app was closed.
        const settled = postDueRecurring(savedRecurring, todayISO());
        const loadedTxs = sortTxs([...settled.txs, ...savedTxs]);
        if (!cancelled) {
          latest.current = { txs: loadedTxs, recurring: settled.recurring };
          setTxs(loadedTxs);
          setSettings(readSettings(read(SETTINGS_KEY)));
          setRecurring(settled.recurring);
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

  /** Log recurring payments that have become due since the last check. */
  const settle = useCallback(() => {
    const current = latest.current;
    const settled = postDueRecurring(current.recurring, todayISO());
    if (settled.txs.length === 0) {
      return;
    }
    saveState({
      txs: sortTxs([...settled.txs, ...current.txs]),
      recurring: settled.recurring,
    });
    pulseFor(settled.txs);
  }, [saveState, pulseFor]);

  // Check when the app comes back to the screen and when the day changes while it is open.
  useEffect(() => {
    if (!ready) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        settle();
      }
    });
    const timer = setInterval(settle, 60_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [ready, settle]);

  const addTx = useCallback(
    (input: NewTx) => {
      const tx: Tx = { ...input, id: makeId(), createdAt: Date.now() };
      saveState({ txs: sortTxs([tx, ...latest.current.txs]) });
      pulseFor([tx]);
    },
    [saveState, pulseFor]
  );

  const updateTx = useCallback(
    (id: string, input: NewTx) => {
      saveState({
        txs: sortTxs(
          latest.current.txs.map((tx) =>
            tx.id === id ? { ...tx, ...input, createdAt: tx.createdAt } : tx
          )
        ),
      });
    },
    [saveState]
  );

  const deleteTx = useCallback(
    (id: string) => {
      saveState({ txs: latest.current.txs.filter((tx) => tx.id !== id) });
    },
    [saveState]
  );

  const importStatements = useCallback(
    (batch: { entries: NewTx[]; statement: NewStatement }[]) => {
      const now = Date.now();
      const created = batch.flatMap(({ entries }, fileIndex) =>
        entries.map((entry, index) => ({
          ...entry,
          id: `${makeId()}-${fileIndex}-${index}`,
          createdAt: now,
        }))
      );
      saveState({ txs: sortTxs([...created, ...latest.current.txs]) });
      setStatements((list) =>
        [
          ...batch.map(({ statement }) => ({ ...statement, id: makeId(), importedAt: now })),
          ...list,
        ].slice(0, 12)
      );
      pulseFor(created);
    },
    [saveState, pulseFor]
  );

  // Save a changed recurring list, and log entries for items due on or before today.
  const applyRecurring = useCallback(
    (list: Recurring[]) => {
      const current = latest.current;
      const settled = postDueRecurring(list, todayISO());
      saveState({
        recurring: settled.recurring,
        ...(settled.txs.length > 0
          ? { txs: sortTxs([...settled.txs, ...current.txs]) }
          : {}),
      });
      pulseFor(settled.txs);
    },
    [saveState, pulseFor]
  );

  const addRecurring = useCallback(
    (input: NewRecurring) => {
      applyRecurring([...latest.current.recurring, { ...input, id: makeId() }]);
    },
    [applyRecurring]
  );

  const updateRecurring = useCallback(
    (id: string, input: NewRecurring) => {
      applyRecurring(
        latest.current.recurring.map((item) =>
          item.id === id ? { ...item, ...input } : item
        )
      );
    },
    [applyRecurring]
  );

  const deleteRecurring = useCallback(
    (id: string) => {
      saveState({ recurring: latest.current.recurring.filter((item) => item.id !== id) });
    },
    [saveState]
  );

  const markRecurringPaid = useCallback(
    (id: string) => {
      const current = latest.current;
      const target = current.recurring.find((item) => item.id === id);
      if (!target) {
        return;
      }
      const tx: Tx = {
        id: makeId(),
        type: target.type,
        amount: target.amount,
        categoryId: target.categoryId,
        note: target.name,
        date: todayISO(),
        createdAt: Date.now(),
        source: 'recurring',
      };
      const nextRecurring = current.recurring.map((item) =>
        item.id === id ? { ...item, nextDate: advanceDate(item.nextDate, item.frequency) } : item
      );
      saveState({ txs: sortTxs([tx, ...current.txs]), recurring: nextRecurring });
      pulseFor([tx]);
    },
    [saveState, pulseFor]
  );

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
    saveState({ txs: [], recurring: [] });
    setStatements([]);
    setSettings(DEFAULT_SETTINGS);
  }, [saveState]);

  const value = useMemo<StoreValue>(
    () => ({
      ready,
      txs,
      settings,
      recurring,
      statements,
      balancePulse,
      addTx,
      updateTx,
      deleteTx,
      importStatements,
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
      balancePulse,
      addTx,
      updateTx,
      deleteTx,
      importStatements,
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
