import type {AsrTier, AsrTierManifest} from './types';

// --- Audio format (same as PocketPal: Whisper wants 16 kHz mono 16-bit PCM)
export const ASR_SAMPLE_RATE = 16_000;
export const ASR_CHANNELS = 1;
export const ASR_BITS_PER_SAMPLE = 16;
/** 50 ms of audio per chunk. */
export const ASR_CHUNK_BYTES = 1600;
export const ASR_CHUNK_MS = 50;

// --- Recording limits
export const ASR_MAX_RECORD_MS = 180_000;
/** No audio delivered by then => microphone failure. */
export const ASR_NO_AUDIO_MS = 3_000;
export const ASR_RECORD_WARNING_MS = 10_000;

// --- Segmentation.
// Whisper decodes a fixed 30 s window per call, so cutting a segment at a
// pause only after 15 s (hard cap 25 s) keeps each decode efficient.
export const ASR_SEGMENT_PAUSE_MS = 700;
export const ASR_MIN_SEGMENT_MS = 15_000;
export const ASR_MAX_SEGMENT_MS = 25_000;
export const ASR_SEGMENT_LEAD_IN_MS = 300;
export const ASR_PROMPT_CHARS = 200;

// --- Waveform
export const ASR_LEVEL_CHUNKS = 2; // one level every 100 ms
export const ASR_LEVEL_HISTORY = 40;

// --- Energy VAD
export const ASR_VAD_RMS_FLOOR = 0.01;
export const ASR_VAD_FRAME_MS = 30;
export const ASR_MIN_SPEECH_MS = 300;

// --- Whisper model files (whisper.cpp GGML, quantized)
/** Folder under the app's files dir that holds all tier installs. */
export const ASR_PARENT_SUBDIR = 'asr';
/**
 * Bump when the model files change; older installs then report "not
 * installed" and are re-downloaded.
 */
export const ASR_MODEL_VERSION = 1;
export const ASR_VERSION_SENTINEL_FILENAME = 'model-version.json';

const WHISPER_CPP_BASE_URL =
  'https://huggingface.co/ggerganov/whisper.cpp/resolve/main';

export const ASR_TIERS: Record<AsrTier, AsrTierManifest> = {
  base: {
    tier: 'base',
    label: 'Base',
    modelFilename: 'ggml-base-q8_0.bin',
    modelUrl: `${WHISPER_CPP_BASE_URL}/ggml-base-q8_0.bin`,
    estimatedBytes: 81_768_585,
  },
  small: {
    tier: 'small',
    label: 'Small',
    modelFilename: 'ggml-small-q8_0.bin',
    modelUrl: `${WHISPER_CPP_BASE_URL}/ggml-small-q8_0.bin`,
    estimatedBytes: 264_464_607,
  },
  'large-turbo': {
    tier: 'large-turbo',
    label: 'Large turbo',
    modelFilename: 'ggml-large-v3-turbo-q5_0.bin',
    modelUrl: `${WHISPER_CPP_BASE_URL}/ggml-large-v3-turbo-q5_0.bin`,
    estimatedBytes: 574_041_195,
  },
};
export const ASR_DEFAULT_TIER: AsrTier = 'base';
export const ASR_TIER_ORDER: AsrTier[] = ['base', 'small', 'large-turbo'];

// --- Language modes
export type AsrLanguageMode = 'auto' | 'en' | 'hi' | 'hinglish';

export interface AsrLanguageModeConfig {
  label: string;
  /** Whisper language code. Undefined = auto-detect. */
  language?: string;
  /**
   * Text fed to Whisper as "what was said before". It steers the writing
   * style, which is how Hinglish (Hindi in Roman letters) is produced:
   * Whisper has no Hinglish language, so we ask for Hindi and show it a
   * Roman-script Hindi/English example. Edit freely to tune results.
   */
  seedPrompt?: string;
}

export const ASR_LANGUAGE_MODES: Record<AsrLanguageMode, AsrLanguageModeConfig> =
  {
    auto: {label: 'Auto'},
    en: {label: 'English', language: 'en'},
    hi: {label: 'Hindi (देवनागरी)', language: 'hi'},
    hinglish: {
      label: 'Hinglish',
      language: 'hi',
      seedPrompt:
        'Haan bhai, kaise ho? Main theek hoon, aaj office mein meeting hai, phir hum lunch karenge.',
    },
  };
export const ASR_LANGUAGE_ORDER: AsrLanguageMode[] = [
  'hinglish',
  'hi',
  'en',
  'auto',
];
export const ASR_DEFAULT_LANGUAGE_MODE: AsrLanguageMode = 'hinglish';
