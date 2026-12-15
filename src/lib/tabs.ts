export type TabName = 'index' | 'budget' | 'history';

export type TabInfo = {
  name: TabName;
  path: string;
  label: string;
  emoji: string;
};

/** Bottom bar order, from left to right. */
export const TABS: TabInfo[] = [
  { name: 'index', path: '/', label: 'Home', emoji: '🏠' },
  { name: 'budget', path: '/budget', label: 'Budget', emoji: '📊' },
  { name: 'history', path: '/history', label: 'History', emoji: '🕘' },
];

export const TAB_PATHS: string[] = TABS.map((tab) => tab.path);
