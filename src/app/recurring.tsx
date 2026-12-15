import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, EmptyState, Label, SearchInput } from '../components/ui';
import { getCategory } from '../lib/categories';
import { dayLabel } from '../lib/dates';
import { formatMoney, getCurrency } from '../lib/money';
import { frequencyLabel, monthlyTotal } from '../lib/recurring';
import { matchesSearch } from '../lib/search';
import { useStore } from '../lib/store';
import { colors, fonts, radius, text } from '../theme';

export default function RecurringScreen() {
  const insets = useSafeAreaInsets();
  const { recurring, settings, markRecurringPaid } = useStore();
  const currency = getCurrency(settings.currency);

  const [query, setQuery] = useState('');

  // Every saved payment, soonest first.
  const items = useMemo(
    () => [...recurring].sort((a, b) => (a.nextDate < b.nextDate ? -1 : 1)),
    [recurring]
  );
  const shown = useMemo(
    () => items.filter((item) => matchesSearch(query, [item.name], item.amount)),
    [items, query]
  );
  const monthly = useMemo(() => monthlyTotal(recurring), [recurring]);

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button">
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Text style={styles.title}>Recurring</Text>
        <Pressable
          onPress={() => router.push('/recurring-form')}
          style={styles.addButton}
          accessibilityRole="button"
          accessibilityLabel="Add recurring payment"
        >
          <Text style={styles.addButtonText}>+ Add</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Card style={styles.summary}>
          <Label>EACH MONTH</Label>
          <View style={styles.summaryRow}>
            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>Bills</Text>
              <Text
                style={[styles.summaryValue, { color: colors.debit }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatMoney(monthly.out, currency.code)}
              </Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>Money in</Text>
              <Text
                style={[styles.summaryValue, { color: colors.credit }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatMoney(monthly.in, currency.code)}
              </Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>Items</Text>
              <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit>
                {recurring.length}
              </Text>
            </View>
          </View>
        </Card>

        {items.length > 0 ? <SearchInput value={query} onChange={setQuery} /> : null}

        {items.length === 0 ? (
          <Card style={styles.card}>
            <EmptyState
              emoji="🔁"
              title="No recurring payments yet"
              body="Add rent, phone, insurance or a salary. The app shows what is due next."
              actionLabel="Add recurring"
              onAction={() => router.push('/recurring-form')}
            />
          </Card>
        ) : shown.length === 0 ? (
          <Card style={styles.card}>
            <EmptyState
              emoji="🔍"
              title="No matching payments"
              body="Try another name or amount."
            />
          </Card>
        ) : (
          <Card style={styles.listCard}>
            {shown.map((item, index) => {
              const category = getCategory(item.categoryId);
              const late = item.nextDate < new Date().toISOString().slice(0, 10);
              return (
                <View key={item.id} style={[styles.item, index > 0 && styles.itemBorder]}>
                  <Pressable
                    onPress={() =>
                      router.push({ pathname: '/recurring-form', params: { id: item.id } })
                    }
                    style={({ pressed }) => [styles.itemMain, pressed && { opacity: 0.6 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${item.name}`}
                  >
                    <View style={[styles.badge, { backgroundColor: `${category.color}22` }]}>
                      <Text style={styles.badgeEmoji}>{category.emoji}</Text>
                    </View>
                    <View style={styles.itemInfo}>
                      <Text style={styles.itemName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={[styles.itemMeta, late && { color: colors.danger }]}>
                        {frequencyLabel(item.frequency)} ·{' '}
                        {late ? 'overdue · ' : 'due '}
                        {dayLabel(item.nextDate)}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.itemAmount,
                        item.type === 'income' ? text.credit : text.debit,
                      ]}
                      numberOfLines={1}
                    >
                      {item.type === 'income' ? '+' : '-'}
                      {formatMoney(item.amount, currency.code)}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => markRecurringPaid(item.id)}
                    style={({ pressed }) => [styles.paid, pressed && { opacity: 0.6 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Log ${item.name} early`}
                  >
                    <Text style={styles.paidText}>Log early</Text>
                  </Pressable>
                </View>
              );
            })}
          </Card>
        )}

        <Text style={styles.hint}>
          Each payment is logged for you on its due day. Use Log early if you pay before
          the due day: it adds an entry for today and moves the due date on.
        </Text>
        <Button label="Add recurring payment" onPress={() => router.push('/recurring-form')} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  back: {
    color: colors.dim,
    fontSize: 26,
    lineHeight: 28,
    width: 40,
    marginTop: -4,
  },
  title: {
    ...text.h1,
    fontSize: 20,
    letterSpacing: -0.2,
  },
  addButton: {
    backgroundColor: colors.cardAlt,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  addButtonText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 6,
    gap: 14,
  },
  summary: {
    gap: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryItem: {
    flex: 1,
    gap: 4,
  },
  summaryDivider: {
    width: 1,
    height: 26,
    backgroundColor: colors.border,
    marginHorizontal: 10,
  },
  summaryLabel: {
    color: colors.faint,
    fontSize: 11,
  },
  summaryValue: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  },
  card: {
    paddingVertical: 6,
  },
  listCard: {
    paddingVertical: 4,
  },
  item: {
    paddingVertical: 10,
  },
  itemBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  itemMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badge: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeEmoji: {
    fontSize: 18,
  },
  itemInfo: {
    flex: 1,
    gap: 3,
  },
  itemName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  itemMeta: {
    color: colors.faint,
    fontSize: 12,
  },
  itemAmount: {
    color: colors.debit,
    fontSize: 15,
    fontWeight: '600',
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  },
  paid: {
    alignSelf: 'flex-end',
    paddingVertical: 5,
    paddingHorizontal: 10,
    marginTop: 6,
    marginRight: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  paidText: {
    color: colors.dim,
    fontSize: 11,
    fontWeight: '600',
  },
  hint: {
    color: colors.faint,
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 2,
  },
});
