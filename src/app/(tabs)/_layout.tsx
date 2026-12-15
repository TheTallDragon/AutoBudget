import { Tabs } from 'expo-router/js-tabs';

import { EntrySheetProvider } from '../../components/EntrySheet';
import { TabBar } from '../../components/TabBar';
import { TABS } from '../../lib/tabs';

export default function TabsLayout() {
  return (
    <EntrySheetProvider>
      <Tabs
        screenOptions={{ headerShown: false }}
        tabBar={(props) => <TabBar {...props} />}
      >
        {TABS.map((tab) => (
          <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.label }} />
        ))}
      </Tabs>
    </EntrySheetProvider>
  );
}
