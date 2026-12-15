import { useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';

/** How long the balance takes to count to its new value. */
const CREDIT_MS = 900;
const DEBIT_MS = 360;

export type BalanceDirection = 'credit' | 'debit';

/**
 * Show a balance, and count from the old number to the new one when `pulse` changes
 * while the screen is focused. Credits count up slowly; debits count down faster.
 * `onStart` runs when the count starts so the sound plays during the whole count.
 * The sounds are longer than the counts (cha-ching 0.95 s, thunk 0.50 s).
 */
export function useBalanceCount(
  target: number,
  pulse: number,
  focused: boolean,
  onStart: (direction: BalanceDirection) => void
) {
  const [shown, setShown] = useState(target);
  const [anim] = useState(() => new Animated.Value(target));
  const shownRef = useRef(target);
  const seenPulse = useRef(pulse);
  const startRef = useRef(onStart);

  useEffect(() => {
    startRef.current = onStart;
  }, [onStart]);

  useEffect(() => {
    const id = anim.addListener(({ value }) => {
      const next = Math.round(value);
      shownRef.current = next;
      setShown(next);
    });
    return () => anim.removeListener(id);
  }, [anim]);

  useEffect(() => {
    if (!focused) {
      return;
    }
    if (pulse === seenPulse.current) {
      // Not a new credit or debit (an edit, a delete or a saved balance): show it now.
      if (target !== shownRef.current) {
        anim.setValue(target);
      }
      return;
    }
    const from = shownRef.current;
    if (target === from) {
      seenPulse.current = pulse;
      return;
    }
    const direction: BalanceDirection = target > from ? 'credit' : 'debit';
    anim.setValue(from);
    const animation = Animated.timing(anim, {
      toValue: target,
      duration: direction === 'credit' ? CREDIT_MS : DEBIT_MS,
      easing: direction === 'credit' ? Easing.out(Easing.cubic) : Easing.out(Easing.quad),
      useNativeDriver: false,
    });
    startRef.current(direction);
    animation.start(({ finished }) => {
      if (!finished) {
        return;
      }
      seenPulse.current = pulse;
      shownRef.current = target;
      setShown(target);
    });
    return () => {
      animation.stop();
    };
  }, [target, pulse, focused, anim]);

  return shown;
}
