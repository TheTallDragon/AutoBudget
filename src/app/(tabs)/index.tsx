import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TransactionRow } from '../../components/TransactionRow';
import {
  Card,
  EmptyState,
  Label,
  MonthSwitcher,
  ProgressBar,
  SectionHeader,
} from '../../components/ui';
import { getCategory, type Category } from '../../lib/categories';
import {
  currentMonthKey,
  dayLabel,
  daysLeftInMonth,
  monthKeyOf,
  monthLabel,
  shiftMonth,
  todayISO,
} from '../../lib/dates';
import { formatMoney, getCurrency } from '../../lib/money';
import { computeBalance, totalOf, upcoming } from '../../lib/recurring';
import { useStore } from '../../lib/store';
import type { Tx } from '../../lib/types';
import { colors, radius } from '../../theme';

type Breakdown = { category: Category; total: number };

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { txs, settings, recurring } = useStore();
  const currency = getCurrency(settings.currency);
  const [month, setMonth] = useState(currentMonthKey());

  const monthTxs = useMemo(
    () => txs.filter((tx) => monthKeyOf(tx.date) === month),
    [txs, month]
  );

  const spent = useMemo(
    () => monthTxs.filter((tx) => tx.type === 'expense').reduce((sum, tx) => sum + tx.amount, 0),
    [monthTxs]
  );

  const balanceSet = settings.balanceDate !== '';
  const balance = useMemo(
    () =>
      computeBalance(
        txs,
        settings.openingBalance,
        settings.balanceDate,
        settings.balanceAt
      ),
    [txs, settings.openingBalance, settings.balanceDate, settings.balanceAt]
  );

  const budget = settings.budget;
  const hasBudget = budget > 0;
  const remaining = budget - spent;
  const over = hasBudget && remaining < 0;
  const daysLeft = daysLeftInMonth(month);
  const perDay = hasBudget && remaining > 0 && daysLeft > 0 ? Math.round(remaining / daysLeft) : 0;

  const due = useMemo(() => upcoming(recurring, 30), [recurring]);
  const dueOut = totalOf(due, 'expense');
  const dueIn = totalOf(due, 'income');

  const breakdown = useMemo<Breakdown[]>(() => {
    const totals = new Map<string, number>();
    for (const tx of monthTxs) {
      if (tx.type !== 'expense') {
        continue;
      }
      totals.set(tx.categoryId, (totals.get(tx.categoryId) ?? 0) + tx.amount);
    }
    return Array.from(totals.entries())
      .map(([categoryId, total]) => ({ category: getCategory(categoryId), total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 4);
  }, [monthTxs]);

  const recent = monthTxs.slice(0, 4);
  const isFutureMonth = month > currentMonthKey();

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View style={styles.brand}>
          <View style={styles.logo}>
            <Text style={styles.logoMark}>A</Text>
          </View>
          <Text style={styles.brandName}>AutoBudget</Text>
        </View>
        <View style={styles.headerActions}>
          <MonthSwitcher month={month} onChange={setMonth} />
          <Pressable
            onPress={() => router.push('/settings')}
            style={({ pressed }) => [styles.settingsButton, pressed && { opacity: 0.7 }]}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Settings"
          >
            <Text style={styles.settingsIcon}>⚙️</Text>
          </Pressable>
        </View>
      </View>

      <Card style={styles.balanceCard}>
        <View style={styles.balanceTop}>
          <Label>CURRENT BALANCE</Label>
          <Pressable onPress={() => router.navigate('/budget')} hitSlop={8}>
            <Text style={styles.link}>{balanceSet ? 'Change' : 'Set balance'}</Text>
          </Pressable>
        </View>
        <Text
          style={[styles.balance, !balanceSet && { color: colors.faint }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {balanceSet ? formatMoney(balance, currency.code) : '—'}
        </Text>
        <Text style={styles.balanceHint}>
          {balanceSet
            ? settings.balanceDate === todayISO()
              ? 'Set today. Entries you add after that change it.'
              : `Set on ${dayLabel(settings.balanceDate)}. Entries you add after that change it.`
            : 'Set the number in your bank app, then add entries as you spend.'}
        </Text>
        <View style={styles.actions}>
          <Pressable
            onPress={() => router.push('/import')}
            style={({ pressed }) => [styles.actionPrimary, pressed && { opacity: 0.8 }]}
            accessibilityRole="button"
          >
            <Text style={styles.actionPrimaryText}>Import statement</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/add')}
            style={({ pressed }) => [styles.actionGhost, pressed && { opacity: 0.8 }]}
            accessibilityRole="button"
          >
            <Text style={styles.actionGhostText}>Add entry</Text>
          </Pressable>
        </View>
      </Card>

      <Card style={styles.budgetCard}>
        <View style={styles.heroTop}>
          <Label>LEFT TO SPEND · {monthLabel(month).split(' ')[0].toUpperCase()}</Label>
          {hasBudget ? (
            <Text style={styles.heroOf}>of {formatMoney(budget, currency.code)}</Text>
          ) : null}
        </View>
        {hasBudget ? (
          <>
            <Text
              style={[styles.budgetValue, over && { color: colors.danger }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatMoney(remaining, currency.code)}
            </Text>
            <ProgressBar
              progress={spent / budget}
              color={over ? colors.danger : colors.accent}
              height={8}
            />
            <Text style={styles.heroHint}>
              {formatMoney(spent, currency.code)} spent · {daysLeft}{' '}
              {daysLeft === 1 ? 'day' : 'days'} left
              {perDay > 0 ? ` · ${formatMoney(perDay, currency.code)} per day` : ''}
            </Text>
          </>
        ) : (
          <Pressable
            onPress={() => router.navigate('/budget')}
            style={({ pressed }) => [styles.budgetCta, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
          >
            <Text style={styles.budgetCtaText}>Set a monthly budget</Text>
            <Text style={styles.budgetCtaArrow}>›</Text>
          </Pressable>
        )}
      </Card>

      <SectionHeader
        title="Coming up"
        actionLabel={recurring.length > 0 ? 'See all' : undefined}
        onAction={recurring.length > 0 ? () => router.push('/recurring') : undefined}
      />
      <Card style={due.length === 0 ? styles.cardTight : undefined}>
        {due.length === 0 ? (
          recurring.length > 0 ? (
            <Text style={[styles.muted, styles.nothingDue]}>
              Nothing due in the next 30 days.
            </Text>
          ) : (
            <Pressable
              onPress={() => router.push('/recurring-form')}
              style={({ pressed }) => [styles.addRecurring, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
            >
              <Text style={styles.addRecurringTitle}>Add your recurring payments</Text>
              <Text style={styles.addRecurringBody}>
                Rent, phone, streaming. The app shows what is due next.
              </Text>
              <Text style={styles.addRecurringLink}>+ New recurring payment</Text>
            </Pressable>
          )
        ) : (
          <>
            {due.slice(0, 3).map((item, index) => {
              const category = getCategory(item.categoryId);
              const late = item.nextDate < todayISO();
              return (
                <Pressable
                  key={item.id}
                  onPress={() => router.push({ pathname: '/recurring-form', params: { id: item.id } })}
                  style={({ pressed }) => [
                    styles.dueRow,
                    index > 0 && styles.dueBorder,
                    pressed && { opacity: 0.6 },
                  ]}
                  accessibilityRole="button"
                >
                  <View style={[styles.badge, { backgroundColor: `${category.color}22` }]}>
                    <Text style={styles.badgeEmoji}>{category.emoji}</Text>
                  </View>
                  <View style={styles.dueMiddle}>
                    <Text style={styles.dueName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={[styles.dueWhen, late && { color: colors.danger }]}>
                      {late ? 'Overdue · ' : ''}
                      {dayLabel(item.nextDate)}
                    </Text>
                  </View>
                  <Text
                    style={[styles.dueAmount, item.type === 'income' && { color: colors.accent }]}
                  >
                    {item.type === 'income' ? '+' : '-'}
                    {formatMoney(item.amount, currency.code)}
                  </Text>
                </Pressable>
              );
            })}
            <View style={styles.dueFooter}>
              <Text style={styles.dueFooterText}>
                Next 30 days: out {formatMoney(dueOut, currency.code)}
                {dueIn > 0 ? ` · in ${formatMoney(dueIn, currency.code)}` : ''}
              </Text>
            </View>
          </>
        )}
      </Card>

      <SectionHeader title="Where it went" />
      <Card>
        {breakdown.length === 0 ? (
          <Text style={styles.muted}>
            {monthTxs.length === 0
              ? 'No entries yet. Add one or import a bank statement.'
              : 'No expenses recorded for this month.'}
          </Text>
        ) : (
          breakdown.map((item, index) => (
            <View
              key={item.category.id}
              style={[styles.breakdownRow, index > 0 && styles.breakdownGap]}
            >
              <Text style={styles.breakdownEmoji}>{item.category.emoji}</Text>
              <View style={styles.breakdownBody}>
                <View style={styles.breakdownTop}>
                  <Text style={styles.breakdownName}>{item.category.name}</Text>
                  <Text style={styles.breakdownAmount}>
                    {formatMoney(item.total, currency.code)}
                  </Text>
                </View>
                <ProgressBar
                  progress={spent > 0 ? item.total / spent : 0}
                  color={item.category.color}
                  height={6}
                />
              </View>
            </View>
          ))
        )}
      </Card>

      <SectionHeader
        title="Recent"
        actionLabel={monthTxs.length > 0 ? 'See all' : undefined}
        onAction={monthTxs.length > 0 ? () => router.navigate('/history') : undefined}
      />
      <Card style={recent.length === 0 ? styles.cardTight : undefined}>
        {recent.length === 0 ? (
          <EmptyState
            emoji={isFutureMonth ? '📅' : '🧾'}
            title={isFutureMonth ? 'Nothing yet for this month' : 'Start tracking your money'}
            body="Add an entry, or import a bank statement to load a whole month."
            actionLabel="Add entry"
            onAction={() => router.push('/add')}
          />
        ) : (
          recent.map((tx: Tx, index) => (
            <View key={tx.id} style={index > 0 ? styles.rowBorder : undefined}>
              <TransactionRow
                tx={tx}
                currency={settings.currency}
                onPress={() => router.push({ pathname: '/add', params: { id: tx.id } })}
              />
            </View>
          ))
        )}
      </Card>

      <View style={styles.footerSpace} />
      <View style={styles.footerLinks}>
        <Pressable onPress={() => setMonth(shiftMonth(month, -1))} hitSlop={6}>
          <Text style={styles.footerLink}>View {monthLabel(shiftMonth(month, -1))}</Text>
        </Pressable>
        <Text style={styles.footerDot}>·</Text>
        <Pressable onPress={() => router.push('/import')} hitSlop={6}>
          <Text style={styles.footerLink}>Import a statement</Text>
        </Pressable>
      </View>
    </ScrollView>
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  settingsButton: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsIcon: {
    fontSize: 16,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flexShrink: 1,
  },
  logo: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoMark: {
    color: colors.accentInk,
    fontSize: 16,
    fontWeight: '800',
    marginTop: -1,
  },
  brandName: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -0.2,
  },
  balanceCard: {
    marginTop: 18,
    gap: 10,
  },
  balanceTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  link: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '600',
  },
  balance: {
    fontSize: 42,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -1.6,
    fontVariant: ['tabular-nums'],
  },
  balanceHint: {
    color: colors.dim,
    fontSize: 12,
    lineHeight: 17,
    marginTop: -4,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  actionPrimary: {
    flex: 1,
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  actionPrimaryText: {
    color: colors.accentInk,
    fontSize: 13,
    fontWeight: '700',
  },
  actionGhost: {
    flex: 1,
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  actionGhostText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  budgetCard: {
    marginTop: 12,
    gap: 10,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroOf: {
    color: colors.dim,
    fontSize: 12,
  },
  budgetValue: {
    fontSize: 30,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  heroHint: {
    color: colors.dim,
    fontSize: 12,
    lineHeight: 17,
    marginTop: -2,
  },
  budgetCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.accentSoft,
    borderRadius: radius.sm,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  budgetCtaText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  budgetCtaArrow: {
    color: colors.accent,
    fontSize: 18,
    fontWeight: '700',
    marginTop: -2,
  },
  muted: {
    color: colors.dim,
    fontSize: 13,
    lineHeight: 19,
  },
  nothingDue: {
    paddingVertical: 14,
    paddingHorizontal: 2,
  },
  cardTight: {
    paddingVertical: 4,
  },
  addRecurring: {
    paddingVertical: 14,
    paddingHorizontal: 4,
    gap: 4,
  },
  addRecurringTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  addRecurringBody: {
    color: colors.dim,
    fontSize: 12,
    lineHeight: 17,
  },
  addRecurringLink: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
  },
  dueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  dueBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  badge: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeEmoji: {
    fontSize: 17,
  },
  dueMiddle: {
    flex: 1,
    gap: 3,
  },
  dueName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  dueWhen: {
    color: colors.faint,
    fontSize: 12,
  },
  dueAmount: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  dueFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 9,
    marginTop: 4,
  },
  dueFooterText: {
    color: colors.faint,
    fontSize: 11,
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  breakdownGap: {
    marginTop: 14,
  },
  breakdownEmoji: {
    fontSize: 17,
    width: 22,
    textAlign: 'center',
  },
  breakdownBody: {
    flex: 1,
    gap: 7,
  },
  breakdownTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  breakdownName: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  breakdownAmount: {
    color: colors.dim,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerSpace: {
    height: 18,
  },
  footerLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  footerLink: {
    color: colors.faint,
    fontSize: 12,
  },
  footerDot: {
    color: colors.faint,
    fontSize: 12,
  },
});
