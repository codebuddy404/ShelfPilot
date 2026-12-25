import {mockConfig} from '../services/asr/mockConfig';

export type MicPermissionResult = 'granted' | 'denied' | 'blocked';

/**
 * Mock of PocketPal's ensureMicPermission(). The real one uses
 * react-native-permissions (check/request, with an Android 16 workaround).
 * Here the answer comes from the debug panel.
 */
export async function ensureMicPermission(): Promise<MicPermissionResult> {
  await new Promise(resolve => setTimeout(resolve, 300)); // fake dialog
  return mockConfig.permission;
}

export async function openMicSettings(): Promise<void> {
  // Real app: react-native-permissions openSettings(). Mock: flip to granted.
  mockConfig.setPermission('granted');
}
