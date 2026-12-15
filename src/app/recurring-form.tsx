import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Label, Segmented } from '../components/ui';
import { categoriesFor } from '../lib/categories';
import { dayNumber, todayISO, upcomingDays, weekdayShort } from '../lib/dates';
import { centsToInput, formatMoney, getCurrency, parseAmount } from '../lib/money';
import { useStore } from '../lib/store';
import type { Frequency, TxType } from '../lib/types';
import { colors, fonts, radius, text } from '../theme';

const TYPES: { value: TxType; label: string }[] = [
  { value: 'expense', label: 'Bill' },
  { value: 'income', label: 'Money in' },
];

const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Biweekly' },
  { value: 'yearly', label: 'Yearly' },
];

const EVERY: Record<Frequency, string> = {
  weekly: 'Every 7 days',
  biweekly: 'Every 2 weeks',
  monthly: 'Every month',
  yearly: 'Every year',
};

export default function RecurringFormScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string }>();
  const {
    recurring,
    settings,
    addRecurring,
    updateRecurring,
    deleteRecurring,
  } = useStore();
  const currency = getCurrency(settings.currency);

  const editing = useMemo(
    () => (params.id ? recurring.find((item) => item.id === params.id) : undefined),
    [params.id, recurring]
  );

  const initialType: TxType = editing?.type ?? 'expense';
  const [name, setName] = useState(editing?.name ?? '');
  const [amount, setAmount] = useState(editing ? centsToInput(editing.amount) : '');
  const [type, setType] = useState<TxType>(initialType);
  const [categoryId, setCategoryId] = useState(
    editing?.categoryId ?? categoriesFor(initialType)[0]?.id ?? 'other-expense'
  );
  const [frequency, setFrequency] = useState<Frequency>(editing?.frequency ?? 'monthly');
  const [nextDate, setNextDate] = useState(editing?.nextDate ?? todayISO());
  const [confirmDelete, setConfirmDelete] = useState(false);

  const cents = parseAmount(amount);
  const canSave = cents !== null && name.trim().length > 0;
  const tone = type === 'income' ? text.credit : text.debit;
  const categories = categoriesFor(type);
  const days = useMemo(() => upcomingDays(frequency === 'yearly' ? 366 : 31), [frequency]);

  function pickType(next: TxType) {
    setType(next);
    if (!categoriesFor(next).some((category) => category.id === categoryId)) {
      setCategoryId(categoriesFor(next)[0]?.id ?? 'other-expense');
    }
  }

  function save() {
    if (cents === null) {
      return;
    }
    const payload = {
      name: name.trim(),
      amount: cents,
      type,
      categoryId,
      frequency,
      nextDate,
      note: name.trim(),
    };
    if (editing) {
      updateRecurring(editing.id, payload);
    } else {
      addRecurring(payload);
    }
    router.back();
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button">
          <Text style={styles.cancel}>Cancel</Text>
        </Pressable>
        <Text style={styles.title}>{editing ? 'Edit payment' : 'New payment'}</Text>
        <Pressable
          onPress={save}
          disabled={!canSave}
          style={[styles.saveButton, !canSave && { opacity: 0.35 }]}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSave }}
        >
          <Text style={styles.saveLabel}>Save</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Segmented options={TYPES} value={type} onChange={pickType} />

        <View style={styles.field}>
          <Label>NAME</Label>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Rent, phone, salary…"
            placeholderTextColor={colors.faint}
            style={styles.input}
            maxLength={40}
            accessibilityLabel="Name"
          />
        </View>

        <View style={styles.field}>
          <Label>AMOUNT</Label>
          <View style={styles.amountRow}>
            <Text style={[styles.symbol, tone]}>{currency.symbol}</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="0.00"
              placeholderTextColor={colors.faint}
              keyboardType="decimal-pad"
              inputMode="decimal"
              style={[styles.amountInput, tone]}
              maxLength={12}
              accessibilityLabel="Amount"
            />
          </View>
          {amount.length > 0 && cents === null ? (
            <Text style={styles.error}>Enter an amount above zero.</Text>
          ) : null}
        </View>

        <View style={styles.field}>
          <Label>CATEGORY</Label>
          <View style={styles.categories}>
            {categories.map((category) => {
              const active = category.id === categoryId;
              return (
                <Pressable
                  key={category.id}
                  onPress={() => setCategoryId(category.id)}
                  style={[
                    styles.category,
                    active && {
                      borderColor: category.color,
                      backgroundColor: `${category.color}22`,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={styles.categoryEmoji}>{category.emoji}</Text>
                  <Text
                    style={[styles.categoryName, active && { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {category.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.field}>
          <Label>HOW OFTEN</Label>
          <Segmented options={FREQUENCIES} value={frequency} onChange={setFrequency} />
        </View>

        <View style={styles.field}>
          <Label>NEXT DUE</Label>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.days}>
              {days.map((day) => {
                const active = day === nextDate;
                return (
                  <Pressable
                    key={day}
                    onPress={() => setNextDate(day)}
                    style={[styles.day, active && styles.dayActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.dayWeek, active && styles.dayTextActive]}>
                      {day === todayISO() ? 'Today' : weekdayShort(day)}
                    </Text>
                    <Text style={[styles.dayNumber, active && styles.dayTextActive]}>
                      {dayNumber(day)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
          <Text style={styles.hint}>
            {EVERY[frequency]} from this day. Amount:{' '}
            {cents ? (
              <Text style={[text.pixel, tone]}>{formatMoney(cents, currency.code)}</Text>
            ) : (
              '—'
            )}
            . The app logs it on each due day.
          </Text>
        </View>

        {editing ? (
          <View style={styles.deleteBox}>
            <Button
              label={confirmDelete ? 'Tap again to delete' : 'Delete this payment'}
              variant="danger"
              onPress={() => {
                if (confirmDelete) {
                  deleteRecurring(editing.id);
                  router.back();
                } else {
                  setConfirmDelete(true);
                }
              }}
            />
            {confirmDelete ? (
              <Pressable onPress={() => setConfirmDelete(false)} accessibilityRole="button">
                <Text style={styles.keep}>Keep payment</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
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
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  cancel: {
    color: colors.dim,
    fontSize: 15,
  },
  title: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  saveButton: {
    backgroundColor: colors.accent,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  saveLabel: {
    color: colors.accentInk,
    fontSize: 14,
    fontWeight: '700',
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 18,
    gap: 20,
  },
  field: {
    gap: 9,
  },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 13,
    color: colors.text,
    fontSize: 15,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    gap: 8,
  },
  symbol: {
    color: colors.dim,
    fontSize: 20,
    fontWeight: '700',
  },
  amountInput: {
    flex: 1,
    color: colors.text,
    fontSize: 24,
    fontWeight: '700',
    fontFamily: fonts.pixel,
    paddingVertical: 12,
    fontVariant: ['tabular-nums'],
  },
  error: {
    color: colors.danger,
    fontSize: 12,
  },
  hint: {
    color: colors.faint,
    fontSize: 11,
    lineHeight: 16,
  },
  categories: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  category: {
    width: '23%',
    flexGrow: 1,
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  categoryEmoji: {
    fontSize: 18,
  },
  categoryName: {
    color: colors.dim,
    fontSize: 11,
    fontWeight: '600',
  },
  days: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  day: {
    width: 48,
    height: 58,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  dayActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  dayWeek: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.faint,
  },
  dayNumber: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    fontFamily: fonts.pixel,
  },
  dayTextActive: {
    color: colors.accentInk,
  },
  deleteBox: {
    gap: 8,
    marginTop: 4,
  },
  keep: {
    color: colors.dim,
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 4,
  },
});
