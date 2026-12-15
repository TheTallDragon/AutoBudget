import { useAudioPlayer } from 'expo-audio';
import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logo from '../../../assets/logo.png';
import chaChingSound from '../../../assets/sounds/cha-ching.wav';
import thunkSound from '../../../assets/sounds/thunk.wav';
import { SwipeableTab } from '../../components/SwipeableTab';
import {
  Card,
  Label,
  ListChart,
  MonthSwitcher,
  ProgressBar,
  SectionHeader,
  type ListChartRow,
} from '../../components/ui';
import { getCategory, type Category } from '../../lib/categories';
import { useEntrySheet } from '../../lib/entry-sheet';
import {
  currentMonthKey,
  dayLabel,
  daysLeftInMonth,
  daysUntil,
  monthKeyOf,
  monthLabel,
  shiftMonth,
  todayISO,
} from '../../lib/dates';
import { formatMoney, getCurrency } from '../../lib/money';
import { computeBalance, totalOf, upcoming } from '../../lib/recurring';
import { useStore } from '../../lib/store';
import type { TxType } from '../../lib/types';
import { useBalanceCount, type BalanceDirection } from '../../lib/use-balance-count';
import { colors, fonts, radius, text } from '../../theme';

type Breakdown = { category: Category; total: number };

function makeChartRow({
  key,
  category,
  title,
  subtitle,
  amount,
  type,
  onPress,
}: {
  key: string;
  category: Category;
  title: string;
  subtitle: string;
  amount: number;
  type: TxType;
  onPress: () => void;
}): ListChartRow {
  return {
    key,
    emoji: category.emoji,
    color: category.color,
    title,
    subtitle,
    amount,
    income: type === 'income',
    onPress,
  };
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { txs, settings, recurring, balancePulse } = useStore();
  const currency = getCurrency(settings.currency);
  const [month, setMonth] = useState(currentMonthKey());
  const chaChing = useAudioPlayer(chaChingSound);
  const thunk = useAudioPlayer(thunkSound);
  const { sheet, openAdd, openEdit, setBalanceBottom } = useEntrySheet();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const balanceCardRef = useRef<ViewInstance>(null);

  const measureBalance = useCallback(() => {
    balanceCardRef.current?.measureInWindow((_x, y, _w, h) => {
      if (h > 0) {
        setBalanceBottom(Math.round(y + h));
      }
    });
  }, [setBalanceBottom]);

  // The sheet stops below the balance, so bring the balance card into view first.
  useEffect(() => {
    if (!sheet || !focused) {
      return;
    }
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    const frame = requestAnimationFrame(measureBalance);
    const timer = setTimeout(measureBalance, 120);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [sheet, focused, measureBalance]);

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

  const playBalanceSound = useCallback(
    (direction: BalanceDirection) => {
      const player = direction === 'credit' ? chaChing : thunk;
      void player.seekTo(0).then(
        () => player.play(),
        () => player.play()
      );
    },
    [chaChing, thunk]
  );
  const shownBalance = useBalanceCount(balance, balancePulse, focused, playBalanceSound);

  const budget = settings.budget;
  const hasBudget = budget > 0;
  const remaining = budget - spent;
  const over = hasBudget && remaining < 0;
  const daysLeft = daysLeftInMonth(month);
  const perDay = hasBudget && remaining > 0 && daysLeft > 0 ? Math.round(remaining / daysLeft) : 0;

  const upcomingAll = useMemo(() => upcoming(recurring, 400), [recurring]);
  const due = useMemo(
    () => upcomingAll.filter((item) => daysUntil(item.nextDate) <= 30),
    [upcomingAll]
  );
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

  // Newest entries for the selected month, including recurring payments the app logged for you.
  const recentActivity = useMemo<ListChartRow[]>(
    () =>
      monthTxs.slice(0, 4).map((tx) => {
        const category = getCategory(tx.categoryId);
        return makeChartRow({
          key: tx.id,
          category,
          title: tx.note || category.name,
          subtitle:
            tx.source === 'recurring'
              ? `${category.name} · Recurring · ${dayLabel(tx.date)}`
              : `${category.name} · ${dayLabel(tx.date)}`,
          amount: tx.amount,
          type: tx.type,
          onPress: () => openEdit(tx.id),
        });
      }),
    [monthTxs, openEdit]
  );

  const upcomingActivity = useMemo<ListChartRow[]>(
    () =>
      upcomingAll.slice(0, 4).map((item) => {
        const category = getCategory(item.categoryId);
        const late = item.nextDate < todayISO();
        return makeChartRow({
          key: item.id,
          category,
          title: item.name,
          subtitle: `${category.name} · ${late ? 'Overdue · ' : ''}${dayLabel(item.nextDate)}`,
          amount: item.amount,
          type: item.type,
          onPress: () => router.push({ pathname: '/recurring-form', params: { id: item.id } }),
        });
      }),
    [upcomingAll]
  );

  return (
    <SwipeableTab>
      <ScrollView
        ref={scrollRef}
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        showsVerticalScrollIndicator={false}
      >
      <View style={styles.header}>
        <View style={styles.brand}>
          <Image source={logo} style={styles.logo} accessibilityIgnoresInvertColors />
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

      <View
        ref={balanceCardRef}
        collapsable={false}
        onLayout={measureBalance}
        style={styles.balanceWrap}
        testID="balance-card"
      >
      <Card style={styles.balanceCard}>
        <View style={styles.balanceTop}>
          <Label>CURRENT BALANCE</Label>
          <Pressable onPress={() => router.navigate('/budget')} hitSlop={8}>
            <Text style={styles.link}>{balanceSet ? 'Change' : 'Set balance'}</Text>
          </Pressable>
        </View>
        <Text
          testID="balance-value"
          style={[styles.balance, !balanceSet && { color: colors.faint }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {balanceSet ? formatMoney(shownBalance, currency.code) : '—'}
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
            onPress={openAdd}
            style={({ pressed }) => [styles.actionGhost, pressed && { opacity: 0.8 }]}
            accessibilityRole="button"
          >
            <Text style={styles.actionGhostText}>Add entry</Text>
          </Pressable>
        </View>
      </Card>
      </View>

      <Card style={styles.budgetCard}>
        <View style={styles.heroTop}>
          <Label>LEFT TO SPEND · {monthLabel(month).split(' ')[0].toUpperCase()}</Label>
          {hasBudget ? (
            <Text style={styles.heroOf}>
              of <Text style={text.pixel}>{formatMoney(budget, currency.code)}</Text>
            </Text>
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
              <Text style={[text.pixel, text.debit]}>{formatMoney(spent, currency.code)}</Text>{' '}
              spent ·{' '}
              {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left
              {perDay > 0 ? (
                <Text>
                  {' · '}
                  <Text style={text.pixel}>{formatMoney(perDay, currency.code)}</Text> per day
                </Text>
              ) : null}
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
        title="Recent activity"
        actionLabel={monthTxs.length > 0 ? 'See all' : 'Add'}
        onAction={
          monthTxs.length > 0 ? () => router.navigate('/history') : openAdd
        }
      />
      <Card style={styles.chartCard}>
        <ListChart
          rows={recentActivity}
          currency={settings.currency}
          empty={
            month === currentMonthKey()
              ? 'No activity yet. Add an entry or import a bank statement.'
              : `No entries in ${monthLabel(month)}.`
          }
        />
      </Card>

      <SectionHeader
        title="Upcoming activity"
        actionLabel={recurring.length > 0 ? 'See all' : 'Add'}
        onAction={
          recurring.length > 0
            ? () => router.push('/recurring')
            : () => router.push('/recurring-form')
        }
      />
      <Card style={styles.chartCard}>
        <ListChart
          rows={upcomingActivity}
          currency={settings.currency}
          empty={
            recurring.length === 0
              ? 'No upcoming payments yet. Add rent, phone or streaming to see what is due next.'
              : 'No upcoming payments.'
          }
        />
        {due.length > 0 ? (
          <View style={styles.chartFooter}>
            <Text style={styles.chartFooterText}>
              Next 30 days: out{' '}
              <Text style={[text.pixel, text.debit]}>
                {formatMoney(dueOut, currency.code)}
              </Text>
              {dueIn > 0 ? (
                <Text style={text.credit}>
                  {' · in '}
                  <Text style={text.pixel}>{formatMoney(dueIn, currency.code)}</Text>
                </Text>
              ) : null}
            </Text>
          </View>
        ) : null}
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
    width: 36,
    height: 36,
  },
  brandName: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -0.2,
  },
  balanceWrap: {
    marginTop: 18,
  },
  balanceCard: {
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
    letterSpacing: 0,
    fontFamily: fonts.pixel,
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
    letterSpacing: 0,
    fontFamily: fonts.pixel,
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
  chartCard: {
    paddingVertical: 4,
    paddingHorizontal: 16,
  },
  chartFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    paddingBottom: 6,
    marginTop: 2,
  },
  chartFooterText: {
    color: colors.faint,
    fontSize: 12,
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
    color: colors.debit,
    fontSize: 14,
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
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
