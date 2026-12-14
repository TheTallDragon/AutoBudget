import { router } from 'expo-router';
import { useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, Label } from '../components/ui';
import { useStore } from '../lib/store';
import {
  RELEASES_URL,
  checkForUpdate,
  currentVersion,
  downloadApk,
  openInstaller,
} from '../lib/update';
import { colors } from '../theme';

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { resetAll } = useStore();
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateNote, setUpdateNote] = useState('');
  const [updateTone, setUpdateTone] = useState<'info' | 'error' | 'good'>('info');
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const version = currentVersion();

  async function runUpdate() {
    if (updateBusy) {
      return;
    }
    setUpdateTone('info');
    if (Platform.OS === 'ios') {
      setUpdateNote(
        'iPhones cannot install apps from GitHub. Opening the releases page in your browser.'
      );
      try {
        await Linking.openURL(RELEASES_URL);
      } catch {
        // The note above still tells the user where to look.
      }
      return;
    }
    if (Platform.OS !== 'android') {
      setUpdateNote('Updates from GitHub work in the Android app.');
      return;
    }
    setUpdateBusy(true);
    try {
      setUpdateNote('Checking GitHub for the newest version...');
      const info = await checkForUpdate();
      if (info.status === 'none') {
        setUpdateTone('error');
        setUpdateNote('No release was found on GitHub. Check your internet connection and try again.');
        return;
      }
      if (info.status === 'current') {
        setUpdateTone('good');
        setUpdateNote(`You already have the newest version (${version}).`);
        return;
      }
      setUpdateNote(`Version ${info.version} is ready. Downloading...`);
      const file = await downloadApk(info.apkUrl, (fraction) => {
        setUpdateNote(`Downloading version ${info.version}... ${Math.round(fraction * 100)}%`);
      });
      setUpdateNote('Opening the Android installer...');
      await openInstaller(file);
      setUpdateTone('good');
      setUpdateNote('Follow the steps on the screen to finish the update. Your data stays on the phone.');
    } catch (error) {
      setUpdateTone('error');
      setUpdateNote(
        `Update failed: ${error instanceof Error && error.message ? error.message : 'Try again.'}`
      );
    } finally {
      setUpdateBusy(false);
    }
  }

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button">
          <Text style={styles.close}>Close</Text>
        </Pressable>
        <Text style={styles.title}>Settings</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
        showsVerticalScrollIndicator={false}
      >
        <Card style={styles.card}>
          <Label>APP UPDATE</Label>
          <Text style={styles.hint}>
            Installed version {version}. The button checks GitHub for a newer version and
            downloads it.
          </Text>
          {updateNote ? (
            <Text
              style={[
                styles.hint,
                updateTone === 'error' && styles.error,
                updateTone === 'good' && styles.good,
              ]}
            >
              {updateNote}
            </Text>
          ) : null}
          <Button
            label={updateBusy ? 'Please wait...' : 'Check for updates'}
            onPress={runUpdate}
            disabled={updateBusy}
          />
        </Card>

        <Card style={styles.card}>
          <Label>DELETE ALL DATA</Label>
          <Text style={styles.hint}>
            Removes every entry, recurring payment, imported statement, the budget and the
            currency choice from this device. This cannot be undone.
          </Text>
          {resetDone ? (
            <Text style={[styles.hint, styles.good]}>All data was deleted from this device.</Text>
          ) : null}
          <Button
            label={confirmReset ? 'Tap again to delete everything' : 'Delete all data'}
            variant="danger"
            onPress={() => {
              if (confirmReset) {
                resetAll();
                setConfirmReset(false);
                setResetDone(true);
              } else {
                setConfirmReset(true);
                setResetDone(false);
              }
            }}
          />
          {confirmReset ? (
            <Pressable onPress={() => setConfirmReset(false)} accessibilityRole="button">
              <Text style={styles.keep}>Keep my data</Text>
            </Pressable>
          ) : null}
        </Card>

        <Text style={styles.storage}>Your data stays on this device.</Text>
      </ScrollView>
    </View>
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
  close: {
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
    paddingVertical: 18,
  },
  hint: {
    color: colors.dim,
    fontSize: 12,
    lineHeight: 18,
  },
  error: {
    color: colors.danger,
  },
  good: {
    color: colors.accent,
  },
  keep: {
    color: colors.dim,
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 4,
  },
  storage: {
    color: colors.faint,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 4,
  },
});
