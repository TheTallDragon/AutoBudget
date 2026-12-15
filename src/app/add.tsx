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
import { dayLabel, dayNumber, recentDays, todayISO, weekdayShort } from '../lib/dates';
import { centsToInput, formatMoney, getCurrency, parseAmount } from '../lib/money';
import { useStore } from '../lib/store';
import type { TxType } from '../lib/types';
import { colors, fonts, radius, text } from '../theme';

const TYPES: { value: TxType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
];

export default function AddScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string }>();
  const { txs, settings, addTx, updateTx, deleteTx } = useStore();
  const currency = getCurrency(settings.currency);

  const editing = useMemo(
    () => (params.id ? txs.find((tx) => tx.id === params.id) : undefined),
    [params.id, txs]
  );

  const initialType: TxType = editing?.type ?? 'expense';
  const [type, setType] = useState<TxType>(initialType);
  const [amount, setAmount] = useState(editing ? centsToInput(editing.amount) : '');
  const [categoryId, setCategoryId] = useState(
    editing?.categoryId ?? categoriesFor(initialType)[0]?.id ?? 'other-expense'
  );
  const [note, setNote] = useState(editing?.note ?? '');
  const [date, setDate] = useState(editing?.date ?? todayISO());
  const [confirmDelete, setConfirmDelete] = useState(false);

  const categories = categoriesFor(type);
  const cents = parseAmount(amount);
  const canSave = cents !== null && categoryId.length > 0;
  const tone = type === 'income' ? text.credit : text.debit;

  const days = useMemo(() => {
    const list = recentDays(14);
    if (editing && !list.includes(editing.date)) {
      list.push(editing.date);
    }
    return list;
  }, [editing]);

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
    const payload = { type, amount: cents, categoryId, note: note.trim(), date };
    if (editing) {
      updateTx(editing.id, payload);
    } else {
      addTx(payload);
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
        <Text style={styles.title}>{editing ? 'Edit entry' : 'New entry'}</Text>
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
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Segmented options={TYPES} value={type} onChange={pickType} />

        <View style={styles.amountBox}>
          <Text style={[styles.currencySymbol, tone]}>{currency.symbol}</Text>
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
          <Text style={styles.error}>Enter a number above zero, like 12.50.</Text>
        ) : (
          <Text style={styles.amountHint}>
            {type === 'expense' ? 'Money you paid out' : 'Money you received'}
          </Text>
        )}

        <View style={styles.section}>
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

        <View style={styles.section}>
          <Label>DATE</Label>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.days}
          >
            {days.map((day) => {
              const active = day === date;
              return (
                <Pressable
                  key={day}
                  onPress={() => setDate(day)}
                  style={[styles.day, active && styles.dayActive]}
                  accessibilityRole="button"
                  accessibilityLabel={dayLabel(day)}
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
          </ScrollView>
        </View>

        <View style={styles.section}>
          <Label>NOTE</Label>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="What was it for? (optional)"
            placeholderTextColor={colors.faint}
            style={styles.noteInput}
            maxLength={80}
            accessibilityLabel="Note"
          />
        </View>

        {editing ? (
          <View style={styles.deleteBox}>
            <Button
              label={confirmDelete ? 'Tap again to delete' : `Delete ${formatMoney(editing.amount, currency.code)} entry`}
              variant="danger"
              onPress={() => {
                if (confirmDelete) {
                  deleteTx(editing.id);
                  router.back();
                } else {
                  setConfirmDelete(true);
                }
              }}
            />
            {confirmDelete ? (
              <Pressable onPress={() => setConfirmDelete(false)} accessibilityRole="button">
                <Text style={styles.keep}>Keep entry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.footerText}>Saved on this device only.</Text>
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
    paddingBottom: 32,
  },
  amountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 26,
  },
  currencySymbol: {
    fontSize: 30,
    fontWeight: '700',
    color: colors.dim,
  },
  amountInput: {
    fontSize: 52,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: 0,
    fontFamily: fonts.pixel,
    minWidth: 90,
    maxWidth: 280,
    textAlign: 'center',
    padding: 0,
    fontVariant: ['tabular-nums'],
  },
  amountHint: {
    color: colors.faint,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 6,
  },
  error: {
    color: colors.danger,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 6,
  },
  section: {
    marginTop: 26,
    gap: 10,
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
  noteInput: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: colors.text,
    fontSize: 15,
  },
  deleteBox: {
    marginTop: 28,
    gap: 8,
  },
  keep: {
    color: colors.dim,
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 4,
  },
  footerText: {
    ...text.small,
    fontSize: 11,
    color: colors.faint,
    textAlign: 'center',
    marginTop: 22,
  },
});
