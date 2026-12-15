import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getCategory } from '../lib/categories';
import { formatMoney } from '../lib/money';
import type { CurrencyCode, Tx } from '../lib/types';
import { colors, radius, text } from '../theme';

export function TransactionRow({
  tx,
  currency,
  onPress,
}: {
  tx: Tx;
  currency: CurrencyCode;
  onPress: () => void;
}) {
  const category = getCategory(tx.categoryId);
  const income = tx.type === 'income';
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
      accessibilityRole="button"
      accessibilityLabel={`${category.name}, ${formatMoney(tx.amount, currency)}`}
    >
      <View style={[styles.badge, { backgroundColor: `${category.color}22` }]}>
        <Text style={styles.emoji}>{category.emoji}</Text>
      </View>
      <View style={styles.middle}>
        <Text style={styles.title} numberOfLines={1}>
          {tx.note || category.name}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {tx.note ? category.name : income ? 'Income' : 'Expense'}
        </Text>
      </View>
      <Text style={[styles.amount, income && styles.amountIncome]} numberOfLines={1}>
        {income ? '+' : '-'}
        {formatMoney(tx.amount, currency)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    gap: 12,
  },
  badge: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emoji: {
    fontSize: 19,
  },
  middle: {
    flex: 1,
    gap: 3,
  },
  title: {
    ...text.body,
    fontWeight: '600',
    fontSize: 15,
  },
  subtitle: {
    ...text.small,
    fontSize: 12,
  },
  amount: {
    ...text.amount,
    color: colors.debit,
  },
  amountIncome: {
    color: colors.credit,
  },
});
