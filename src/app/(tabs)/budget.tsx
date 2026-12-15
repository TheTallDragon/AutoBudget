import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SwipeableTab } from '../../components/SwipeableTab';
import { Button, Card, Label, ProgressBar, Segmented } from '../../components/ui';
import { getCategory } from '../../lib/categories';
import {
  currentMonthKey,
  dayLabel,
  daysInMonth,
  daysLeftInMonth,
  daysLeftInWeek,
  daysLeftInYear,
  monthLabel,
  shortDatesLabel,
  todayISO,
  weekRange,
} from '../../lib/dates';
import {
  CURRENCIES,
  centsToInput,
  formatMoney,
  getCurrency,
  parseAmount,
  parseSignedAmount,
} from '../../lib/money';
import { frequencyLabel, plannedBetween } from '../../lib/recurring';
import { useStore } from '../../lib/store';
import { colors, fonts, radius, text } from '../../theme';

type DraftEdit = { base: string; value: string } | null;

type Period = 'weekly' | 'monthly' | 'yearly';

const PERIODS: { value: Period; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];

const PERIOD_BUDGET_LABEL: Record<Period, string> = {
  weekly: 'WEEKLY BUDGET',
  monthly: 'MONTHLY BUDGET',
  yearly: 'YEARLY BUDGET',
};

/** Budget for the selected period, taken from the saved monthly budget. */
function budgetForPeriod(monthly: number, period: Period): number {
  if (period === 'weekly') {
    return Math.round((monthly * 12) / 52);
  }
  if (period === 'yearly') {
    return monthly * 12;
  }
  return monthly;
}

/** Turn a budget typed for the selected period back into a monthly budget. */
function monthlyFromPeriod(amount: number, period: Period): number {
  if (period === 'weekly') {
    return Math.round((amount * 52) / 12);
  }
  if (period === 'yearly') {
    return Math.round(amount / 12);
  }
  return amount;
}

export default function BudgetScreen() {
  const insets = useSafeAreaInsets();
  const { txs, settings, recurring, setBudget, setCurrency, setBalance } = useStore();
  const currency = getCurrency(settings.currency);
  const [period, setPeriod] = useState<Period>('monthly');

  const today = todayISO();
  const month = currentMonthKey();
  const year = today.slice(0, 4);
  const week = weekRange(today);
  const rangeStart =
    period === 'weekly' ? week.start : period === 'monthly' ? `${month}-01` : `${year}-01-01`;
  const rangeEnd =
    period === 'weekly'
      ? week.end
      : period === 'monthly'
        ? `${month}-${String(daysInMonth(month)).padStart(2, '0')}`
        : `${year}-12-31`;
  const periodFor =
    period === 'weekly' ? 'this week' : period === 'monthly' ? monthLabel(month) : year;
  const periodRangeLabel =
    period === 'weekly'
      ? shortDatesLabel([week.start, week.end])
      : period === 'monthly'
        ? monthLabel(month)
        : year;
  const daysLeft =
    period === 'weekly'
      ? daysLeftInWeek(today)
      : period === 'monthly'
        ? daysLeftInMonth(month)
        : daysLeftInYear(today);
  const periodBudget = budgetForPeriod(settings.budget, period);

  // A typed draft belongs to one saved value. When that value changes (for example
  // after Delete all data in Settings), the field shows the saved value again.
  const savedBudgetText = centsToInput(periodBudget);
  const budgetBase = `${period}|${savedBudgetText}`;
  const [budgetEdit, setBudgetEdit] = useState<DraftEdit>(null);
  const draft =
    budgetEdit && budgetEdit.base === budgetBase ? budgetEdit.value : savedBudgetText;
  const [savedBudget, setSavedBudget] = useState<number | null>(null);

  const balanceBase = `${settings.balanceDate}|${settings.openingBalance}`;
  const savedBalanceText = settings.balanceDate ? centsToInput(settings.openingBalance) : '';
  const [balanceEdit, setBalanceEdit] = useState<DraftEdit>(null);
  const balanceDraft =
    balanceEdit && balanceEdit.base === balanceBase ? balanceEdit.value : savedBalanceText;
  const [savedBalanceBase, setSavedBalanceBase] = useState<string | null>(null);

  const spent = useMemo(
    () =>
      txs
        .filter(
          (tx) => tx.type === 'expense' && tx.date >= rangeStart && tx.date <= rangeEnd
        )
        .reduce((sum, tx) => sum + tx.amount, 0),
    [txs, rangeStart, rangeEnd]
  );

  // Recurring payments still due in the selected period count as planned spending.
  const planned = useMemo(
    () => plannedBetween(recurring, rangeStart, rangeEnd),
    [recurring, rangeStart, rangeEnd]
  );

  const hasBudget = settings.budget > 0;
  const remaining = periodBudget - spent - planned.out;
  const perDay = remaining > 0 && daysLeft > 0 ? Math.round(remaining / daysLeft) : 0;
  const dirty = draft !== savedBudgetText;
  const saved = savedBudget === settings.budget && !dirty;
  const balanceDirty = balanceDraft !== savedBalanceText;
  const balanceSaved =
    savedBalanceBase === balanceBase && settings.balanceDate !== '' && !balanceDirty;

  const balanceInvalid =
    balanceDraft.trim().length > 0 && parseSignedAmount(balanceDraft) === null;
  const budgetInvalid = draft.trim().length > 0 && parseAmount(draft) === null;

  function saveBalance() {
    if (balanceDraft.trim() === '') {
      return;
    }
    const cents = parseSignedAmount(balanceDraft);
    if (cents === null) {
      return;
    }
    setBalance(cents);
    setBalanceEdit(null);
    setSavedBalanceBase(`${todayISO()}|${cents}`);
  }

  function saveBudget() {
    const cents = draft.trim() ? parseAmount(draft) : 0;
    if (draft.trim() && cents === null) {
      return;
    }
    const monthly = monthlyFromPeriod(cents ?? 0, period);
    setBudget(monthly);
    setBudgetEdit(null);
    setSavedBudget(monthly);
  }

  return (
    <SwipeableTab>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
      <Text style={text.h1}>Budget</Text>
      <Text style={styles.subtitle}>Your balance and your spending limit.</Text>

      <View style={styles.periodWrap}>
        <Segmented options={PERIODS} value={period} onChange={setPeriod} />
        <Text style={styles.periodLabel}>{periodRangeLabel}</Text>
      </View>

      <Card style={styles.card}>
        <Label>CURRENT BALANCE</Label>
        <View style={styles.inputRow}>
          <Text style={styles.symbol}>{currency.symbol}</Text>
          <TextInput
            value={balanceDraft}
            onChangeText={(value) => setBalanceEdit({ base: balanceBase, value })}
            placeholder="0.00"
            placeholderTextColor={colors.faint}
            keyboardType="numbers-and-punctuation"
            inputMode="decimal"
            style={styles.input}
            maxLength={14}
            accessibilityLabel="Current balance"
          />
        </View>
        {balanceInvalid ? (
          <Text style={styles.error}>Enter a valid balance, for example 2450.80 or -120.</Text>
        ) : (
          <Text style={styles.hint}>
            {balanceSaved
              ? 'Balance saved.'
              : 'Open your bank app and copy the balance you see. Entries you add after saving change it.'}
            {settings.balanceDate
              ? ` Last set ${settings.balanceDate === todayISO() ? 'today' : dayLabel(settings.balanceDate)}.`
              : ''}
          </Text>
        )}
        <Button
          label={settings.balanceDate ? 'Update balance' : 'Save balance'}
          onPress={saveBalance}
          disabled={balanceInvalid || balanceDraft.trim() === ''}
        />
      </Card>

      <Card style={styles.card}>
        <Label>{PERIOD_BUDGET_LABEL[period]}</Label>
        <View style={styles.inputRow}>
          <Text style={styles.symbol}>{currency.symbol}</Text>
          <TextInput
            value={draft}
            onChangeText={(value) => setBudgetEdit({ base: budgetBase, value })}
            placeholder="0.00"
            placeholderTextColor={colors.faint}
            keyboardType="decimal-pad"
            inputMode="decimal"
            style={styles.input}
            maxLength={12}
            accessibilityLabel={`${period} budget amount`}
          />
        </View>
        {budgetInvalid ? (
          <Text style={styles.error}>Enter a valid amount, for example 500.</Text>
        ) : (
          <Text style={styles.hint}>
            {saved
              ? 'Budget saved.'
              : 'Leave empty or 0 to turn the budget off. Weekly and yearly amounts scale from your monthly budget.'}
          </Text>
        )}
        <Button
          label="Save budget"
          onPress={saveBudget}
          disabled={budgetInvalid || (!dirty && hasBudget)}
        />
      </Card>

      <View style={styles.card}>
        <Card style={styles.plannedCard}>
          <View style={styles.plannedHeader}>
            <Label>PLANNED RECURRING</Label>
            <Pressable onPress={() => router.push('/recurring')} hitSlop={8}>
              <Text style={styles.linkText}>Manage</Text>
            </Pressable>
          </View>
          {recurring.length === 0 ? (
            <>
              <Text style={styles.hint}>
                No recurring payments yet. Add one here, or tick Recurring when you add an entry.
              </Text>
              <Button
                label="Add recurring payment"
                variant="ghost"
                onPress={() => router.push('/recurring-form')}
              />
            </>
          ) : planned.occurrences.length === 0 ? (
            <Text style={styles.hint}>
              No recurring payments are planned for {periodFor}.
            </Text>
          ) : (
            <>
              <Text style={styles.hint}>
                Planned for {periodFor}:{' '}
                <Text style={[text.pixel, text.debit]}>
                  {formatMoney(planned.out, currency.code)}
                </Text>{' '}
                out
                {planned.in > 0 ? (
                  <Text>
                    {' · '}
                    <Text style={[text.pixel, text.credit]}>
                      {formatMoney(planned.in, currency.code)}
                    </Text>{' '}
                    in
                  </Text>
                ) : null}
                . This is taken off your budget below.
              </Text>
              {planned.occurrences.map(({ item, date }, index) => {
                const category = getCategory(item.categoryId);
                const income = item.type === 'income';
                return (
                  <Pressable
                    key={`${item.id}-${date}`}
                    onPress={() =>
                      router.push({ pathname: '/recurring-form', params: { id: item.id } })
                    }
                    style={({ pressed }) => [
                      styles.planRow,
                      index > 0 && styles.planBorder,
                      pressed && { opacity: 0.6 },
                    ]}
                    accessibilityRole="button"
                  >
                    <View style={[styles.planBadge, { backgroundColor: `${category.color}22` }]}>
                      <Text style={styles.planEmoji}>{category.emoji}</Text>
                    </View>
                    <View style={styles.planInfo}>
                      <Text style={styles.planName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={styles.planMeta} numberOfLines={1}>
                        {frequencyLabel(item.frequency)} · {shortDatesLabel([date])}
                      </Text>
                    </View>
                    <Text
                      style={[styles.planAmount, income && { color: colors.credit }]}
                      numberOfLines={1}
                    >
                      {income ? '+' : '-'}
                      {formatMoney(item.amount, currency.code)}
                    </Text>
                  </Pressable>
                );
              })}
            </>
          )}
        </Card>
      </View>

      <Card style={styles.card}>
        <Label>TODAY</Label>
        {hasBudget ? (
          <>
            <Text style={styles.allowance}>
              {formatMoney(perDay, currency.code)}
              <Text style={styles.perDay}> / day</Text>
            </Text>
            <ProgressBar
              progress={periodBudget > 0 ? (spent + planned.out) / periodBudget : 0}
              color={remaining < 0 ? colors.danger : colors.accent}
            />
            <Text style={styles.hint}>
              <Text style={[text.pixel, text.debit]}>
                {formatMoney(spent, currency.code)}
              </Text>{' '}
              spent
              {planned.out > 0 ? (
                <Text>
                  {' '}+{' '}
                  <Text style={[text.pixel, text.debit]}>
                    {formatMoney(planned.out, currency.code)}
                  </Text>{' '}
                  planned
                </Text>
              ) : null}{' '}
              of{' '}
              <Text style={text.pixel}>{formatMoney(periodBudget, currency.code)}</Text> for{' '}
              {periodFor}.
              {remaining < 0 ? (
                <Text>
                  {' '}You are{' '}
                  <Text style={[text.pixel, text.debit]}>
                    {formatMoney(Math.abs(remaining), currency.code)}
                  </Text>{' '}
                  over for {periodFor}.
                </Text>
              ) : (
                ` ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left.`
              )}
            </Text>
            {perDay === 0 && remaining > 0 ? (
              <Text style={styles.hint}>No days are left in this period, so there is no daily rate.</Text>
            ) : null}
          </>
        ) : (
          <Text style={styles.hint}>
            Set a budget to see how much you can spend each day.
          </Text>
        )}
      </Card>

      <Card style={styles.card}>
        <Label>CURRENCY</Label>
        <Text style={styles.hint}>Changes the symbol on every amount.</Text>
        <View style={styles.currencies}>
          {CURRENCIES.map((item) => {
            const active = item.code === settings.currency;
            return (
              <Pressable
                key={item.code}
                onPress={() => setCurrency(item.code)}
                style={[styles.currency, active && styles.currencyActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.currencyCode, active && styles.currencyCodeActive]}>
                  {item.code}
                </Text>
                <Text style={[styles.currencySymbol, active && styles.currencyCodeActive]}>
                  {item.symbol}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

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
  subtitle: {
    ...text.small,
    marginTop: 8,
    marginLeft: 2,
  },
  periodWrap: {
    marginTop: 14,
    gap: 8,
  },
  periodLabel: {
    ...text.small,
    fontSize: 12,
    marginLeft: 2,
  },
  card: {
    marginTop: 16,
    gap: 10,
  },
  plannedCard: {
    gap: 10,
  },
  plannedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  linkText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '600',
  },
  planRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  planBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  planBadge: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  planEmoji: {
    fontSize: 16,
  },
  planInfo: {
    flex: 1,
    gap: 2,
  },
  planName: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  planMeta: {
    color: colors.faint,
    fontSize: 11,
  },
  planAmount: {
    color: colors.debit,
    fontSize: 14,
    fontWeight: '600',
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.cardAlt,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  symbol: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.dim,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 26,
    fontWeight: '700',
    fontFamily: fonts.pixel,
    paddingVertical: 4,
    fontVariant: ['tabular-nums'],
  },
  hint: {
    color: colors.dim,
    fontSize: 12,
    lineHeight: 18,
  },
  error: {
    color: colors.danger,
    fontSize: 12,
    lineHeight: 18,
  },
  allowance: {
    fontSize: 30,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: 0,
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  },
  perDay: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.dim,
    letterSpacing: 0,
  },
  currencies: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  currency: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
    borderRadius: radius.sm,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  currencyActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  currencyCode: {
    color: colors.dim,
    fontSize: 12,
    fontWeight: '700',
  },
  currencySymbol: {
    color: colors.faint,
    fontSize: 12,
  },
  currencyCodeActive: {
    color: colors.accent,
  },
  footerSpace: {
    height: 12,
  },
});
