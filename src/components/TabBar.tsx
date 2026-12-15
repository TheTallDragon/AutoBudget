import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TABS } from '../lib/tabs';
import { useHorizontalSwipe, webSwipeStyle } from '../lib/use-swipe';
import { colors, radius } from '../theme';

export function TabBar({ state, insets, navigateToTab }: BottomTabBarProps) {
  const onSwipe = useCallback(
    (direction: 1 | -1) => {
      const next = state.routes[state.index + direction];
      if (next) {
        navigateToTab(next.key);
      }
    },
    [state.routes, state.index, navigateToTab]
  );
  const panHandlers = useHorizontalSwipe(onSwipe);

  const leftRoutes = state.routes.slice(0, -1);
  const rightRoute = state.routes[state.routes.length - 1];

  function renderTab(route: (typeof state.routes)[number], index: number) {
    const focused = state.index === index;
    const item = TABS.find((tab) => tab.name === route.name) ?? TABS[0]!;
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
  }

  return (
    <View style={[styles.wrap, webSwipeStyle]} {...panHandlers}>
      <View style={styles.fabSpace} />
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        <View style={styles.tabs}>
          <View style={styles.tabGroup}>
            {leftRoutes.map((route, index) => renderTab(route, index))}
          </View>
          <View style={styles.centerGap} />
          <View style={styles.tabGroup}>
            <View style={styles.tabSpacer} />
            {rightRoute ? renderTab(rightRoute, state.routes.length - 1) : null}
          </View>
        </View>
      </View>
      <View style={styles.fabLayer} pointerEvents="box-none">
        <Pressable
          onPress={() => router.push('/add')}
          style={({ pressed }) => [styles.fabRing, pressed && { opacity: 0.8 }]}
          accessibilityRole="button"
          accessibilityLabel="Add transaction"
        >
          <View style={styles.fab}>
            <Text style={styles.fabIcon}>+</Text>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.bg,
  },
  fabSpace: {
    height: 38,
  },
  bar: {
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    paddingHorizontal: 8,
  },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabGroup: {
    flex: 1,
    flexDirection: 'row',
  },
  centerGap: {
    width: 72,
  },
  tabSpacer: {
    flex: 1,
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
  fabLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  fabRing: {
    padding: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
  },
  fab: {
    width: 50,
    height: 50,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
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
