/**
 * ASR (automatic speech recognition) types.
 * Mirrors PocketPal's src/services/asr/types.ts. The rest of the app only
 * talks to `AsrEngine`, so the mock engine can be swapped for a real one
 * (e.g. whisper.rn) without touching the hook, store, or UI.
 */

export type AsrTier = 'base' | 'small' | 'large-turbo';

export type AsrDownloadState =
  | 'not_installed'
  | 'downloading'
  | 'ready'
  | 'error';

/** Voice capture state machine. */
export type CaptureState =
  | 'idle'
  | 'requesting_perm'
  | 'recording'
  | 'transcribing'
  | 'error';

export type AsrErrorKind =
  | 'permission_denied'
  | 'permission_blocked'
  | 'transcribe_failed'
  | 'not_installed'
  | 'mic_unavailable'
  | 'transcript_partial';

export interface AsrTierManifest {
  tier: AsrTier;
  label: string;
  /** GGML model file name on disk. */
  modelFilename: string;
  /** Where the model is downloaded from. */
  modelUrl: string;
  /** Exact download size in bytes (used for the progress fallback). */
  estimatedBytes: number;
}

export interface AsrTranscript {
  text: string;
  /** Language code, e.g. 'en'; '' when unknown. */
  language: string;
}

export type AsrProgressCallback = (progress: number) => void;

export interface VadResult {
  passed: boolean;
  rms: number;
  voicedMs: number;
  durationMs: number;
}

export interface AsrEngine {
  isInstalled(tier: AsrTier): Promise<boolean>;
  downloadModel(tier: AsrTier, onProgress?: AsrProgressCallback): Promise<void>;
  deleteModel(tier: AsrTier): Promise<void>;
  /**
   * Transcribe a 16 kHz mono PCM buffer (base64 of signed 16-bit
   * little-endian samples). `prompt` is preceding text for context.
   */
  transcribe(
    pcmBase64Int16: string,
    opts: {tier: AsrTier; language?: string; prompt?: string},
  ): Promise<AsrTranscript>;
  /** Stop an in-flight transcribe; it then resolves to empty text. */
  cancelTranscription(): Promise<void>;
  /** Release any loaded model context. */
  release(): Promise<void>;
}
