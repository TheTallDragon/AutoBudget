import { router, usePathname } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { TAB_PATHS } from '../lib/tabs';
import { useHorizontalSwipe, webSwipeStyle } from '../lib/use-swipe';

/** Lets a tab page move to the next or previous tab with a horizontal swipe. */
export function SwipeableTab({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const onSwipe = useCallback(
    (direction: 1 | -1) => {
      const path = pathname.replace(/\/+$/, '') || '/';
      const index = TAB_PATHS.indexOf(path);
      if (index < 0) {
        return;
      }
      const next = TAB_PATHS[index + direction];
      if (next) {
        router.navigate(next);
      }
    },
    [pathname]
  );
  const panHandlers = useHorizontalSwipe(onSwipe);

  return (
    <View style={[styles.wrap, webSwipeStyle]} {...panHandlers}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
  },
});
