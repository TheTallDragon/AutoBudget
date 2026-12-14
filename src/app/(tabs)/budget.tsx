import { useMemo, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
import {
  RELEASES_URL,
  checkForUpdate,
  currentVersion,
  downloadApk,
  openInstaller,
} from '../../lib/update';
import { colors, radius, text } from '../../theme';

export default function BudgetScreen() {
  const insets = useSafeAreaInsets();
  const { txs, settings, setBudget, setCurrency, setBalance, resetAll } = useStore();
  const currency = getCurrency(settings.currency);
  const [draft, setDraft] = useState(centsToInput(settings.budget));
  const [saved, setSaved] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [balanceDraft, setBalanceDraft] = useState(
    settings.balanceDate ? centsToInput(settings.openingBalance) : ''
  );
  const [balanceSaved, setBalanceSaved] = useState(false);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateNote, setUpdateNote] = useState('');
  const [updateTone, setUpdateTone] = useState<'info' | 'error' | 'good'>('info');
  const version = currentVersion();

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
  const dirty = draft !== centsToInput(settings.budget);

  const balanceInvalid =
    balanceDraft.trim().length > 0 && parseSignedAmount(balanceDraft) === null;

  function saveBalance() {
    if (balanceDraft.trim() === '') {
      return;
    }
    const cents = parseSignedAmount(balanceDraft);
    if (cents === null) {
      return;
    }
    setBalance(cents);
    setBalanceDraft(centsToInput(cents));
    setBalanceSaved(true);
  }

  function saveBudget() {
    const cents = draft.trim() ? parseAmount(draft) : 0;
    if (draft.trim() && cents === null) {
      return;
    }
    setBudget(cents ?? 0);
    setDraft(cents ? centsToInput(cents) : '');
    setSaved(true);
  }

  const budgetInvalid = draft.trim().length > 0 && parseAmount(draft) === null;

  async function runUpdate() {
    if (updateBusy) {
      return;
    }
    setUpdateTone('info');
    if (Platform.OS === 'ios') {
      setUpdateNote(
        'iPhones cannot install apps from GitHub. Opening the releases page in your browser.'
      );
      try {
        await Linking.openURL(RELEASES_URL);
      } catch {
        // The note above still tells the user where to look.
      }
      return;
    }
    if (Platform.OS !== 'android') {
      setUpdateNote('Updates from GitHub work in the Android app.');
      return;
    }
    setUpdateBusy(true);
    try {
      setUpdateNote('Checking GitHub for the newest version...');
      const info = await checkForUpdate();
      if (info.status === 'none') {
        setUpdateTone('error');
        setUpdateNote('No release was found on GitHub. Check your internet connection and try again.');
        return;
      }
      if (info.status === 'current') {
        setUpdateTone('good');
        setUpdateNote(`You already have the newest version (${version}).`);
        return;
      }
      setUpdateNote(`Version ${info.version} is ready. Downloading...`);
      const file = await downloadApk(info.apkUrl, (fraction) => {
        setUpdateNote(`Downloading version ${info.version}... ${Math.round(fraction * 100)}%`);
      });
      setUpdateNote('Opening the Android installer...');
      await openInstaller(file);
      setUpdateTone('good');
      setUpdateNote('Follow the steps on the screen to finish the update. Your data stays on the phone.');
    } catch (error) {
      setUpdateTone('error');
      setUpdateNote(
        `Update failed: ${error instanceof Error && error.message ? error.message : 'Try again.'}`
      );
    } finally {
      setUpdateBusy(false);
    }
  }

  return (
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
            onChangeText={(value) => {
              setBalanceDraft(value);
              setBalanceSaved(false);
            }}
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
            onChangeText={(value) => {
              setDraft(value);
              setSaved(false);
            }}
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
            {saved && !dirty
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
              {formatMoney(spent, currency.code)} spent of{' '}
              {formatMoney(settings.budget, currency.code)} in {monthLabel(month)}.
              {remaining < 0
                ? ` You are ${formatMoney(Math.abs(remaining), currency.code)} over.`
                : ` ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left.`}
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

      <Card style={styles.card}>
        <Label>APP UPDATE</Label>
        <Text style={styles.hint}>
          Installed version {version}. The button checks GitHub for a newer version and
          downloads it.
        </Text>
        {updateNote ? (
          <Text
            style={[
              styles.hint,
              updateTone === 'error' && styles.error,
              updateTone === 'good' && styles.good,
            ]}
          >
            {updateNote}
          </Text>
        ) : null}
        <Button
          label={updateBusy ? 'Please wait...' : 'Check for updates'}
          onPress={runUpdate}
          disabled={updateBusy}
        />
      </Card>

      <Card style={styles.card}>
        <Label>START OVER</Label>
        <Text style={styles.hint}>
          Removes every entry, the budget and the currency choice from this device. This
          cannot be undone.
        </Text>
        <Button
          label={confirmReset ? 'Tap again to delete everything' : 'Delete all data'}
          variant="danger"
          onPress={() => {
            if (confirmReset) {
              resetAll();
              setConfirmReset(false);
              setSaved(false);
              setDraft('');
              setBalanceDraft('');
              setBalanceSaved(false);
            } else {
              setConfirmReset(true);
            }
          }}
        />
        {confirmReset ? (
          <Pressable onPress={() => setConfirmReset(false)} accessibilityRole="button">
            <Text style={styles.cancel}>Keep my data</Text>
          </Pressable>
        ) : null}
      </Card>

      <Text style={styles.storage}>Your data stays on this device.</Text>
      <View style={styles.footerSpace} />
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
  good: {
    color: colors.accent,
  },
  allowance: {
    fontSize: 30,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -1,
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
  cancel: {
    color: colors.dim,
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 4,
  },
  storage: {
    color: colors.faint,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 18,
  },
  footerSpace: {
    height: 12,
  },
});
