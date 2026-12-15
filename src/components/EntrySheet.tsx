import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { usePathname, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { categoriesFor, getCategory } from '../lib/categories';
import { dayLabel, dayNumber, recentDays, todayISO, weekdayShort } from '../lib/dates';
import {
  EntrySheetContext,
  type EntrySheetRequest,
  type EntrySheetValue,
} from '../lib/entry-sheet';
import { centsToInput, formatMoney, getCurrency, parseAmount } from '../lib/money';
import { firstDueAfter, FREQUENCIES } from '../lib/recurring';
import { useStore } from '../lib/store';
import type { Frequency, TxType } from '../lib/types';
import { colors, fonts, radius, text } from '../theme';
import { Button, Label, Segmented } from './ui';

const TYPES: { value: TxType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
];

/** Gap between the bottom of the Home balance card and the top of the sheet. */
const SHEET_GAP = 10;
const OPEN_MS = 280;
const CLOSE_MS = 220;

export function EntrySheetProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<EntrySheetRequest | null>(null);
  const [openKey, setOpenKey] = useState(0);
  const [balanceBottom, setBalanceBottom] = useState<number | null>(null);
  const pathname = usePathname();

  // The sheet sits under the balance, so open it over Home from any tab.
  const goHome = useCallback(() => {
    if (pathname !== '/') {
      router.navigate('/');
    }
  }, [pathname]);

  const openAdd = useCallback(() => {
    goHome();
    setRequest({ mode: 'add' });
    setOpenKey((key) => key + 1);
  }, [goHome]);

  const openEdit = useCallback(
    (id: string) => {
      goHome();
      setRequest({ mode: 'edit', id });
      setOpenKey((key) => key + 1);
    },
    [goHome]
  );

  const closeSheet = useCallback(() => setRequest(null), []);

  const updateBalanceBottom = useCallback((bottom: number) => {
    setBalanceBottom((current) => (current === bottom ? current : bottom));
  }, []);

  const value = useMemo<EntrySheetValue>(
    () => ({
      sheet: request,
      openAdd,
      openEdit,
      closeSheet,
      setBalanceBottom: updateBalanceBottom,
    }),
    [request, openAdd, openEdit, closeSheet, updateBalanceBottom]
  );

  const open = request !== null;

  return (
    <EntrySheetContext.Provider value={value}>
      <View style={styles.root}>
        <View
          style={styles.screens}
          aria-hidden={open}
          accessibilityElementsHidden={open}
          importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}
        >
          {children}
        </View>
        <EntrySheetOverlay
          request={request}
          openKey={openKey}
          sheetTop={balanceBottom === null ? null : balanceBottom + SHEET_GAP}
          onClose={closeSheet}
        />
      </View>
    </EntrySheetContext.Provider>
  );
}

function EntrySheetOverlay({
  request,
  openKey,
  sheetTop,
  onClose,
}: {
  request: EntrySheetRequest | null;
  openKey: number;
  sheetTop: number | null;
  onClose: () => void;
}) {
  const { height } = useWindowDimensions();
  const [content, setContent] = useState<{ request: EntrySheetRequest; key: number } | null>(
    null
  );
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);
  const [progress] = useState(() => new Animated.Value(0));
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const closingRef = useRef(false);
  const openedKeyRef = useRef<number | null>(null);

  useEffect(() => {
    if (request && sheetTop !== null) {
      if (openedKeyRef.current === openKey) {
        return;
      }
      openedKeyRef.current = openKey;
      closingRef.current = false;
      animationRef.current?.stop();
      setContent({ request, key: openKey });
      progress.setValue(0);
      const animation = Animated.timing(progress, {
        toValue: 1,
        duration: OPEN_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      });
      animationRef.current = animation;
      animation.start();
      return;
    }
    if (!request && content && !closingRef.current) {
      closingRef.current = true;
      animationRef.current?.stop();
      const animation = Animated.timing(progress, {
        toValue: 0,
        duration: CLOSE_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      });
      animationRef.current = animation;
      animation.start(({ finished }) => {
        if (!finished) {
          return;
        }
        openedKeyRef.current = null;
        closingRef.current = false;
        setContent(null);
      });
    }
  }, [request, openKey, sheetTop, content, progress]);

  useEffect(
    () => () => {
      animationRef.current?.stop();
    },
    []
  );

  // The Android back button closes the sheet.
  useEffect(() => {
    if (!content || Platform.OS !== 'android') {
      return;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!closingRef.current) {
        onClose();
      }
      return true;
    });
    return () => subscription.remove();
  }, [content, onClose]);

  // Escape closes the sheet on web.
  useEffect(() => {
    if (!content || Platform.OS !== 'web') {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closingRef.current) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [content, onClose]);

  if (!content || sheetTop === null) {
    return null;
  }

  const travel = sheetHeight ?? height;
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [travel, 0],
  });

  return (
    <View style={styles.overlay} pointerEvents={request ? 'auto' : 'none'}>
      <Animated.View
        testID="entry-sheet"
        role="dialog"
        aria-modal
        aria-label={content.request.mode === 'edit' ? 'Edit entry' : 'New entry'}
        accessibilityViewIsModal
        onLayout={(event) => setSheetHeight(event.nativeEvent.layout.height)}
        style={[styles.sheet, { top: sheetTop, transform: [{ translateY }] }]}
      >
        <EntryForm
          key={content.key}
          request={content.request}
          onClose={onClose}
        />
      </Animated.View>
    </View>
  );
}

function EntryForm({
  request,
  onClose,
}: {
  request: EntrySheetRequest;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { txs, settings, addTx, updateTx, deleteTx, addRecurring } = useStore();
  const currency = getCurrency(settings.currency);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const finishedRef = useRef(false);
  const noteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isEdit = request.mode === 'edit';
  const editing = useMemo(
    () => (request.mode === 'edit' ? txs.find((tx) => tx.id === request.id) : undefined),
    [request, txs]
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
  const [makeRecurring, setMakeRecurring] = useState(false);
  const [frequency, setFrequency] = useState<Frequency>('monthly');

  useEffect(
    () => () => {
      if (noteTimerRef.current) {
        clearTimeout(noteTimerRef.current);
      }
    },
    []
  );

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

  function close() {
    if (finishedRef.current) {
      return;
    }
    finishedRef.current = true;
    if (noteTimerRef.current) {
      clearTimeout(noteTimerRef.current);
    }
    Keyboard.dismiss();
    onClose();
  }

  function save() {
    if (cents === null || finishedRef.current) {
      return;
    }
    const payload = { type, amount: cents, categoryId, note: note.trim(), date };
    if (isEdit) {
      if (editing) {
        updateTx(editing.id, payload);
      }
    } else {
      addTx(payload);
      if (makeRecurring) {
        const name = payload.note || getCategory(payload.categoryId).name;
        addRecurring({
          name,
          amount: payload.amount,
          type: payload.type,
          categoryId: payload.categoryId,
          frequency,
          nextDate: firstDueAfter(payload.date, frequency, todayISO()),
          note: name,
        });
      }
    }
    close();
  }

  function remove() {
    if (!editing || finishedRef.current) {
      return;
    }
    deleteTx(editing.id);
    close();
  }

  function revealNote() {
    if (noteTimerRef.current) {
      clearTimeout(noteTimerRef.current);
    }
    noteTimerRef.current = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 250);
  }

  return (
    <KeyboardAvoidingView style={styles.sheetInner} behavior="padding">
      <View style={styles.handle} />
      <View style={styles.header}>
        <Pressable onPress={close} hitSlop={8} accessibilityRole="button">
          <Text style={styles.cancel}>Cancel</Text>
        </Pressable>
        <Text style={styles.title}>{isEdit ? 'Edit entry' : 'New entry'}</Text>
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
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Segmented options={TYPES} value={type} onChange={pickType} />

        <View style={styles.amountBox}>
          <Text style={[styles.currencySymbol, tone]}>{currency.symbol}</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            onFocus={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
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
            onFocus={revealNote}
            placeholder="What was it for? (optional)"
            placeholderTextColor={colors.faint}
            style={styles.noteInput}
            maxLength={80}
            accessibilityLabel="Note"
          />
        </View>

        {!isEdit ? (
          <View style={styles.section}>
            <Label>RECURRING</Label>
            <Pressable
              onPress={() => setMakeRecurring((value) => !value)}
              style={[styles.repeatRow, makeRecurring && styles.repeatRowOn]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: makeRecurring }}
              accessibilityLabel="Make this a recurring payment"
            >
              <View style={[styles.check, makeRecurring && styles.checkOn]}>
                {makeRecurring ? <Text style={styles.checkMark}>✓</Text> : null}
              </View>
              <View style={styles.repeatBody}>
                <Text style={styles.repeatTitle}>Make this a recurring payment</Text>
                <Text style={styles.repeatHint}>
                  It shows in Recurring and in the Budget tab as a planned payment.
                </Text>
              </View>
            </Pressable>
            {makeRecurring ? (
              <>
                <Segmented options={FREQUENCIES} value={frequency} onChange={setFrequency} />
                <Text style={styles.repeatHint}>
                  Next one on {dayLabel(firstDueAfter(date, frequency, todayISO()))}. The app
                  adds each one on its due day.
                </Text>
              </>
            ) : null}
          </View>
        ) : null}

        {isEdit ? (
          <View style={styles.deleteBox}>
            {editing ? (
              <>
                <Button
                  label={
                    confirmDelete
                      ? 'Tap again to delete'
                      : `Delete ${formatMoney(editing.amount, currency.code)} entry`
                  }
                  variant="danger"
                  onPress={() => {
                    if (confirmDelete) {
                      remove();
                    } else {
                      setConfirmDelete(true);
                    }
                  }}
                />
                {confirmDelete ? (
                  <Pressable
                    onPress={() => setConfirmDelete(false)}
                    accessibilityRole="button"
                  >
                    <Text style={styles.keep}>Keep entry</Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.footerText}>Saved on this device only.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  screens: {
    flex: 1,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 100,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -8 },
    elevation: 24,
    overflow: 'hidden',
  },
  sheetInner: {
    flex: 1,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginTop: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 10,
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
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  amountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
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
    marginTop: 18,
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
    backgroundColor: colors.bg,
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
    backgroundColor: colors.bg,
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
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: colors.text,
    fontSize: 15,
  },
  repeatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  repeatRowOn: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  checkMark: {
    color: colors.accentInk,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 16,
  },
  repeatBody: {
    flex: 1,
    gap: 3,
  },
  repeatTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  repeatHint: {
    color: colors.dim,
    fontSize: 11,
    lineHeight: 16,
  },
  deleteBox: {
    marginTop: 20,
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
    marginTop: 18,
  },
});
