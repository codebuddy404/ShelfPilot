import {fromByteArray} from 'base64-js';

import {ASR_CHUNK_BYTES, ASR_CHUNK_MS, ASR_SAMPLE_RATE} from './constants';
import {mockConfig} from './mockConfig';

type DataListener = (chunkBase64: string) => void;

/**
 * Stand-in for `@fugood/react-native-audio-pcm-stream` (`AudioRecord`).
 * Same shape: init() -> on('data') -> start() -> stop(). Each 'data' event is
 * a base64 string of 50 ms of 16 kHz mono signed-16-bit PCM.
 *
 * Instead of a microphone it synthesizes audio: a tone burst for "speech" and
 * faint noise for "silence", following the pattern in mockConfig. That lets
 * the real VAD and segmenter code run on realistic-looking data.
 */
export class MockAudioSource {
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<DataListener>();
  private elapsedMs = 0;
  private sampleIndex = 0;

  async init(_opts?: Record<string, unknown>): Promise<void> {
    // The real init() can throw if the audio session can't start.
  }

  on(event: 'data', cb: DataListener): {remove: () => void} {
    if (event !== 'data') {
      return {remove: () => {}};
    }
    this.listeners.add(cb);
    return {remove: () => this.listeners.delete(cb)};
  }

  start(): void {
    this.stopTimer();
    this.elapsedMs = 0;
    this.sampleIndex = 0;
    this.timer = setInterval(() => {
      if (!mockConfig.micAvailable) {
        return; // dead mic: no chunks at all
      }
      const speaking = this.isSpeakingAt(this.elapsedMs);
      this.elapsedMs += ASR_CHUNK_MS;
      const b64 = fromByteArray(this.makeChunk(speaking));
      this.listeners.forEach(cb => cb(b64));
    }, ASR_CHUNK_MS);
  }

  async stop(): Promise<void> {
    this.stopTimer();
  }

  private stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private isSpeakingAt(ms: number): boolean {
    const {initialSilenceMs, speakMs, pauseMs} = mockConfig;
    if (ms < initialSilenceMs) {
      return false;
    }
    return (ms - initialSilenceMs) % (speakMs + pauseMs) < speakMs;
  }

  private makeChunk(speaking: boolean): Uint8Array {
    const samples = ASR_CHUNK_BYTES / 2;
    const out = new Uint8Array(ASR_CHUNK_BYTES);
    const amp = speaking ? 0.15 + Math.random() * 0.15 : 0.001;
    for (let i = 0; i < samples; i++) {
      const t = this.sampleIndex++ / ASR_SAMPLE_RATE;
      const noise = (Math.random() * 2 - 1) * amp * 0.3;
      const tone = speaking ? amp * Math.sin(2 * Math.PI * 180 * t) : 0;
      const v = Math.max(-1, Math.min(1, tone + noise));
      const int16 = Math.round(v * 0x7fff);
      out[i * 2] = int16 & 0xff; // eslint-disable-line no-bitwise
      out[i * 2 + 1] = (int16 >> 8) & 0xff; // eslint-disable-line no-bitwise
    }
    return out;
  }
}

export const mockAudioSource = new MockAudioSource();
