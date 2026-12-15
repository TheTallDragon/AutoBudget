import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SwipeableTab } from '../../components/SwipeableTab';
import { TransactionRow } from '../../components/TransactionRow';
import { Card, EmptyState, MonthSwitcher, SearchInput, Segmented } from '../../components/ui';
import { getCategory } from '../../lib/categories';
import { currentMonthKey, dayLabel, monthKeyOf, monthLabel } from '../../lib/dates';
import { matchesSearch } from '../../lib/search';
import { useEntrySheet } from '../../lib/entry-sheet';
import { formatMoney, getCurrency } from '../../lib/money';
import { useStore } from '../../lib/store';
import type { Tx, TxType } from '../../lib/types';
import { colors, fonts, text } from '../../theme';

type Filter = 'all' | TxType;

type DayGroup = {
  date: string;
  items: Tx[];
  spent: number;
};

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'expense', label: 'Expenses' },
  { value: 'income', label: 'Income' },
];

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const { txs, settings } = useStore();
  const { openAdd, openEdit } = useEntrySheet();
  const currency = getCurrency(settings.currency);
  const [month, setMonth] = useState(currentMonthKey());
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const searching = query.trim().length > 0;

  const monthTxs = useMemo(
    () => txs.filter((tx) => monthKeyOf(tx.date) === month),
    [txs, month]
  );

  // A search looks at every month, not only the month on screen.
  const searched = useMemo(
    () =>
      searching
        ? txs.filter((tx) =>
            matchesSearch(query, [tx.note, getCategory(tx.categoryId).name], tx.amount)
          )
        : monthTxs,
    [searching, txs, monthTxs, query]
  );

  const filtered = useMemo(
    () => (filter === 'all' ? searched : searched.filter((tx) => tx.type === filter)),
    [searched, filter]
  );

  const spent = useMemo(
    () =>
      searched
        .filter((tx) => tx.type === 'expense')
        .reduce((sum, tx) => sum + tx.amount, 0),
    [searched]
  );

  const income = useMemo(
    () =>
      searched
        .filter((tx) => tx.type === 'income')
        .reduce((sum, tx) => sum + tx.amount, 0),
    [searched]
  );

  const groups = useMemo<DayGroup[]>(() => {
    const byDay = new Map<string, Tx[]>();
    for (const tx of filtered) {
      const list = byDay.get(tx.date);
      if (list) {
        list.push(tx);
      } else {
        byDay.set(tx.date, [tx]);
      }
    }
    return Array.from(byDay.entries())
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, items]) => ({
        date,
        items,
        spent: items
          .filter((tx) => tx.type === 'expense')
          .reduce((sum, tx) => sum + tx.amount, 0),
      }));
  }, [filtered]);

  return (
    <SwipeableTab>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
      <View style={styles.header}>
        <Text style={text.h1}>History</Text>
        <MonthSwitcher month={month} onChange={setMonth} />
      </View>
      <Text style={styles.subtitle}>
        {searching ? 'Search results in all months' : monthLabel(month)}
      </Text>

      <View style={styles.searchWrap}>
        <SearchInput value={query} onChange={setQuery} />
      </View>

      <Card style={styles.summary}>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>SPENT</Text>
          <Text
            style={[styles.summaryValue, text.debit]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatMoney(spent, currency.code)}
          </Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>RECEIVED</Text>
          <Text
            style={[styles.summaryValue, text.credit]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatMoney(income, currency.code)}
          </Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>ENTRIES</Text>
          <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit>
            {searched.length}
          </Text>
        </View>
      </Card>

      <Pressable
        onPress={() => router.push('/import')}
        style={({ pressed }) => [styles.importLink, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
      >
        <Text style={styles.importText}>Compare with a bank statement</Text>
        <Text style={styles.importArrow}>›</Text>
      </Pressable>

      <View style={styles.filter}>
        <Segmented options={FILTERS} value={filter} onChange={setFilter} />
      </View>

      {groups.length === 0 ? (
        <Card style={styles.emptyCard}>
          <EmptyState
            emoji={searching ? '🔍' : filter === 'income' ? '💸' : '🧾'}
            title={
              searching
                ? 'No matching entries'
                : monthTxs.length === 0
                  ? 'No entries this month'
                  : 'Nothing in this filter'
            }
            body={
              searching
                ? 'Try another name or amount.'
                : monthTxs.length === 0
                  ? 'Add an expense or income entry to see it here.'
                  : 'Try another filter or month.'
            }
            actionLabel={!searching && monthTxs.length === 0 ? 'Add entry' : undefined}
            onAction={!searching && monthTxs.length === 0 ? openAdd : undefined}
          />
        </Card>
      ) : (
        groups.map((group) => (
          <View key={group.date} style={styles.group}>
            <View style={styles.groupHeader}>
              <Text style={styles.groupDate}>{dayLabel(group.date)}</Text>
              {group.spent > 0 ? (
                <Text style={styles.groupTotal}>
                  -{formatMoney(group.spent, currency.code)}
                </Text>
              ) : null}
            </View>
            <Card style={styles.groupCard}>
              {group.items.map((tx, index) => (
                <View key={tx.id} style={index > 0 ? styles.rowBorder : undefined}>
                  <TransactionRow
                    tx={tx}
                    currency={settings.currency}
                    onPress={() => openEdit(tx.id)}
                  />
                </View>
              ))}
            </Card>
          </View>
        ))
      )}

      <View style={styles.footerSpace} />
      </ScrollView>
    </SwipeableTab>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    paddingHorizontal: 18,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  subtitle: {
    ...text.small,
    marginTop: 8,
    marginLeft: 2,
  },
  searchWrap: {
    marginTop: 12,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 18,
    paddingVertical: 16,
  },
  summaryItem: {
    flex: 1,
    gap: 6,
  },
  summaryDivider: {
    width: 1,
    height: 30,
    backgroundColor: colors.border,
    marginHorizontal: 12,
  },
  summaryLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: colors.faint,
  },
  summaryValue: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  },
  importLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  importText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  importArrow: {
    color: colors.accent,
    fontSize: 18,
    fontWeight: '700',
    marginTop: -2,
  },
  filter: {
    marginTop: 12,
  },
  emptyCard: {
    marginTop: 16,
    paddingVertical: 6,
  },
  group: {
    marginTop: 20,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  groupDate: {
    color: colors.dim,
    fontSize: 12,
    fontWeight: '600',
  },
  groupTotal: {
    color: colors.debit,
    fontSize: 13,
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  },
  groupCard: {
    paddingVertical: 4,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerSpace: {
    height: 12,
  },
});
