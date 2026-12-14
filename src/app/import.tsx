import * as DocumentPicker from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, Label } from '../components/ui';
import {
  dateOrderLabel,
  detectDayFirst,
  guessColumns,
  parseCsv,
  readStatementRows,
  type ColumnMap,
  type CsvTable,
} from '../lib/csv';
import { buildPreview, previewToNewTxs, type ImportPreview } from '../lib/import';
import { extractPdfLines, readPdfStatementRows } from '../lib/pdf';
import { dayLabel, monthKeyOf } from '../lib/dates';
import { formatMoney, getCurrency } from '../lib/money';
import { useStore } from '../lib/store';
import { colors, radius, text } from '../theme';

type Field = 'date' | 'description' | 'amount' | 'debit' | 'credit';

const FIELD_LABELS: { field: Field; label: string; optional?: boolean }[] = [
  { field: 'date', label: 'Date' },
  { field: 'description', label: 'Description' },
  { field: 'amount', label: 'Amount' },
  { field: 'debit', label: 'Money out' },
  { field: 'credit', label: 'Money in' },
];

export default function ImportScreen() {
  const insets = useSafeAreaInsets();
  const { txs, settings, statements, importStatement } = useStore();
  const currency = getCurrency(settings.currency);

  const [table, setTable] = useState<CsvTable | null>(null);
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [source, setSource] = useState<'csv' | 'pdf' | null>(null);
  const [pdfInfo, setPdfInfo] = useState<{
    lines: number;
    skipped: number;
    balanceFound: boolean;
  } | null>(null);
  const [dayFirst, setDayFirst] = useState(true);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [filename, setFilename] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showColumns, setShowColumns] = useState(false);
  const [done, setDone] = useState<{ added: number; matched: number } | null>(null);

  const needsDate = !map || map.date < 0;
  const needsAmount = !map || (map.amount < 0 && map.debit < 0 && map.credit < 0);

  function refresh(nextTable: CsvTable, nextMap: ColumnMap, nextDayFirst: boolean) {
    if (nextMap.date < 0 || (nextMap.amount < 0 && nextMap.debit < 0 && nextMap.credit < 0)) {
      setPreview(null);
      return;
    }
    const { rows, invalid } = readStatementRows(nextTable, nextMap, nextDayFirst);
    setPreview(buildPreview(rows, invalid, txs));
  }

  function loadText(content: string, name: string) {
    setError('');
    setDone(null);
    const parsed = parseCsv(content);
    if (parsed.rows.length === 0 || parsed.headers.length === 0) {
      setError('This file has no rows. Check that it is a CSV file from your bank.');
      return;
    }
    const nextMap = guessColumns(parsed);
    const nextDayFirst = detectDayFirst(parsed.rows.map((row) => row[nextMap.date] ?? ''));
    setTable(parsed);
    setMap(nextMap);
    setSource('csv');
    setPdfInfo(null);
    setDayFirst(nextDayFirst);
    setFilename(name);
    setShowColumns(nextMap.date < 0 || (nextMap.amount < 0 && nextMap.debit < 0 && nextMap.credit < 0));
    refresh(parsed, nextMap, nextDayFirst);
  }

  function loadPdf(bytes: Uint8Array, name: string) {
    setError('');
    setDone(null);
    const extract = extractPdfLines(bytes);
    const parsed = readPdfStatementRows(extract.lines);
    setTable(null);
    setMap(null);
    setSource('pdf');
    setFilename(name);
    setDayFirst(parsed.dayFirst);
    setPdfInfo({
      lines: extract.lines.length,
      skipped: parsed.skipped,
      balanceFound: parsed.balanceFound,
    });
    setShowColumns(false);
    if (parsed.rows.length === 0) {
      setPreview(null);
      setError(
        'No transactions were found in this PDF. If the file is a scan (a picture), the app cannot read it. Export a CSV from your bank instead.'
      );
      return;
    }
    setPreview(buildPreview(parsed.rows, parsed.skipped, txs));
  }

  async function pickFile() {
    setBusy(true);
    setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'text/csv',
          'text/comma-separated-values',
          'text/plain',
          'application/vnd.ms-excel',
          'application/pdf',
        ],
        copyToCacheDirectory: true,
      });
      if (result.canceled) {
        return;
      }
      const asset = result.assets[0];
      if (!asset) {
        return;
      }
      const name = asset.name || 'statement';
      const isPdf = /\.pdf$/i.test(name) || asset.mimeType === 'application/pdf';
      if (isPdf) {
        let bytes: Uint8Array;
        if (asset.file) {
          bytes = new Uint8Array(await asset.file.arrayBuffer());
        } else {
          const file = new ExpoFile(asset.uri);
          bytes = new Uint8Array(await file.arrayBuffer());
        }
        loadPdf(bytes, name);
        return;
      }
      const content = asset.file
        ? await asset.file.text()
        : await new ExpoFile(asset.uri).text();
      loadText(content, name);
    } catch {
      setError('Could not read that file. Try a CSV or PDF export from your bank.');
    } finally {
      setBusy(false);
    }
  }

  function chooseColumn(field: Field, index: number) {
    if (!table || !map) {
      return;
    }
    const next: ColumnMap = { ...map, [field]: index };
    if (field === 'amount' && index >= 0) {
      next.debit = -1;
      next.credit = -1;
    }
    if ((field === 'debit' || field === 'credit') && index >= 0) {
      next.amount = -1;
    }
    setMap(next);
    refresh(table, next, dayFirst);
  }

  function runImport() {
    if (!preview) {
      return;
    }
    importStatement(previewToNewTxs(preview.fresh), {
      filename: filename || 'Statement.csv',
      month: monthKeyOf(preview.to),
      from: preview.from,
      to: preview.to,
      added: preview.fresh.length,
      matched: preview.matched,
      debits: preview.debits,
      credits: preview.credits,
    });
    setDone({ added: preview.fresh.length, matched: preview.matched });
    setPreview(null);
    setTable(null);
    setMap(null);
    setSource(null);
    setPdfInfo(null);
  }

  const hasFile =
    preview !== null && (source === 'pdf' || (table !== null && map !== null));

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button">
          <Text style={styles.cancel}>Close</Text>
        </Pressable>
        <Text style={styles.title}>Import statement</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
        showsVerticalScrollIndicator={false}
      >
        {done ? (
          <Card style={styles.card}>
            <Text style={styles.successTitle}>Statement imported</Text>
            <Text style={styles.body}>
              {done.added === 0
                ? 'Every line in this file was already recorded. Nothing changed.'
                : `Added ${done.added} ${done.added === 1 ? 'entry' : 'entries'}.`}
              {done.matched > 0
                ? ` ${done.matched} ${done.matched === 1 ? 'line was' : 'lines were'} already recorded.`
                : ''}
            </Text>
            <Button label="Done" onPress={() => router.back()} />
          </Card>
        ) : (
          <Card style={styles.card}>
            <Label>STEP 1 · PICK YOUR FILE</Label>
            <Text style={styles.body}>
              Export a CSV or PDF statement from your bank app or website, then pick it
              here. The app reads the text in the PDF.
            </Text>
            {filename ? <Text style={styles.filename}>{filename}</Text> : null}
            <Button
              label={busy ? 'Opening…' : hasFile ? 'Choose another file' : 'Choose statement file'}
              onPress={pickFile}
              disabled={busy}
            />
          </Card>
        )}

        {error ? (
          <Card style={[styles.card, styles.errorCard]}>
            <Text style={styles.errorText}>{error}</Text>
          </Card>
        ) : null}

        {hasFile ? (
          <>
            <Card style={styles.card}>
              <Label>STEP 2 · CHECK THE NUMBERS</Label>
              <View style={styles.statRow}>
                <Stat label="NEW ENTRIES" value={String(preview.fresh.length)} />
                <Stat
                  label="MONEY OUT"
                  value={formatMoney(preview.debits, currency.code)}
                />
                <Stat
                  label="MONEY IN"
                  value={formatMoney(preview.credits, currency.code)}
                  tone="income"
                />
              </View>
              <Text style={styles.meta}>
                {preview.from === preview.to
                  ? dayLabel(preview.from)
                  : `${dayLabel(preview.from)} to ${dayLabel(preview.to)}`}{' '}
                · dates read as {dateOrderLabel(dayFirst)}
              </Text>
              <Text style={styles.meta}>
                {preview.matched} already recorded and skipped
                {preview.invalid > 0 ? ` · ${preview.invalid} rows could not be read` : ''}
              </Text>
              {source === 'pdf' && pdfInfo ? (
                <Text style={styles.meta}>
                  Read {pdfInfo.lines} text lines from the PDF.
                  {pdfInfo.balanceFound
                    ? ''
                    : ' No balance column found, so check the signs below.'}
                </Text>
              ) : null}
              {map && map.description < 0 ? (
                <Text style={styles.warn}>
                  No description column found. Imported entries will use the category name.
                </Text>
              ) : null}
              {settings.balanceDate && preview.from < settings.balanceDate ? (
                <Text style={styles.meta}>
                  Entries before {dayLabel(settings.balanceDate)} appear in History but do not
                  change your balance.
                </Text>
              ) : null}
            </Card>

            {preview.fresh.length > 0 ? (
              <Card style={styles.card}>
                <Label>NEW ENTRIES</Label>
                {preview.fresh.slice(0, 6).map((row) => (
                  <View key={`${row.date}-${row.description}-${row.amount}`} style={styles.row}>
                    <Text style={styles.rowDate}>{dayLabel(row.date)}</Text>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {row.description || 'No description'}
                    </Text>
                    <Text
                      style={[
                        styles.rowAmount,
                        row.type === 'income' && { color: colors.accent },
                      ]}
                    >
                      {row.type === 'income' ? '+' : '-'}
                      {formatMoney(row.amount, currency.code)}
                    </Text>
                  </View>
                ))}
                {preview.fresh.length > 6 ? (
                  <Text style={styles.meta}>+ {preview.fresh.length - 6} more</Text>
                ) : null}
              </Card>
            ) : null}

            <Button
              label={
                preview.fresh.length === 0
                  ? 'Nothing new to import'
                  : `Import ${preview.fresh.length} ${preview.fresh.length === 1 ? 'entry' : 'entries'}`
              }
              onPress={runImport}
              disabled={preview.fresh.length === 0}
            />

            {source === 'csv' ? (
              <Pressable onPress={() => setShowColumns((value) => !value)} hitSlop={8}>
                <Text style={styles.columnsToggle}>
                  {showColumns ? 'Hide columns' : 'Check file columns'}
                </Text>
              </Pressable>
            ) : null}

            {showColumns && table && map ? (
              <Card style={styles.card}>
                <Label>COLUMNS</Label>
                <Text style={styles.body}>
                  Match your file to the app. Choose the column that holds each value.
                </Text>
                {needsDate || needsAmount ? (
                  <Text style={styles.warn}>
                    Pick a date column and an amount column, or a money out and money in
                    column.
                  </Text>
                ) : null}
                {FIELD_LABELS.map(({ field, label }) => (
                  <View key={field} style={styles.field}>
                    <Text style={styles.fieldLabel}>{label}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={styles.chips}>
                        <Chip
                          label="None"
                          active={map[field] < 0}
                          onPress={() => chooseColumn(field, -1)}
                        />
                        {table.headers.map((header, index) => (
                          <Chip
                            key={`${field}-${header}-${index}`}
                            label={header || `Column ${index + 1}`}
                            active={map[field] === index}
                            onPress={() => chooseColumn(field, index)}
                          />
                        ))}
                      </View>
                    </ScrollView>
                  </View>
                ))}
                <Pressable onPress={() => setDayFirst((value) => !value)} hitSlop={6}>
                  <Text style={styles.columnsToggle}>
                    Dates are {dateOrderLabel(dayFirst)} · switch to{' '}
                    {dateOrderLabel(!dayFirst)}
                  </Text>
                </Pressable>
              </Card>
            ) : null}
          </>
        ) : (
          <Card style={styles.card}>
            <Label>STEP 2 · CHECK THE NUMBERS</Label>
            <Text style={styles.meta}>
              After you pick a file, the app shows what is new and what you already
              recorded. You confirm before anything is saved.
            </Text>
          </Card>
        )}

        {statements.length > 0 ? (
          <Card style={styles.card}>
            <Label>EARLIER IMPORTS</Label>
            {statements.map((item) => (
              <View key={item.id} style={styles.statementRow}>
                <View style={styles.statementInfo}>
                  <Text style={styles.statementName} numberOfLines={1}>
                    {item.filename}
                  </Text>
                  <Text style={styles.meta}>
                    {item.added} added · {item.matched} matched ·{' '}
                    {formatMoney(item.debits, currency.code)} out
                  </Text>
                </View>
                <Text style={styles.statementMonth}>{item.month}</Text>
              </View>
            ))}
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'income' }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text
        style={[styles.statValue, tone === 'income' && { color: colors.accent }]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
    </View>
  );
}

function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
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
  headerSpacer: {
    width: 42,
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 14,
  },
  card: {
    gap: 10,
    paddingVertical: 16,
  },
  body: {
    color: colors.dim,
    fontSize: 13,
    lineHeight: 19,
  },
  meta: {
    color: colors.faint,
    fontSize: 12,
    lineHeight: 17,
  },
  warn: {
    color: colors.danger,
    fontSize: 12,
    lineHeight: 17,
  },
  filename: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  errorCard: {
    borderColor: 'rgba(255, 122, 133, 0.4)',
    backgroundColor: colors.dangerSoft,
  },
  errorText: {
    color: colors.danger,
    fontSize: 13,
    lineHeight: 19,
  },
  successTitle: {
    ...text.h2,
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  stat: {
    flex: 1,
    gap: 5,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: colors.faint,
  },
  statValue: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowDate: {
    color: colors.faint,
    fontSize: 11,
    width: 74,
  },
  rowName: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
  },
  rowAmount: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  columnsToggle: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    paddingVertical: 4,
  },
  field: {
    gap: 6,
    marginTop: 2,
  },
  fieldLabel: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  chips: {
    flexDirection: 'row',
    gap: 6,
    paddingRight: 12,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 180,
  },
  chipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  chipText: {
    color: colors.dim,
    fontSize: 12,
  },
  chipTextActive: {
    color: colors.accent,
    fontWeight: '600',
  },
  statementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  statementInfo: {
    flex: 1,
    gap: 3,
  },
  statementName: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  statementMonth: {
    color: colors.faint,
    fontSize: 11,
  },
});
