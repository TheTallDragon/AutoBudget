import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { currentMonthKey, shiftMonth, shortMonthLabel } from '../lib/dates';
import { colors, radius, text } from '../theme';

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function ProgressBar({
  progress,
  color = colors.accent,
  height = 8,
}: {
  progress: number;
  color?: string;
  height?: number;
}) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  return (
    <View style={[styles.track, { height, borderRadius: height / 2 }]}>
      <View
        style={{
          width: `${clamped * 100}%`,
          height,
          borderRadius: height / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

export function SectionHeader({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={8}>
          <Text style={styles.sectionAction}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type SegmentOption<T extends string> = { value: T; label: string };

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={[styles.segment, active && styles.segmentActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  leading,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  leading?: string;
}) {
  const isPrimary = variant === 'primary';
  const isDanger = variant === 'danger';
  const contentColor = isPrimary ? colors.accentInk : isDanger ? colors.danger : colors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.button,
        isPrimary && styles.buttonPrimary,
        variant === 'ghost' && styles.buttonGhost,
        isDanger && styles.buttonDanger,
        disabled && styles.buttonDisabled,
        pressed && !disabled && { opacity: 0.75 },
      ]}
    >
      {leading ? (
        <Text style={[styles.buttonLeading, { color: contentColor }]}>{leading}</Text>
      ) : null}
      <Text style={[styles.buttonLabel, { color: contentColor }]}>{label}</Text>
    </Pressable>
  );
}

export function EmptyState({
  emoji,
  title,
  body,
  actionLabel,
  onAction,
}: {
  emoji: string;
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyEmoji}>{emoji}</Text>
      <Text style={styles.emptyTitle}>{title}</Text>
      {body ? <Text style={styles.emptyBody}>{body}</Text> : null}
      {actionLabel && onAction ? (
        <View style={styles.emptyAction}>
          <Button label={actionLabel} onPress={onAction} leading="+" />
        </View>
      ) : null}
    </View>
  );
}

export function MonthSwitcher({
  month,
  onChange,
}: {
  month: string;
  onChange: (month: string) => void;
}) {
  const canGoForward = month < currentMonthKey();
  return (
    <View style={styles.switcher}>
      <Pressable
        onPress={() => onChange(shiftMonth(month, -1))}
        hitSlop={10}
        style={styles.switchButton}
        accessibilityRole="button"
        accessibilityLabel="Previous month"
      >
        <Text style={styles.chevron}>‹</Text>
      </Pressable>
      <Text style={styles.switchLabel}>{shortMonthLabel(month)}</Text>
      <Pressable
        onPress={() => onChange(shiftMonth(month, 1))}
        disabled={!canGoForward}
        hitSlop={10}
        style={[styles.switchButton, !canGoForward && { opacity: 0.25 }]}
        accessibilityRole="button"
        accessibilityLabel="Next month"
      >
        <Text style={styles.chevron}>›</Text>
      </Pressable>
    </View>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <Text style={text.label}>{children}</Text>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
  },
  track: {
    width: '100%',
    backgroundColor: colors.cardAlt,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    marginTop: 22,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    ...text.h2,
    fontSize: 17,
  },
  sectionAction: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  segmentActive: {
    backgroundColor: colors.cardAlt,
  },
  segmentLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.dim,
  },
  segmentLabelActive: {
    color: colors.text,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: 18,
  },
  buttonPrimary: {
    backgroundColor: colors.accent,
  },
  buttonGhost: {
    backgroundColor: colors.cardAlt,
  },
  buttonDanger: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(255, 122, 133, 0.4)',
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  buttonLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  buttonLeading: {
    fontSize: 18,
    fontWeight: '700',
    marginTop: -1,
  },
  chevron: {
    color: colors.dim,
    fontSize: 20,
    lineHeight: 22,
    marginTop: -2,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 30,
    paddingHorizontal: 18,
  },
  emptyEmoji: {
    fontSize: 32,
    marginBottom: 10,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
    textAlign: 'center',
  },
  emptyBody: {
    color: colors.dim,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 260,
  },
  emptyAction: {
    marginTop: 16,
    minWidth: 190,
  },
  switcher: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  switchButton: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    minWidth: 62,
    textAlign: 'center',
  },
});
