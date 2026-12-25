/**
 * Real on-device speech recognition using whisper.rn (whisper.cpp).
 * Adapted from PocketPal AI's WhisperAsrEngine (MIT licensed).
 */
import {Platform} from 'react-native';

import * as RNFS from '@dr.pogodin/react-native-fs';
import {initWhisper, type WhisperContext} from 'whisper.rn';

import {
  ASR_MODEL_VERSION,
  ASR_PARENT_SUBDIR,
  ASR_TIERS,
  ASR_VERSION_SENTINEL_FILENAME,
} from '../../constants';
import type {
  AsrEngine,
  AsrProgressCallback,
  AsrTier,
  AsrTranscript,
} from '../../types';

// Whisper writes non-speech as bracketed tags such as "[Music]",
// "[BLANK_AUDIO]" or "(music)", and whisper.rn can't suppress them.
const NON_SPEECH_TAG = /\[[^\]]*\]|\([^)]*\)/g;

function stripNonSpeechTags(text: string): string {
  return text.replace(NON_SPEECH_TAG, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Each tier (base / small / large-turbo) is an independent install under
 * `asr/<tier>/` with its own version sentinel. The sentinel is the LAST thing
 * written by a download, so an interrupted download never looks installed.
 * Install truth lives on disk; nothing else mirrors it.
 *
 * Transcription is fully on-device. The only network call in this class is
 * the model download from Hugging Face.
 */
export class WhisperAsrEngine implements AsrEngine {
  private context: WhisperContext | null = null;
  private loadedTier: AsrTier | null = null;
  private loading: {tier: AsrTier; promise: Promise<WhisperContext>} | null =
    null;
  // Bumped by release(); a load that finishes after a release frees its
  // context instead of keeping it.
  private generation = 0;
  private stopTranscription: (() => Promise<void>) | null = null;
  private inFlight: Promise<unknown> | null = null;

  // ---- paths ---------------------------------------------------------------

  private getRoot(): string {
    return Platform.OS === 'ios'
      ? `${RNFS.LibraryDirectoryPath}/Application Support`
      : RNFS.DocumentDirectoryPath;
  }
  private getParentDir(): string {
    return `${this.getRoot()}/${ASR_PARENT_SUBDIR}`;
  }
  private getTierDir(tier: AsrTier): string {
    return `${this.getParentDir()}/${tier}`;
  }
  private getModelPath(tier: AsrTier): string {
    return `${this.getTierDir(tier)}/${ASR_TIERS[tier].modelFilename}`;
  }
  private getSentinelPath(tier: AsrTier): string {
    return `${this.getTierDir(tier)}/${ASR_VERSION_SENTINEL_FILENAME}`;
  }

  // ---- install state -------------------------------------------------------

  async isInstalled(tier: AsrTier): Promise<boolean> {
    try {
      if (!(await RNFS.exists(this.getModelPath(tier)))) {
        return false;
      }
      return this.isSentinelAtCurrentVersion(tier);
    } catch (err) {
      console.warn('[WhisperAsrEngine] isInstalled check failed:', err);
      return false;
    }
  }

  private async isSentinelAtCurrentVersion(tier: AsrTier): Promise<boolean> {
    try {
      const sentinelPath = this.getSentinelPath(tier);
      if (!(await RNFS.exists(sentinelPath))) {
        return false;
      }
      const parsed = JSON.parse(await RNFS.readFile(sentinelPath)) as {
        version?: unknown;
      };
      return parsed.version === ASR_MODEL_VERSION;
    } catch (err) {
      console.warn('[WhisperAsrEngine] sentinel check failed:', err);
      return false;
    }
  }

  async downloadModel(
    tier: AsrTier,
    onProgress?: AsrProgressCallback,
  ): Promise<void> {
    const manifest = ASR_TIERS[tier];
    const tierDir = this.getTierDir(tier);

    // iOS: keep the (large) model out of iCloud backups.
    await RNFS.mkdir(this.getParentDir(), {NSURLIsExcludedFromBackupKey: true});
    await RNFS.mkdir(tierDir, {NSURLIsExcludedFromBackupKey: true});

    try {
      const result = await RNFS.downloadFile({
        fromUrl: manifest.modelUrl,
        toFile: this.getModelPath(tier),
        background: false,
        discretionary: false,
        cacheable: false,
        progressInterval: 500,
        progress: res => {
          if (!onProgress) {
            return;
          }
          const total = res.contentLength || manifest.estimatedBytes;
          onProgress(Math.min(1, res.bytesWritten / total));
        },
      }).promise;

      if (result.statusCode !== 200) {
        throw new Error(
          `Failed to download ${manifest.modelFilename}: HTTP ${result.statusCode}`,
        );
      }

      // FINAL disk write. If the app dies before this, isInstalled() is false
      // and the download is cleanly redone.
      await RNFS.writeFile(
        this.getSentinelPath(tier),
        JSON.stringify({version: ASR_MODEL_VERSION}),
      );
      onProgress?.(1);
    } catch (err) {
      try {
        if (await RNFS.exists(tierDir)) {
          await RNFS.unlink(tierDir); // remove the partial download
        }
      } catch (cleanupErr) {
        console.warn('[WhisperAsrEngine] cleanup failed:', cleanupErr);
      }
      throw err;
    }
  }

  async deleteModel(tier: AsrTier): Promise<void> {
    try {
      if (this.loadedTier === tier) {
        await this.release();
      }
      const tierDir = this.getTierDir(tier);
      if (await RNFS.exists(tierDir)) {
        await RNFS.unlink(tierDir);
      }
    } catch (err) {
      console.warn('[WhisperAsrEngine] deleteModel failed:', err);
    }
  }

  // ---- model context -------------------------------------------------------

  private ensureContext(tier: AsrTier): Promise<WhisperContext> {
    if (this.context && this.loadedTier === tier) {
      return Promise.resolve(this.context);
    }
    if (this.loading?.tier === tier) {
      return this.loading.promise;
    }
    const previous = this.loading?.promise;
    const generation = this.generation;
    const promise = (async () => {
      await previous?.catch(() => {});
      await this.releaseContext();
      const context = await initWhisper({
        filePath: this.getModelPath(tier),
        // The CoreML sidecar is optional; without it iOS uses the CPU path.
        useCoreMLIos: Platform.OS === 'ios',
      });
      if (generation !== this.generation) {
        await context.release().catch(() => {});
        throw new Error('ASR context released while loading');
      }
      this.context = context;
      this.loadedTier = tier;
      return context;
    })();
    const loading = {tier, promise};
    this.loading = loading;
    promise
      .finally(() => {
        if (this.loading === loading) {
          this.loading = null;
        }
      })
      .catch(() => {});
    return promise;
  }

  /** Optional: load the model ahead of the first transcription. */
  async preload(tier: AsrTier): Promise<void> {
    await this.ensureContext(tier);
  }

  // ---- transcription -------------------------------------------------------

  async transcribe(
    pcmBase64Int16: string,
    opts: {tier: AsrTier; language?: string; prompt?: string},
  ): Promise<AsrTranscript> {
    const {tier} = opts;
    if (!(await this.isInstalled(tier))) {
      throw new Error(`ASR model not installed for tier ${tier}`);
    }
    const context = await this.ensureContext(tier);
    // transcribeData decodes the base64 buffer as signed 16-bit PCM.
    const {stop, promise} = context.transcribeData(pcmBase64Int16, {
      language: opts.language ?? 'auto',
      prompt: opts.prompt,
    });
    this.stopTranscription = stop;
    this.inFlight = promise;
    try {
      const result = await promise;
      return result.isAborted
        ? {text: '', language: ''}
        : {
            text: stripNonSpeechTags(result.result),
            language: result.language ?? '',
          };
    } finally {
      this.stopTranscription = null;
      if (this.inFlight === promise) {
        this.inFlight = null;
      }
    }
  }

  async cancelTranscription(): Promise<void> {
    await this.stopTranscription?.();
  }

  /** Stops an in-flight decode, waits for it, then frees the context. */
  async release(): Promise<void> {
    this.generation++;
    this.loading = null;
    await this.stopTranscription?.().catch(() => {});
    await this.inFlight?.catch(() => {});
    await this.releaseContext();
  }

  private async releaseContext(): Promise<void> {
    const context = this.context;
    this.context = null;
    this.loadedTier = null;
    if (context) {
      try {
        await context.release();
      } catch (err) {
        console.warn('[WhisperAsrEngine] release failed:', err);
      }
    }
  }
}

export const whisperAsrEngine = new WhisperAsrEngine();
