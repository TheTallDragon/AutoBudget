export type TxType = 'expense' | 'income';

export type TxSource = 'manual' | 'import' | 'recurring';

/** One money entry. `amount` is in minor units (cents) and always positive. */
export type Tx = {
  id: string;
  type: TxType;
  amount: number;
  categoryId: string;
  note: string;
  /** Local calendar day, formatted YYYY-MM-DD. */
  date: string;
  createdAt: number;
  source?: TxSource;
};

export type NewTx = Omit<Tx, 'id' | 'createdAt'>;

export type CurrencyCode =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'INR'
  | 'NGN'
  | 'KES'
  | 'ZAR'
  | 'AUD'
  | 'CAD';

export type Settings = {
  /** Monthly spending limit in minor units. 0 means "no budget set". */
  budget: number;
  currency: CurrencyCode;
  /** Account balance on `balanceDate`, in minor units. */
  openingBalance: number;
  /** Empty until the user sets a balance. */
  balanceDate: string;
  /** When the balance was saved, so entries made later can change it. */
  balanceAt: number;
};

export const DEFAULT_SETTINGS: Settings = {
  budget: 0,
  currency: 'USD',
  openingBalance: 0,
  balanceDate: '',
  balanceAt: 0,
};

export type Frequency = 'weekly' | 'biweekly' | 'monthly' | 'yearly';

export type Recurring = {
  id: string;
  name: string;
  amount: number;
  categoryId: string;
  type: TxType;
  frequency: Frequency;
  /** Next due day, YYYY-MM-DD. */
  nextDate: string;
  note: string;
};

export type NewRecurring = Omit<Recurring, 'id'>;

/** One uploaded bank statement. */
export type Statement = {
  id: string;
  filename: string;
  importedAt: number;
  /** Month of the statement's last entry, YYYY-MM. */
  month: string;
  from: string;
  to: string;
  /** Entries added from the file. */
  added: number;
  /** Entries that were already recorded and left alone. */
  matched: number;
  /** Money out and in from the whole file, in minor units. */
  debits: number;
  credits: number;
};

export type NewStatement = Omit<Statement, 'id' | 'importedAt'>;
