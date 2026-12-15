import { useMemo } from 'react';
import { PanResponder, Platform, type ViewStyle } from 'react-native';

/** On web, stop the browser from using horizontal swipes for Back/Forward. */
export const webSwipeStyle = Platform.OS === 'web' ? ({ touchAction: 'pan-y' } as ViewStyle) : null;

/**
 * Detect a horizontal swipe. `onSwipe(1)` means the finger moved left
 * (go to the next tab); `onSwipe(-1)` means the finger moved right.
 */
export function useHorizontalSwipe(onSwipe: (direction: 1 | -1) => void) {
  return useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, gesture) =>
          Math.abs(gesture.dx) > 24 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, gesture) => {
          const far = Math.abs(gesture.dx) >= 50;
          if (!far && Math.abs(gesture.vx) < 0.4) {
            return;
          }
          // A short flick can drift the other way; trust its velocity.
          const travel = far ? gesture.dx : gesture.vx;
          onSwipe(travel < 0 ? 1 : -1);
        },
      }).panHandlers,
    [onSwipe]
  );
}
