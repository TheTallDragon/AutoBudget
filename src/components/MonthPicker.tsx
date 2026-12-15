import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { SHORT_MONTHS } from '../lib/dates';
import { colors, fonts, radius } from '../theme';

const MIN_YEAR = 1970;
const YEARS_PER_PAGE = 12;

/** Split the years from 1970 to `lastYear` into pages of 12, oldest first. */
function buildYearPages(lastYear: number): number[][] {
  const pages: number[][] = [];
  let end = lastYear;
  while (end >= MIN_YEAR) {
    const start = Math.max(MIN_YEAR, end - (YEARS_PER_PAGE - 1));
    const years: number[] = [];
    for (let year = start; year <= end; year += 1) {
      years.push(year);
    }
    pages.unshift(years);
    end = start - 1;
  }
  return pages;
}

function yearPageOf(pages: number[][], year: number): number {
  const index = pages.findIndex((page) => page.includes(year));
  return Math.max(0, index);
}

export function MonthPickerModal({
  month,
  current,
  onChoose,
  onClose,
}: {
  month: string;
  current: string;
  onChoose: (month: string) => void;
  onClose: () => void;
}) {
  const initialYear = Number(month.slice(0, 4));
  const currentYear = Math.max(MIN_YEAR, Number(current.slice(0, 4)));
  const yearPages = buildYearPages(currentYear);
  const [mode, setMode] = useState<'months' | 'years'>('months');
  const [pickerYear, setPickerYear] = useState(initialYear);
  const [yearPage, setYearPage] = useState(() => yearPageOf(yearPages, initialYear));

  const years = yearPages[yearPage] ?? [];
  const rangeLabel = years.length > 0 ? `${years[0]} – ${years[years.length - 1]}` : '';

  function chooseMonth(index: number) {
    const key = `${pickerYear}-${String(index + 1).padStart(2, '0')}`;
    if (key > current) {
      return;
    }
    onChoose(key);
  }

  function openYears() {
    setYearPage(yearPageOf(yearPages, pickerYear));
    setMode('years');
  }

  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close month picker"
        />
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>{mode === 'months' ? 'Choose month' : 'Choose year'}</Text>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close month picker"
            >
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>

          {mode === 'months' ? (
            <>
              <View style={styles.yearRow}>
                <Pressable
                  onPress={() => setPickerYear((year) => Math.max(MIN_YEAR, year - 1))}
                  disabled={pickerYear <= MIN_YEAR}
                  hitSlop={8}
                  style={[styles.yearButton, pickerYear <= MIN_YEAR && styles.disabled]}
                  accessibilityRole="button"
                  accessibilityLabel="Previous year"
                >
                  <Text style={styles.yearArrow}>‹</Text>
                </Pressable>
                <Pressable
                  onPress={openYears}
                  hitSlop={8}
                  style={styles.yearLabelButton}
                  accessibilityRole="button"
                  accessibilityLabel={`Choose year, ${pickerYear}`}
                >
                  <Text style={styles.year}>{pickerYear}</Text>
                  <Text style={styles.yearCaret}>▾</Text>
                </Pressable>
                <Pressable
                  onPress={() => setPickerYear((year) => Math.min(currentYear, year + 1))}
                  disabled={pickerYear >= currentYear}
                  hitSlop={8}
                  style={[styles.yearButton, pickerYear >= currentYear && styles.disabled]}
                  accessibilityRole="button"
                  accessibilityLabel="Next year"
                >
                  <Text style={styles.yearArrow}>›</Text>
                </Pressable>
              </View>

              <View style={styles.grid}>
                {SHORT_MONTHS.map((name, index) => {
                  const key = `${pickerYear}-${String(index + 1).padStart(2, '0')}`;
                  const disabled = key > current;
                  const selected = key === month;
                  return (
                    <Pressable
                      key={name}
                      onPress={() => chooseMonth(index)}
                      disabled={disabled}
                      style={[
                        styles.cell,
                        selected && styles.cellSelected,
                        disabled && styles.disabled,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected, disabled }}
                      aria-selected={selected}
                      accessibilityLabel={`${name} ${pickerYear}`}
                    >
                      <Text style={[styles.cellText, selected && styles.cellTextSelected]}>
                        {name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : (
            <>
              <View style={styles.yearRow}>
                <Pressable
                  onPress={() => setYearPage((page) => Math.max(0, page - 1))}
                  disabled={yearPage === 0}
                  hitSlop={8}
                  style={[styles.yearButton, yearPage === 0 && styles.disabled]}
                  accessibilityRole="button"
                  accessibilityLabel="Earlier years"
                >
                  <Text style={styles.yearArrow}>‹</Text>
                </Pressable>
                <Text style={styles.range}>{rangeLabel}</Text>
                <Pressable
                  onPress={() => setYearPage((page) => Math.min(yearPages.length - 1, page + 1))}
                  disabled={yearPage >= yearPages.length - 1}
                  hitSlop={8}
                  style={[styles.yearButton, yearPage >= yearPages.length - 1 && styles.disabled]}
                  accessibilityRole="button"
                  accessibilityLabel="Later years"
                >
                  <Text style={styles.yearArrow}>›</Text>
                </Pressable>
              </View>

              <View style={styles.grid}>
                {years.map((year) => {
                  const selected = year === pickerYear;
                  return (
                    <Pressable
                      key={year}
                      onPress={() => {
                        setPickerYear(year);
                        setMode('months');
                      }}
                      style={[styles.cell, selected && styles.cellSelected]}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      aria-selected={selected}
                      accessibilityLabel={String(year)}
                    >
                      <Text
                        style={[
                          styles.cellText,
                          styles.cellNumber,
                          selected && styles.cellTextSelected,
                        ]}
                      >
                        {year}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(4, 7, 11, 0.72)',
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  close: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  yearRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  yearButton: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.cardAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearArrow: {
    color: colors.dim,
    fontSize: 20,
    lineHeight: 22,
    marginTop: -2,
  },
  yearLabelButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minWidth: 96,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  year: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  },
  yearCaret: {
    color: colors.faint,
    fontSize: 9,
    marginTop: 2,
  },
  range: {
    color: colors.text,
    fontSize: 19,
    fontWeight: '700',
    minWidth: 150,
    textAlign: 'center',
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  cell: {
    flexBasis: '30%',
    flexGrow: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
  },
  cellSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  disabled: {
    opacity: 0.3,
  },
  cellText: {
    color: colors.dim,
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  cellTextSelected: {
    color: colors.accent,
  },
  cellNumber: {
    fontSize: 15,
    fontFamily: fonts.pixel,
  },
});
