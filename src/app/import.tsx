import * as DocumentPicker from 'expo-document-picker';
import type { DocumentPickerAsset } from 'expo-document-picker';
import { File as ExpoFile } from 'expo-file-system';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, Label } from '../components/ui';
import { getCategory } from '../lib/categories';
import {
  dateOrderLabel,
  detectDayFirst,
  guessColumns,
  parseCsv,
  readStatementRows,
  type ColumnMap,
  type CsvTable,
  type StatementRow,
} from '../lib/csv';
import {
  buildPreview,
  previewToNewTxs,
  type ImportPreview,
  type PreviewRow,
} from '../lib/import';
import { readPdfStatement } from '../lib/pdf-extract';
import { dayLabel, monthKeyOf } from '../lib/dates';
import { formatMoney, getCurrency } from '../lib/money';
import { detectRecurring, type RecurringCandidate } from '../lib/recurring-detect';
import { useStore } from '../lib/store';
import type { Tx } from '../lib/types';
import { colors, fonts, radius, text } from '../theme';

type Field = 'date' | 'description' | 'amount' | 'debit' | 'credit';

const FIELD_LABELS: { field: Field; label: string }[] = [
  { field: 'date', label: 'Date' },
  { field: 'description', label: 'Description' },
  { field: 'amount', label: 'Amount' },
  { field: 'debit', label: 'Money out' },
  { field: 'credit', label: 'Money in' },
];

function importButtonLabel(freshCount: number, recurringCount: number): string {
  if (freshCount === 0 && recurringCount === 0) {
    return 'Nothing new to import';
  }
  if (freshCount === 0) {
    return `Add ${recurringCount} recurring ${recurringCount === 1 ? 'payment' : 'payments'}`;
  }
  const entries = `Import ${freshCount} ${freshCount === 1 ? 'entry' : 'entries'}`;
  if (recurringCount === 0) {
    return entries;
  }
  return `${entries} + ${recurringCount} recurring`;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function shortDate(iso: string): string {
  const [, month, day] = iso.split('-');
  const index = Number(month) - 1;
  if (!day || index < 0 || index > 11) {
    return iso;
  }
  return `${Number(day)} ${SHORT_MONTHS[index]}`;
}

/** Compact list of dates, for example "12 Oct · 12 Nov · 12 Dec". */
function dateList(dates: string[]): string {
  if (dates.length <= 4) {
    return dates.map(shortDate).join(' · ');
  }
  const first = dates[0] ?? '';
  return [shortDate(first), '…', ...dates.slice(-2).map(shortDate)].join(' · ');
}

type PickedFile = {
  id: string;
  name: string;
  kind: 'csv' | 'pdf';
  rows: StatementRow[];
  invalid: number;
  dayFirst: boolean;
  pages?: number;
  lines?: number;
  preview: ImportPreview;
  error?: string;
};

type ImportProgress = {
  fileIndex: number;
  fileCount: number;
  fileName: string;
  pagesRead: number;
  pagesTotal: number;
  failed: boolean;
};

function progressFraction(progress: ImportProgress): number {
  if (progress.fileCount <= 0) {
    return 0;
  }
  const pageFraction =
    progress.pagesTotal > 0
      ? Math.min(progress.pagesRead, progress.pagesTotal) / progress.pagesTotal
      : 0;
  const done = (progress.fileIndex + pageFraction) / progress.fileCount;
  return Math.min(100, Math.max(0, Math.round(done * 100)));
}

function progressHeading(progress: ImportProgress): string {
  if (progress.failed) {
    return progress.fileCount === 1 ? 'FILE NOT READ' : 'FILES NOT READ';
  }
  if (progress.fileIndex >= progress.fileCount) {
    return progress.fileCount === 1 ? 'FILE READ' : 'FILES READ';
  }
  return progress.fileCount === 1 ? 'READING FILE' : 'READING FILES';
}

function progressText(progress: ImportProgress): string {
  if (progress.failed) {
    return progress.fileCount === 1
      ? `Could not read ${progress.fileName}.`
      : `Could not read ${progress.fileCount} files.`;
  }
  if (progress.fileIndex >= progress.fileCount) {
    return `Read ${progress.fileCount} ${progress.fileCount === 1 ? 'file' : 'files'}.`;
  }
  if (progress.pagesTotal > 0) {
    const shownPage = Math.min(
      progress.pagesRead + (progress.pagesRead < progress.pagesTotal ? 1 : 0),
      progress.pagesTotal
    );
    return `Reading ${progress.fileName} · page ${shownPage} of ${progress.pagesTotal}`;
  }
  if (progress.fileCount > 1) {
    return `Reading ${progress.fileName} · file ${progress.fileIndex + 1} of ${progress.fileCount}`;
  }
  return `Reading ${progress.fileName}`;
}

function emptyPreview(): ImportPreview {
  return {
    rows: [],
    fresh: [],
    matched: 0,
    invalid: 0,
    debits: 0,
    credits: 0,
    from: '',
    to: '',
  };
}

function combinePreviews(list: ImportPreview[]): ImportPreview {
  const from = list
    .map((item) => item.from)
    .filter(Boolean)
    .sort()[0] ?? '';
  const toDates = list
    .map((item) => item.to)
    .filter(Boolean)
    .sort();
  return {
    rows: list.flatMap((item) => item.rows),
    fresh: list.flatMap((item) => item.fresh),
    matched: list.reduce((sum, item) => sum + item.matched, 0),
    invalid: list.reduce((sum, item) => sum + item.invalid, 0),
    debits: list.reduce((sum, item) => sum + item.debits, 0),
    credits: list.reduce((sum, item) => sum + item.credits, 0),
    from,
    to: toDates[toDates.length - 1] ?? '',
  };
}

/** Rows already accepted from earlier files, so two files cannot add the same entry. */
function rowsToExisting(rows: PreviewRow[]): Tx[] {
  return rows.map((row, index) => ({
    id: `batch-${index}-${row.date}-${row.amount}`,
    type: row.type,
    amount: row.amount,
    categoryId: row.categoryId,
    note: row.description,
    date: row.date,
    createdAt: 0,
    source: 'import',
  }));
}

/** Read a CSV in a batch. A file that needs column help is reported, not guessed. */
function parseCsvForBatch(content: string): {
  rows: StatementRow[];
  invalid: number;
  dayFirst: boolean;
} {
  const parsed = parseCsv(content);
  if (parsed.rows.length === 0 || parsed.headers.length === 0) {
    throw new Error('This file has no rows.');
  }
  const map = guessColumns(parsed);
  if (map.date < 0 || (map.amount < 0 && map.debit < 0 && map.credit < 0)) {
    throw new Error('Could not find the date and amount columns. Import this file alone to match the columns.');
  }
  const dayFirst = detectDayFirst(parsed.rows.map((row) => row[map.date] ?? ''));
  const { rows, invalid } = readStatementRows(parsed, map, dayFirst);
  return { rows, invalid, dayFirst };
}

export default function ImportScreen() {
  const insets = useSafeAreaInsets();
  const { txs, settings, recurring, statements, importStatements, addRecurring } = useStore();
  const currency = getCurrency(settings.currency);

  const [table, setTable] = useState<CsvTable | null>(null);
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [source, setSource] = useState<'csv' | 'pdf' | 'batch' | null>(null);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [pdfInfo, setPdfInfo] = useState<{
    lines: number;
    skipped: number;
    balanceFound: boolean;
    pages?: number;
    reader?: 'pdfjs' | 'basic';
  } | null>(null);
  const [dayFirst, setDayFirst] = useState(true);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [filename, setFilename] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [showColumns, setShowColumns] = useState(false);
  const [done, setDone] = useState<{
    added: number;
    matched: number;
    recurring: number;
    files?: number;
  } | null>(null);
  // Only ticked or unticked items are stored here. The rest follow the app's guess:
  // payments that look recurring start ticked, the others start unticked.
  const [recurringOverrides, setRecurringOverrides] = useState<Record<string, boolean>>({});

  function clearPreview() {
    setPreview(null);
    setFiles([]);
    setTable(null);
    setMap(null);
    setSource(null);
    setPdfInfo(null);
    setFilename('');
    setShowColumns(false);
  }

  const candidates = useMemo(
    () => (preview ? detectRecurring(txs, preview.fresh, recurring) : []),
    [preview, txs, recurring]
  );

  function isRecurringChecked(item: RecurringCandidate): boolean {
    if (item.existing) {
      return true;
    }
    return recurringOverrides[item.key] ?? item.likely;
  }

  const chosenRecurring = candidates.filter(
    (item) => !item.existing && isRecurringChecked(item)
  );
  const likelyCount = candidates.filter((item) => item.likely && !item.existing).length;

  const needsDate = !map || map.date < 0;
  const needsAmount = !map || (map.amount < 0 && map.debit < 0 && map.credit < 0);

  function toggleRecurring(item: RecurringCandidate) {
    setRecurringOverrides((current) => ({
      ...current,
      [item.key]: !(current[item.key] ?? item.likely),
    }));
  }

  function refresh(nextTable: CsvTable, nextMap: ColumnMap, nextDayFirst: boolean) {
    if (nextMap.date < 0 || (nextMap.amount < 0 && nextMap.debit < 0 && nextMap.credit < 0)) {
      // Keep the screen open so the column picker can still be used.
      setPreview(emptyPreview());
      return;
    }
    const { rows, invalid } = readStatementRows(nextTable, nextMap, nextDayFirst);
    setPreview(buildPreview(rows, invalid, txs));
  }

  function loadText(content: string, name: string) {
    clearPreview();
    setError('');
    setDone(null);
    setRecurringOverrides({});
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
    setFiles([]);
    setPdfInfo(null);
    setDayFirst(nextDayFirst);
    setFilename(name);
    setShowColumns(nextMap.date < 0 || (nextMap.amount < 0 && nextMap.debit < 0 && nextMap.credit < 0));
    refresh(parsed, nextMap, nextDayFirst);
  }

  async function loadPdf(bytes: Uint8Array, name: string) {
    clearPreview();
    setError('');
    setDone(null);
    setRecurringOverrides({});
    setProgress({
      fileIndex: 0,
      fileCount: 1,
      fileName: name,
      pagesRead: 0,
      pagesTotal: 0,
      failed: false,
    });
    const { extract, parsed } = await readPdfStatement(bytes, (pagesRead, pagesTotal) => {
      setProgress({
        fileIndex: 0,
        fileCount: 1,
        fileName: name,
        pagesRead,
        pagesTotal,
        failed: false,
      });
    });
    setProgress({
      fileIndex: 1,
      fileCount: 1,
      fileName: name,
      pagesRead: 0,
      pagesTotal: 0,
      failed: parsed.rows.length === 0,
    });
    setTable(null);
    setMap(null);
    setSource('pdf');
    setFiles([]);
    setFilename(name);
    setDayFirst(parsed.dayFirst);
    setPdfInfo({
      lines: extract.lines.length,
      skipped: parsed.skipped,
      balanceFound: parsed.balanceFound,
      pages: extract.pages,
      reader: extract.reader,
    });
    setShowColumns(false);
    if (parsed.rows.length === 0) {
      setPreview(null);
      const detail =
        extract.reader === 'basic' && extract.error
          ? ` The PDF reader could not start: ${extract.error.slice(0, 180)}`
          : '';
      setError(
        `No transactions were found in this PDF.${detail} If the file is a scan (a picture), the app cannot read it. Export a CSV from your bank instead.`
      );
      return;
    }
    setPreview(buildPreview(parsed.rows, parsed.skipped, txs));
  }

  async function readAssetBytes(asset: DocumentPickerAsset): Promise<Uint8Array> {
    if (asset.file) {
      return new Uint8Array(await asset.file.arrayBuffer());
    }
    return new Uint8Array(await new ExpoFile(asset.uri).arrayBuffer());
  }

  async function readAssetText(asset: DocumentPickerAsset): Promise<string> {
    if (asset.file) {
      return asset.file.text();
    }
    return new ExpoFile(asset.uri).text();
  }

  async function loadBatch(assets: DocumentPickerAsset[]) {
    clearPreview();
    setError('');
    setDone(null);
    setRecurringOverrides({});
    setProgress({
      fileIndex: 0,
      fileCount: assets.length,
      fileName: '',
      pagesRead: 0,
      pagesTotal: 0,
      failed: false,
    });
    const picked: PickedFile[] = [];
    const priorNew: Tx[] = [];
    const failures: string[] = [];

    for (let index = 0; index < assets.length; index += 1) {
      const asset = assets[index];
      if (!asset) continue;
      const name = asset.name || `statement ${index + 1}`;
      const isPdf = /\.pdf$/i.test(name) || asset.mimeType === 'application/pdf';
      setProgress({
        fileIndex: index,
        fileCount: assets.length,
        fileName: name,
        pagesRead: 0,
        pagesTotal: 0,
        failed: false,
      });
      try {
        let rows: StatementRow[] = [];
        let invalid = 0;
        let dayFirst = true;
        let pages: number | undefined;
        let lines: number | undefined;

        if (isPdf) {
          const { extract, parsed } = await readPdfStatement(
            await readAssetBytes(asset),
            (pagesRead, pagesTotal) => {
              setProgress({
                fileIndex: index,
                fileCount: assets.length,
                fileName: name,
                pagesRead,
                pagesTotal,
                failed: false,
              });
            }
          );
          rows = parsed.rows;
          invalid = parsed.skipped;
          dayFirst = parsed.dayFirst;
          pages = extract.pages;
          lines = extract.lines.length;
          if (rows.length === 0) {
            throw new Error(
              extract.reader === 'basic' && extract.error
                ? `Could not start the PDF reader: ${extract.error.slice(0, 160)}`
                : 'No transactions were found in this PDF.'
            );
          }
        } else {
          const parsed = parseCsvForBatch(await readAssetText(asset));
          rows = parsed.rows;
          invalid = parsed.invalid;
          dayFirst = parsed.dayFirst;
          if (rows.length === 0) {
            throw new Error('No transactions were found in this CSV.');
          }
        }

        const filePreview = buildPreview(rows, invalid, [...txs, ...priorNew]);
        picked.push({
          id: `${index}-${name}`,
          name,
          kind: isPdf ? 'pdf' : 'csv',
          rows,
          invalid,
          dayFirst,
          pages,
          lines,
          preview: filePreview,
        });
        priorNew.push(...rowsToExisting(filePreview.fresh));
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : 'Could not read this file.';
        failures.push(`${name}: ${message}`);
        picked.push({
          id: `${index}-${name}`,
          name,
          kind: isPdf ? 'pdf' : 'csv',
          rows: [],
          invalid: 0,
          dayFirst: true,
          preview: emptyPreview(),
          error: message,
        });
      }
      setProgress({
        fileIndex: index + 1,
        fileCount: assets.length,
        fileName: name,
        pagesRead: 0,
        pagesTotal: 0,
        failed: false,
      });
    }

    setFiles(picked);
    const good = picked.filter((file) => !file.error);
    setProgress({
      fileIndex: assets.length,
      fileCount: assets.length,
      fileName: '',
      pagesRead: 0,
      pagesTotal: 0,
      failed: good.length === 0,
    });
    if (good.length === 0) {
      setPreview(emptyPreview());
      setSource('batch');
      setError('None of the files could be read. Check that each file is a text based PDF or a CSV export.');
      return;
    }

    setPreview(combinePreviews(good.map((file) => file.preview)));
    setSource('batch');
    setFilename(`${good.length} ${good.length === 1 ? 'file' : 'files'}`);
    setDayFirst(good[0]?.dayFirst ?? true);
    setPdfInfo(null);
    setShowColumns(false);
    setTable(null);
    setMap(null);
    if (failures.length > 0) {
      setError(
        `${failures.length} ${failures.length === 1 ? 'file was' : 'files were'} skipped. ${failures.join(' ')}`
      );
    }
  }

  async function pickFile() {
    setBusy(true);
    setProgress(null);
    setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        multiple: true,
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
      const assets = result.assets;
      if (assets.length === 0) {
        return;
      }
      if (assets.length === 1) {
        const asset = assets[0];
        if (!asset) return;
        const name = asset.name || 'statement';
        const isPdf = /\.pdf$/i.test(name) || asset.mimeType === 'application/pdf';
        if (isPdf) {
          await loadPdf(await readAssetBytes(asset), name);
          return;
        }
        loadText(await readAssetText(asset), name);
        return;
      }
      await loadBatch(assets);
    } catch {
      clearPreview();
      setProgress(null);
      setError('Could not read those files. Try CSV or PDF exports from your bank.');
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

    if (source === 'batch' && files.length > 0) {
      const good = files.filter((file) => !file.error && file.rows.length > 0);
      const batch = good.map((file) => {
        const dates = file.rows.map((row) => row.date).sort();
        const from = dates[0] ?? '';
        const to = dates[dates.length - 1] ?? '';
        return {
          entries: previewToNewTxs(file.preview.fresh),
          statement: {
            filename: file.name,
            month: monthKeyOf(to || from),
            from,
            to,
            added: file.preview.fresh.length,
            matched: file.preview.matched,
            debits: file.preview.debits,
            credits: file.preview.credits,
          },
        };
      });
      importStatements(batch);
      for (const item of chosenRecurring) {
        addRecurring({
          name: item.name,
          amount: item.amount,
          categoryId: item.categoryId,
          type: item.type,
          frequency: item.frequency,
          nextDate: item.nextDate,
          note: item.name,
        });
      }
      setDone({
        added: preview.fresh.length,
        matched: preview.matched,
        recurring: chosenRecurring.length,
        files: batch.length,
      });
      clearPreview();
      setRecurringOverrides({});
      return;
    }

    importStatements([
      {
        entries: previewToNewTxs(preview.fresh),
        statement: {
          filename: filename || 'Statement.csv',
          month: monthKeyOf(preview.to || preview.from),
          from: preview.from,
          to: preview.to,
          added: preview.fresh.length,
          matched: preview.matched,
          debits: preview.debits,
          credits: preview.credits,
        },
      },
    ]);
    for (const item of chosenRecurring) {
      addRecurring({
        name: item.name,
        amount: item.amount,
        categoryId: item.categoryId,
        type: item.type,
        frequency: item.frequency,
        nextDate: item.nextDate,
        note: item.name,
      });
    }
    setDone({
      added: preview.fresh.length,
      matched: preview.matched,
      recurring: chosenRecurring.length,
    });
    clearPreview();
    setRecurringOverrides({});
  }

  const hasFile =
    preview !== null &&
    (source === 'batch' ? files.length > 0 : source === 'pdf' || (table !== null && map !== null));
  const canImport = preview !== null && (preview.fresh.length > 0 || chosenRecurring.length > 0);
  const percent = progress ? progressFraction(progress) : 0;

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button">
          <Text style={styles.cancel}>Close</Text>
        </Pressable>
        <Text style={styles.title}>Import statements</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
        showsVerticalScrollIndicator={false}
      >
        {done ? (
          <Card style={styles.card}>
            <Text style={styles.successTitle}>
              {done.files && done.files > 1 ? 'Statements imported' : 'Statement imported'}
            </Text>
            <Text style={styles.body}>
              {done.added === 0
                ? done.recurring > 0
                  ? `Every line in ${done.files && done.files > 1 ? 'these files' : 'this file'} was already recorded.`
                  : `Every line in ${done.files && done.files > 1 ? 'these files' : 'this file'} was already recorded. Nothing changed.`
                : `Added ${done.added} ${done.added === 1 ? 'entry' : 'entries'}${done.files && done.files > 1 ? ` from ${done.files} files` : ''}.`}
              {done.matched > 0
                ? ` ${done.matched} ${done.matched === 1 ? 'line was' : 'lines were'} already recorded.`
                : ''}
              {done.recurring > 0
                ? ` Saved ${done.recurring} recurring ${done.recurring === 1 ? 'payment' : 'payments'}.`
                : ''}
            </Text>
            <Button label="Done" onPress={() => router.back()} />
          </Card>
        ) : (
          <Card style={styles.card}>
            <Label>STEP 1 · PICK YOUR FILES</Label>
            <Text style={styles.body}>
              Export one or more CSV or PDF statements from your bank app or website,
              then pick them here. You can select several months at once. The app reads
              the text in each PDF and compares the files with earlier entries to find
              payments that repeat.
            </Text>
            {filename ? <Text style={styles.filename}>{filename}</Text> : null}
            <Button
              label={busy ? 'Reading…' : hasFile ? 'Choose other files' : 'Choose statement files'}
              onPress={pickFile}
              disabled={busy}
            />
          </Card>
        )}

        {!done && progress ? (
          <Card style={styles.card}>
            <View style={styles.progressHeader}>
              <Label>{progressHeading(progress)}</Label>
              <Text style={styles.progressPercent}>{percent}%</Text>
            </View>
            <View
              style={styles.progressTrack}
              accessibilityRole="progressbar"
              accessibilityLabel="Import progress"
              accessibilityValue={{ min: 0, max: 100, now: percent }}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <View
                style={[
                  styles.progressFill,
                  { width: `${percent}%` },
                  progress.failed && styles.progressFillFailed,
                ]}
              />
            </View>
            <Text style={styles.meta} numberOfLines={1}>
              {progressText(progress)}
            </Text>
          </Card>
        ) : null}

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
                  tone="debit"
                />
                <Stat
                  label="MONEY IN"
                  value={formatMoney(preview.credits, currency.code)}
                  tone="credit"
                />
              </View>
              <Text style={styles.meta}>
                {preview.from && preview.to ? (
                  <>
                    {preview.from === preview.to
                      ? dayLabel(preview.from)
                      : `${dayLabel(preview.from)} to ${dayLabel(preview.to)}`}
                    {source === 'batch' ? '' : ` · dates read as ${dateOrderLabel(dayFirst)}`}
                  </>
                ) : (
                  `No new entries in ${source === 'batch' ? 'these files' : 'this file'}`
                )}
              </Text>
              <Text style={styles.meta}>
                {preview.matched} already recorded and skipped
                {preview.invalid > 0 ? ` · ${preview.invalid} rows could not be read` : ''}
              </Text>
              {source === 'pdf' && pdfInfo ? (
                <Text style={styles.meta}>
                  Read {pdfInfo.lines} text lines from{' '}
                  {pdfInfo.pages
                    ? `${pdfInfo.pages} ${pdfInfo.pages === 1 ? 'page' : 'pages'}`
                    : 'the PDF'}.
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
              {preview.from && settings.balanceDate && preview.from < settings.balanceDate ? (
                <Text style={styles.meta}>
                  Entries before {dayLabel(settings.balanceDate)} appear in History but do not
                  change your balance.
                </Text>
              ) : null}
            </Card>

            {source === 'batch' ? (
              <Card style={styles.card}>
                <Label>FILES</Label>
                {files.map((file) => (
                  <View key={file.id} style={styles.fileRow}>
                    <View style={styles.fileInfo}>
                      <Text style={styles.fileName} numberOfLines={1}>
                        {file.name}
                      </Text>
                      <Text style={styles.meta}>
                        {file.kind === 'pdf'
                          ? `PDF${file.pages ? ` · ${file.pages} ${file.pages === 1 ? 'page' : 'pages'}` : ''}`
                          : 'CSV'}
                        {file.error
                          ? ` · ${file.error}`
                          : ` · ${file.rows.length} rows · ${file.preview.fresh.length} new · ${file.preview.matched} already recorded · dates read as ${dateOrderLabel(file.dayFirst)}`}
                      </Text>
                    </View>
                  </View>
                ))}
              </Card>
            ) : null}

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
                        row.type === 'income' ? text.credit : text.debit,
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

            {candidates.length > 0 ? (
              <Card style={styles.card}>
                <Label>RECURRING PAYMENTS</Label>
                <Text style={styles.body}>
                  All payments in {source === 'batch' ? 'these files' : 'this file'} and
                  earlier entries, grouped by name and amount. The app marks the ones
                  that repeat. Ticked items are saved as recurring payments when you
                  import. Untick the ones that are not recurring, or tick ones the app
                  missed.
                </Text>
                {candidates.map((item) => {
                  const category = getCategory(item.categoryId);
                  const checked = isRecurringChecked(item);
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() => toggleRecurring(item)}
                      disabled={item.existing}
                      style={[styles.recRow, item.existing && { opacity: 0.65 }]}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked, disabled: item.existing }}
                      aria-checked={checked}
                      aria-disabled={item.existing}
                      accessibilityLabel={`Recurring ${item.name}`}
                    >
                      <View style={[styles.checkbox, checked && styles.checkboxOn]}>
                        {checked ? <Text style={styles.checkboxTick}>✓</Text> : null}
                      </View>
                      <View style={styles.recInfo}>
                        <Text style={styles.recName} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={styles.meta} numberOfLines={2}>
                          {item.detail} · {category.name}
                          {item.inFile ? '' : ' · From earlier months'}
                          {item.existing ? ' · Already saved' : ''}
                        </Text>
                        <Text style={styles.recDates} numberOfLines={2}>
                          {dateList(item.dates)}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.recAmount,
                          item.type === 'income' ? text.credit : text.debit,
                        ]}
                      >
                        {item.type === 'income' ? '+' : '-'}
                        {formatMoney(item.amount, currency.code)}
                      </Text>
                    </Pressable>
                  );
                })}
                <Text style={styles.meta}>
                  {likelyCount} {likelyCount === 1 ? 'looks' : 'look'} like repeating
                  payments.{' '}
                  {chosenRecurring.length > 0
                    ? `${chosenRecurring.length} ticked to save.`
                    : 'Tick the ones to save.'}
                </Text>
              </Card>
            ) : null}

            <Button
              label={importButtonLabel(preview.fresh.length, chosenRecurring.length)}
              onPress={runImport}
              disabled={!canImport}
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
        ) : done ? null : (
          <Card style={styles.card}>
            <Label>STEP 2 · CHECK THE NUMBERS</Label>
            <Text style={styles.meta}>
              After you pick files, the app shows what is new and what you already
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
                    <Text style={[text.pixel, text.debit]}>
                      {formatMoney(item.debits, currency.code)}
                    </Text>{' '}
                    out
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

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'credit' | 'debit' }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text
        style={[
          styles.statValue,
          tone === 'credit' && text.credit,
          tone === 'debit' && text.debit,
        ]}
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
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressPercent: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.cardAlt,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  progressFillFailed: {
    backgroundColor: colors.danger,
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
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    fontFamily: fonts.pixel,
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
    color: colors.debit,
    fontSize: 14,
    fontWeight: '600',
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  },
  recRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.cardAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  checkboxTick: {
    color: colors.accentInk,
    fontSize: 13,
    fontWeight: '800',
    marginTop: -1,
  },
  recInfo: {
    flex: 1,
    gap: 2,
  },
  recName: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  recDates: {
    color: colors.faint,
    fontSize: 11,
    lineHeight: 15,
    fontVariant: ['tabular-nums'],
  },
  recAmount: {
    color: colors.debit,
    fontSize: 14,
    fontWeight: '600',
    fontFamily: fonts.pixel,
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
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  fileInfo: {
    flex: 1,
    gap: 3,
  },
  fileName: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
});
