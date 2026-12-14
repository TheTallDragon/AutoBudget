import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export const GITHUB_REPO = 'TheTallDragon/AutoBudget';
export const RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;

const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const APK_FILE_NAME = 'AutoBudget-update.apk';

export type UpdateInfo =
  | { status: 'none' }
  | { status: 'current' }
  | { status: 'available'; version: string; apkUrl: string };

export function currentVersion(): string {
  return Application.nativeApplicationVersion || Constants.expoConfig?.version || '1.0.0';
}

function versionParts(version: string): number[] {
  const core = version.trim().replace(/^v/i, '').split('-')[0] ?? '';
  return core.split('.').map((part) => {
    const value = Number.parseInt(part, 10);
    return Number.isFinite(value) ? value : 0;
  });
}

export function compareVersions(a: string, b: string): number {
  const left = versionParts(a);
  const right = versionParts(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) {
      return diff < 0 ? -1 : 1;
    }
  }
  return 0;
}

async function fetchLatestRelease(): Promise<Awaited<ReturnType<typeof fetch>>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    return await fetch(LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('GitHub took too long to answer. Check your internet connection.');
    }
    throw new Error('Could not reach GitHub. Check your internet connection.');
  } finally {
    clearTimeout(timer);
  }
}

export async function checkForUpdate(): Promise<UpdateInfo> {
  const response = await fetchLatestRelease();
  if (response.status === 404) {
    return { status: 'none' };
  }
  if (!response.ok) {
    throw new Error(`GitHub answered with code ${response.status}. Try again later.`);
  }
  const data = (await response.json()) as {
    tag_name?: string;
    assets?: { name?: string; browser_download_url?: string }[];
  };
  const version = (data.tag_name ?? '').replace(/^v/i, '').trim();
  const apk = (data.assets ?? []).find(
    (asset) =>
      typeof asset.name === 'string' &&
      asset.name.toLowerCase().endsWith('.apk') &&
      typeof asset.browser_download_url === 'string'
  );
  if (!version || !apk?.browser_download_url) {
    throw new Error('The newest release on GitHub has no APK file.');
  }
  if (compareVersions(version, currentVersion()) <= 0) {
    return { status: 'current' };
  }
  return { status: 'available', version, apkUrl: apk.browser_download_url };
}

export async function downloadApk(
  apkUrl: string,
  onProgress?: (fraction: number) => void
): Promise<File> {
  const destination = new File(Paths.cache, APK_FILE_NAME);
  if (destination.exists) {
    destination.delete();
  }
  const task = File.createDownloadTask(apkUrl, destination, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      if (totalBytes > 0 && onProgress) {
        onProgress(Math.min(1, bytesWritten / totalBytes));
      }
    },
  });
  const file = await task.downloadAsync();
  if (!file || !file.exists) {
    throw new Error('The download did not finish. Try again.');
  }
  return file;
}

export async function openInstaller(file: File): Promise<void> {
  if (Platform.OS !== 'android') {
    throw new Error('Installing an update works only on Android.');
  }
  const IntentLauncher = await import('expo-intent-launcher');
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: file.contentUri,
    type: 'application/vnd.android.package-archive',
    flags: 1,
  });
}
