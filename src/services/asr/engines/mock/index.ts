import {ASR_TIERS} from '../../constants';
import {mockConfig} from '../../mockConfig';
import type {
  AsrEngine,
  AsrProgressCallback,
  AsrTier,
  AsrTranscript,
} from '../../types';

const PHRASES = [
  'Hello, this is a test of the voice to text feature.',
  'The quick brown fox jumps over the lazy dog.',
  'Remember to buy milk, eggs and bread on the way home.',
  'Let us schedule the meeting for Thursday afternoon.',
  'Everything here runs on the device, nothing is uploaded.',
];

const MODEL_LOAD_MS = 500;
const DECODE_MS = 600;
const DOWNLOAD_MS = 2000;

/**
 * Mock of PocketPal's WhisperAsrEngine. Same lifecycle:
 *  - install state per tier (here in memory; PocketPal checks files on disk)
 *  - lazy model "load" on first transcribe, "release" to free it
 *  - cancelTranscription() makes an in-flight transcribe resolve to ''
 * It ignores the audio content and returns canned sentences.
 */
export class MockAsrEngine implements AsrEngine {
  private installed = new Set<AsrTier>();
  private loadedTier: AsrTier | null = null;
  private abort: (() => void) | null = null;
  private phraseIndex = 0;

  async isInstalled(tier: AsrTier): Promise<boolean> {
    return this.installed.has(tier);
  }

  async downloadModel(
    tier: AsrTier,
    onProgress?: AsrProgressCallback,
  ): Promise<void> {
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      await sleep(DOWNLOAD_MS / steps);
      if (mockConfig.failDownload && i === 5) {
        throw new Error(`Failed to download ${ASR_TIERS[tier].label} (mock)`);
      }
      onProgress?.(i / steps);
    }
    // Like PocketPal's version sentinel: mark installed only as the last step.
    this.installed.add(tier);
  }

  async deleteModel(tier: AsrTier): Promise<void> {
    if (this.loadedTier === tier) {
      await this.release();
    }
    this.installed.delete(tier);
  }

  async transcribe(
    _pcmBase64Int16: string,
    opts: {tier: AsrTier; language?: string; prompt?: string},
  ): Promise<AsrTranscript> {
    const {tier} = opts;
    if (!this.installed.has(tier)) {
      throw new Error(`ASR model not installed for tier ${tier}`);
    }
    if (this.loadedTier !== tier) {
      await sleep(MODEL_LOAD_MS); // pretend initWhisper()
      this.loadedTier = tier;
    }
    const aborted = await this.abortableSleep(DECODE_MS);
    if (aborted) {
      return {text: '', language: ''};
    }
    if (mockConfig.failTranscribe) {
      throw new Error('Mock transcription failure');
    }
    const text = PHRASES[this.phraseIndex++ % PHRASES.length] as string;
    return {text, language: opts.language ?? 'en'};
  }

  async cancelTranscription(): Promise<void> {
    this.abort?.();
  }

  async release(): Promise<void> {
    this.abort?.();
    this.loadedTier = null;
  }

  /** Resolves true if cancelTranscription() cut it short. */
  private abortableSleep(ms: number): Promise<boolean> {
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.abort = null;
        resolve(false);
      }, ms);
      this.abort = () => {
        clearTimeout(timer);
        this.abort = null;
        resolve(true);
      };
    });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export const mockAsrEngine = new MockAsrEngine();
