import { createContext, useContext } from 'react';

export type EntrySheetRequest = { mode: 'add' } | { mode: 'edit'; id: string };

export type EntrySheetValue = {
  /** The open entry form, or null when the sheet is closed. */
  sheet: EntrySheetRequest | null;
  openAdd: () => void;
  openEdit: (id: string) => void;
  closeSheet: () => void;
  /** Bottom edge of the Home balance card, in window coordinates. */
  setBalanceBottom: (bottom: number) => void;
};

export const EntrySheetContext = createContext<EntrySheetValue | null>(null);

export function useEntrySheet(): EntrySheetValue {
  const value = useContext(EntrySheetContext);
  if (!value) {
    throw new Error('useEntrySheet must be used inside EntrySheetProvider');
  }
  return value;
}
