import {makeAutoObservable, runInAction} from 'mobx';

import {
  ASR_DEFAULT_LANGUAGE_MODE,
  ASR_DEFAULT_TIER,
  ASR_LEVEL_HISTORY,
  ASR_TIER_ORDER,
  asrEngine,
} from '../services/asr';
import type {
  AsrDownloadState,
  AsrLanguageMode,
  AsrErrorKind,
  AsrTier,
  CaptureState,
} from '../services/asr';

type PerTier<T> = Record<AsrTier, T>;

/** MobX store for voice input. Mirrors PocketPal's ASRStore (trimmed). */
export class ASRStore {
  selectedTier: AsrTier = ASR_DEFAULT_TIER;
  tierState: PerTier<AsrDownloadState> = {
    base: 'not_installed',
    small: 'not_installed',
    'large-turbo': 'not_installed',
  };
  downloadProgress: PerTier<number> = {base: 0, small: 0, 'large-turbo': 0};
  downloadError: PerTier<string | null> = {
    base: null,
    small: null,
    'large-turbo': null,
  };

  captureState: CaptureState = 'idle';
  errorKind: AsrErrorKind | null = null;
  /** Recent input levels (0..1) for the waveform. */
  inputLevels: number[] = [];
  /** Which language the user chose to speak (see ASR_LANGUAGE_MODES). */
  languageMode: AsrLanguageMode = ASR_DEFAULT_LANGUAGE_MODE;
  /**
   * Auto mode only: language detected on the first segment of THIS
   * recording, reused for its later segments. Cleared at every new recording.
   */
  spokenLanguage: string | null = null;
  recordStartedAt: number | null = null;

  constructor() {
    makeAutoObservable(this);
  }

  // ---- availability -------------------------------------------------------

  /** PocketPal gates on device tier; the mock is always available. */
  get asrAvailable(): boolean {
    return true;
  }

  get selectedTierState(): AsrDownloadState {
    return this.tierState[this.selectedTier];
  }

  get isSelectedTierReady(): boolean {
    return this.selectedTierState === 'ready';
  }

  // ---- model management ---------------------------------------------------

  /** Install truth lives in the engine, never in a persisted flag. */
  async init(): Promise<void> {
    for (const tier of ASR_TIER_ORDER) {
      const installed = await asrEngine.isInstalled(tier);
      runInAction(() => {
        this.tierState[tier] = installed ? 'ready' : 'not_installed';
      });
    }
  }

  selectTier(tier: AsrTier): void {
    this.selectedTier = tier;
  }

  setLanguageMode(mode: AsrLanguageMode): void {
    this.languageMode = mode;
    this.spokenLanguage = null;
  }

  setSpokenLanguage(language: string | null): void {
    this.spokenLanguage = language;
  }

  async downloadModel(tier: AsrTier): Promise<void> {
    if (this.tierState[tier] === 'downloading') {
      return;
    }
    runInAction(() => {
      this.tierState[tier] = 'downloading';
      this.downloadProgress[tier] = 0;
      this.downloadError[tier] = null;
    });
    try {
      await asrEngine.downloadModel(tier, p =>
        runInAction(() => {
          this.downloadProgress[tier] = p;
        }),
      );
      runInAction(() => {
        this.tierState[tier] = 'ready';
      });
    } catch (err) {
      runInAction(() => {
        this.tierState[tier] = 'error';
        this.downloadError[tier] =
          err instanceof Error ? err.message : String(err);
      });
    }
  }

  async deleteModel(tier: AsrTier): Promise<void> {
    await asrEngine.deleteModel(tier);
    runInAction(() => {
      this.tierState[tier] = 'not_installed';
      this.downloadProgress[tier] = 0;
    });
  }

  // ---- capture state ------------------------------------------------------

  setCaptureState(state: CaptureState): void {
    this.captureState = state;
    if (state !== 'error') {
      this.errorKind = null;
    }
    this.recordStartedAt = state === 'recording' ? Date.now() : null;
    if (state !== 'recording') {
      this.inputLevels = [];
    }
  }

  pushInputLevel(level: number): void {
    this.inputLevels = [...this.inputLevels, level].slice(-ASR_LEVEL_HISTORY);
  }

  setError(kind: AsrErrorKind): void {
    this.captureState = 'error';
    this.errorKind = kind;
    this.recordStartedAt = null;
    this.inputLevels = [];
  }

  resetCapture(): void {
    this.captureState = 'idle';
    this.errorKind = null;
    this.recordStartedAt = null;
    this.inputLevels = [];
  }
}

export const asrStore = new ASRStore();
