import { Platform, type TextStyle } from 'react-native';

export const colors = {
  bg: '#0A0D12',
  card: '#131A23',
  cardAlt: '#1B2430',
  border: '#243040',
  text: '#EDF2F7',
  dim: '#93A1B2',
  faint: '#5E6B7B',
  accent: '#3DDC97',
  accentInk: '#062015',
  accentSoft: 'rgba(61, 220, 151, 0.14)',
  credit: '#3DDC97',
  debit: '#FF6B6B',
  danger: '#FF7A85',
  dangerSoft: 'rgba(255, 122, 133, 0.12)',
  white: '#FFFFFF',
};

export const fonts = {
  /** Pixel font for money and other numbers (16-bit game look). */
  pixel:
    Platform.select({ web: 'PixelifySans, system-ui', default: 'PixelifySans' }) ??
    'PixelifySans',
};

export const radius = {
  sm: 10,
  md: 16,
  lg: 22,
  pill: 999,
};

export const text = {
  h1: {
    fontSize: 30,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -0.6,
  } as TextStyle,
  h2: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -0.3,
  } as TextStyle,
  body: {
    fontSize: 15,
    color: colors.text,
  } as TextStyle,
  small: {
    fontSize: 13,
    color: colors.dim,
  } as TextStyle,
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.dim,
    letterSpacing: 1,
  } as TextStyle,
  pixel: {
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  } as TextStyle,
  credit: {
    color: colors.credit,
  } as TextStyle,
  debit: {
    color: colors.debit,
  } as TextStyle,
  money: {
    fontSize: 40,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: 0,
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  } as TextStyle,
  amount: {
    fontSize: 16,
    fontWeight: '600',
    fontFamily: fonts.pixel,
    fontVariant: ['tabular-nums'],
  } as TextStyle,
};
