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
import { Button, Card, Label, ProgressBar } from '../../components/ui';
import {
  currentMonthKey,
  dayLabel,
  daysLeftInMonth,
  monthKeyOf,
  monthLabel,
  todayISO,
} from '../../lib/dates';
import {
  CURRENCIES,
  centsToInput,
  formatMoney,
  getCurrency,
  parseAmount,
  parseSignedAmount,
} from '../../lib/money';
import { useStore } from '../../lib/store';
import { colors, fonts, radius, text } from '../../theme';

type DraftEdit = { base: string; value: string } | null;

export default function BudgetScreen() {
  const insets = useSafeAreaInsets();
  const { txs, settings, setBudget, setCurrency, setBalance } = useStore();
  const currency = getCurrency(settings.currency);

  // A typed draft belongs to one saved value. When that value changes (for example
  // after Delete all data in Settings), the field shows the saved value again.
  const savedBudgetText = centsToInput(settings.budget);
  const [budgetEdit, setBudgetEdit] = useState<DraftEdit>(null);
  const draft =
    budgetEdit && budgetEdit.base === savedBudgetText ? budgetEdit.value : savedBudgetText;
  const [savedBudget, setSavedBudget] = useState<number | null>(null);

  const balanceBase = `${settings.balanceDate}|${settings.openingBalance}`;
  const savedBalanceText = settings.balanceDate ? centsToInput(settings.openingBalance) : '';
  const [balanceEdit, setBalanceEdit] = useState<DraftEdit>(null);
  const balanceDraft =
    balanceEdit && balanceEdit.base === balanceBase ? balanceEdit.value : savedBalanceText;
  const [savedBalanceBase, setSavedBalanceBase] = useState<string | null>(null);

  const month = currentMonthKey();
  const spent = useMemo(
    () =>
      txs
        .filter((tx) => tx.type === 'expense' && monthKeyOf(tx.date) === month)
        .reduce((sum, tx) => sum + tx.amount, 0),
    [txs, month]
  );

  const hasBudget = settings.budget > 0;
  const remaining = settings.budget - spent;
  const daysLeft = daysLeftInMonth(month);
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
    setBudget(cents ?? 0);
    setBudgetEdit(null);
    setSavedBudget(cents ?? 0);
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
      <Text style={styles.subtitle}>Your balance and your monthly limit.</Text>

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
        <Label>MONTHLY BUDGET</Label>
        <View style={styles.inputRow}>
          <Text style={styles.symbol}>{currency.symbol}</Text>
          <TextInput
            value={draft}
            onChangeText={(value) => setBudgetEdit({ base: savedBudgetText, value })}
            placeholder="0.00"
            placeholderTextColor={colors.faint}
            keyboardType="decimal-pad"
            inputMode="decimal"
            style={styles.input}
            maxLength={12}
            accessibilityLabel="Monthly budget amount"
          />
        </View>
        {budgetInvalid ? (
          <Text style={styles.error}>Enter a valid amount, for example 500.</Text>
        ) : (
          <Text style={styles.hint}>
            {saved
              ? 'Budget saved.'
              : 'Leave empty or 0 to turn the budget off.'}
          </Text>
        )}
        <Button
          label="Save budget"
          onPress={saveBudget}
          disabled={budgetInvalid || (!dirty && hasBudget)}
        />
      </Card>

      <Card style={styles.card}>
        <Label>TODAY</Label>
        {hasBudget ? (
          <>
            <Text style={styles.allowance}>
              {formatMoney(perDay, currency.code)}
              <Text style={styles.perDay}> / day</Text>
            </Text>
            <ProgressBar
              progress={settings.budget > 0 ? spent / settings.budget : 0}
              color={remaining < 0 ? colors.danger : colors.accent}
            />
            <Text style={styles.hint}>
              <Text style={[text.pixel, text.debit]}>
                {formatMoney(spent, currency.code)}
              </Text>{' '}
              spent of{' '}
              <Text style={text.pixel}>{formatMoney(settings.budget, currency.code)}</Text> in{' '}
              {monthLabel(month)}.
              {remaining < 0 ? (
                <Text>
                  {' '}You are{' '}
                  <Text style={[text.pixel, text.debit]}>
                    {formatMoney(Math.abs(remaining), currency.code)}
                  </Text>{' '}
                  over.
                </Text>
              ) : (
                ` ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left.`
              )}
            </Text>
            {perDay === 0 && remaining > 0 ? (
              <Text style={styles.hint}>The month is over, so there is no daily rate.</Text>
            ) : null}
          </>
        ) : (
          <Text style={styles.hint}>
            Set a monthly budget to see how much you can spend each day.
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
  card: {
    marginTop: 16,
    gap: 10,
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
