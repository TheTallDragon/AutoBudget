const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const SHORT_MONTHS = MONTHS.map((month) => month.slice(0, 3));

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (value: number): string => String(value).padStart(2, '0');

/** Format a Date as a local calendar day: YYYY-MM-DD. */
export function isoOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayISO(): string {
  return isoOf(new Date());
}

export function dateFromISO(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year ?? 2000, (month ?? 1) - 1, day ?? 1);
}

export function monthKeyOf(iso: string): string {
  return iso.slice(0, 7);
}

export function currentMonthKey(): string {
  return monthKeyOf(todayISO());
}

export function shiftMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(year ?? 2000, (month ?? 1) - 1 + delta, 1);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function monthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  return `${MONTHS[(month ?? 1) - 1] ?? ''} ${year ?? ''}`;
}

export function shortMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  return `${(MONTHS[(month ?? 1) - 1] ?? '').slice(0, 3)} ${year ?? ''}`;
}

export function daysInMonth(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year ?? 2000, month ?? 1, 0).getDate();
}

/** Days left to spend, counting today. Past months return 0. */
export function daysLeftInMonth(monthKey: string): number {
  const today = new Date();
  const current = currentMonthKey();
  if (monthKey < current) {
    return 0;
  }
  if (monthKey > current) {
    return daysInMonth(monthKey);
  }
  return daysInMonth(monthKey) - today.getDate() + 1;
}

/** Short day label like "Dec 16". */
export function shortDayLabel(iso: string): string {
  const date = dateFromISO(iso);
  return `${(SHORT_MONTHS[date.getMonth()] ?? '').slice(0, 3)} ${date.getDate()}`;
}

/** Short labels for a list of days, with the year when it is not this year. */
export function shortDatesLabel(dates: string[]): string {
  const year = new Date().getFullYear();
  return dates
    .map((iso) => {
      const label = shortDayLabel(iso);
      const dateYear = dateFromISO(iso).getFullYear();
      return dateYear === year ? label : `${label} ${dateYear}`;
    })
    .join(', ');
}

/** "Today", "Yesterday" or "Mon, Dec 8". */
export function dayLabel(iso: string): string {
  const today = todayISO();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (iso === today) {
    return 'Today';
  }
  if (iso === isoOf(yesterday)) {
    return 'Yesterday';
  }
  const date = dateFromISO(iso);
  return `${WEEKDAYS[date.getDay()]}, ${(MONTHS[date.getMonth()] ?? '').slice(0, 3)} ${date.getDate()}`;
}

export function weekdayShort(iso: string): string {
  return WEEKDAYS[dateFromISO(iso).getDay()] ?? '';
}

export function dayNumber(iso: string): string {
  return String(dateFromISO(iso).getDate());
}

/** The last `count` local days, newest first. */
export function recentDays(count: number): string[] {
  const days: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    days.push(isoOf(date));
  }
  return days;
}

/** The next `count` local days, starting today. */
export function upcomingDays(count: number): string[] {
  const days: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const date = new Date();
    date.setDate(date.getDate() + i);
    days.push(isoOf(date));
  }
  return days;
}

/** Start (Sunday) and end (Saturday) of the week that holds `iso`. */
export function weekRange(iso: string): { start: string; end: string } {
  const start = addDays(iso, -dateFromISO(iso).getDay());
  return { start, end: addDays(start, 6) };
}

/** Days left in this week, counting today. */
export function daysLeftInWeek(iso = todayISO()): number {
  return 7 - dateFromISO(iso).getDay();
}

/** Days left in this year, counting today. */
export function daysLeftInYear(iso = todayISO()): number {
  const [year] = iso.split('-').map(Number);
  const start = dateFromISO(iso).getTime();
  const end = new Date(year ?? 2000, 11, 31).getTime();
  return Math.round((end - start) / 86400000) + 1;
}

/** Add days to a YYYY-MM-DD day. */
export function addDays(iso: string, days: number): string {
  const date = dateFromISO(iso);
  date.setDate(date.getDate() + days);
  return isoOf(date);
}

/** Add months, keeping the day where possible (31 Jan + 1 month = 28 Feb). */
export function addMonths(iso: string, months: number): string {
  const date = dateFromISO(iso);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return isoOf(date);
}

/** Days from today until `iso`. Negative means in the past. */
export function daysUntil(iso: string): number {
  const today = dateFromISO(todayISO()).getTime();
  const target = dateFromISO(iso).getTime();
  return Math.round((target - today) / 86400000);
}

/** "Today", "Tomorrow", "in 5 days", "4 days ago" or "Mon 8 Dec". */
export function dueLabel(iso: string): string {
  const days = daysUntil(iso);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (days > 1 && days <= 20) return `in ${days} days`;
  if (days < -1 && days >= -20) return `${Math.abs(days)} days ago`;
  const date = dateFromISO(iso);
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${(MONTHS[date.getMonth()] ?? '').slice(0, 3)}`;
}
