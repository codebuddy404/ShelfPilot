import {AppState, Platform} from 'react-native';

import {
  PERMISSIONS,
  RESULTS,
  check,
  openSettings,
  request,
  type PermissionStatus,
} from 'react-native-permissions';

/**
 * Outcome of a microphone-permission request:
 * - `granted`  -> start capture
 * - `denied`   -> declined this time; can be asked again
 * - `blocked`  -> permanently denied ("don't ask again"); needs Settings
 */
export type MicPermissionResult = 'granted' | 'denied' | 'blocked';

const MIC_PERMISSION =
  Platform.OS === 'ios'
    ? PERMISSIONS.IOS.MICROPHONE
    : PERMISSIONS.ANDROID.RECORD_AUDIO;

const ANDROID_NO_DIALOG_MS = 1500;

const isGranted = (status: PermissionStatus) =>
  status === RESULTS.GRANTED || status === RESULTS.LIMITED;

// Android 16 answers a request for a user-fixed permission without showing a
// dialog, and React Native only delivers the result on the next onResume, so
// request() would hang until the app is backgrounded. A real dialog takes the
// app out of 'active'; if that never happens, no dialog was shown and the
// permission is blocked.
function requestAndroid(): Promise<PermissionStatus> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        clearTimeout(timer);
      }
    });
    const settle = (finish: () => void) => {
      clearTimeout(timer);
      subscription.remove();
      finish();
    };
    timer = setTimeout(
      () => settle(() => resolve(RESULTS.BLOCKED)),
      ANDROID_NO_DIALOG_MS,
    );
    request(MIC_PERMISSION).then(
      status => settle(() => resolve(status)),
      err => settle(() => reject(err)),
    );
  });
}

/** Ensure the microphone is granted, asking the user if needed. */
export async function ensureMicPermission(): Promise<MicPermissionResult> {
  try {
    const current = await check(MIC_PERMISSION);
    if (isGranted(current)) {
      return 'granted';
    }
    if (current === RESULTS.BLOCKED || current === RESULTS.UNAVAILABLE) {
      return 'blocked';
    }
    const result =
      Platform.OS === 'android'
        ? await requestAndroid()
        : await request(MIC_PERMISSION);
    if (isGranted(result)) {
      return 'granted';
    }
    if (result === RESULTS.BLOCKED || result === RESULTS.UNAVAILABLE) {
      return 'blocked';
    }
    return 'denied';
  } catch (err) {
    console.warn('[micPermission] permission request failed:', err);
    return 'denied';
  }
}

/** Open the OS settings page so the user can unblock the microphone. */
export async function openMicSettings(): Promise<void> {
  try {
    await openSettings();
  } catch (err) {
    console.warn('[micPermission] openSettings failed:', err);
  }
}
