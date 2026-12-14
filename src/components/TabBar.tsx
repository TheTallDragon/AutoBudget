import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius } from '../theme';

const ITEMS: Record<string, { label: string; emoji: string }> = {
  index: { label: 'Home', emoji: '🏠' },
  history: { label: 'History', emoji: '🕘' },
  budget: { label: 'Budget', emoji: '📊' },
};

export function TabBar({ state, insets, navigateToTab }: BottomTabBarProps) {
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const item = ITEMS[route.name] ?? ITEMS.index!;
        return (
          <Pressable
            key={route.key}
            onPress={() => {
              if (!focused) {
                navigateToTab(route.key);
              }
            }}
            style={[styles.tab, focused && styles.tabActive]}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: focused }}
          >
            <Text style={[styles.emoji, !focused && styles.emojiIdle]}>{item.emoji}</Text>
            <Text style={[styles.label, focused && styles.labelActive]}>{item.label}</Text>
          </Pressable>
        );
      })}
      <Pressable
        onPress={() => router.push('/add')}
        style={({ pressed }) => [styles.fab, pressed && { opacity: 0.8 }]}
        accessibilityRole="button"
        accessibilityLabel="Add transaction"
      >
        <Text style={styles.fabIcon}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    paddingHorizontal: 8,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  tabActive: {
    backgroundColor: colors.cardAlt,
  },
  emoji: {
    fontSize: 18,
  },
  emojiIdle: {
    opacity: 0.45,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.faint,
  },
  labelActive: {
    color: colors.accent,
  },
  fab: {
    width: 50,
    height: 50,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
    marginRight: 4,
    shadowColor: colors.accent,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  fabIcon: {
    color: colors.accentInk,
    fontSize: 30,
    fontWeight: '600',
    lineHeight: 34,
    marginTop: -1,
  },
});
