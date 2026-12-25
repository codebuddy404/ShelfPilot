import {makeAutoObservable} from 'mobx';

export type MockPermission = 'granted' | 'denied' | 'blocked';

/**
 * Knobs for the mock, so you can trigger every state and error path of the
 * capture flow from the debug panel. Delete this file when you go real.
 */
class MockConfig {
  /** What the (fake) OS permission prompt answers. */
  permission: MockPermission = 'granted';
  /** false => the fake mic never delivers audio (-> mic_unavailable). */
  micAvailable = true;
  /** true => every transcribe() call throws (-> transcribe_failed). */
  failTranscribe = false;
  /** true => the fake model download fails. */
  failDownload = false;

  // Shape of the fake speech: silence, then talk/pause cycles.
  initialSilenceMs = 800;
  speakMs = 3500;
  pauseMs = 1200;

  constructor() {
    makeAutoObservable(this);
  }

  setPermission(p: MockPermission) {
    this.permission = p;
  }
  setMicAvailable(v: boolean) {
    this.micAvailable = v;
  }
  setFailTranscribe(v: boolean) {
    this.failTranscribe = v;
  }
  setFailDownload(v: boolean) {
    this.failDownload = v;
  }
}

export const mockConfig = new MockConfig();
