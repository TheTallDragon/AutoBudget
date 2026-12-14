import type { TxType } from './types';

export type Category = {
  id: string;
  name: string;
  emoji: string;
  color: string;
  type: TxType;
};

export const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#FFB86B', type: 'expense' },
  { id: 'groceries', name: 'Groceries', emoji: '🛒', color: '#7BE0A3', type: 'expense' },
  { id: 'transport', name: 'Transport', emoji: '🚌', color: '#6FAEFF', type: 'expense' },
  { id: 'bills', name: 'Bills', emoji: '🧾', color: '#C4A2FF', type: 'expense' },
  { id: 'fun', name: 'Fun', emoji: '🎮', color: '#FF8FB1', type: 'expense' },
  { id: 'shopping', name: 'Shopping', emoji: '🛍️', color: '#FFD166', type: 'expense' },
  { id: 'health', name: 'Health', emoji: '💊', color: '#6FE3D6', type: 'expense' },
  { id: 'other-expense', name: 'Other', emoji: '✨', color: '#9AA7B8', type: 'expense' },
  { id: 'salary', name: 'Salary', emoji: '💼', color: '#3DDC97', type: 'income' },
  { id: 'freelance', name: 'Freelance', emoji: '🧑‍💻', color: '#7BE0A3', type: 'income' },
  { id: 'gift', name: 'Gift', emoji: '🎁', color: '#FFB86B', type: 'income' },
  { id: 'other-income', name: 'Other', emoji: '➕', color: '#9AA7B8', type: 'income' },
];

const FALLBACK: Category = {
  id: 'other-expense',
  name: 'Other',
  emoji: '✨',
  color: '#9AA7B8',
  type: 'expense',
};

export function categoriesFor(type: TxType): Category[] {
  return CATEGORIES.filter((category) => category.type === type);
}

export function getCategory(id: string): Category {
  return CATEGORIES.find((category) => category.id === id) ?? FALLBACK;
}
