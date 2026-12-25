// @fugood/react-native-audio-pcm-stream ships its typings under the legacy
// module name `react-native-live-audio-stream`, so TypeScript can't resolve
// the real package name. Declare it here (same approach as PocketPal).
// It emits base64-encoded signed 16-bit PCM in 'data' events.
declare module '@fugood/react-native-audio-pcm-stream' {
  export interface PcmStreamOptions {
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    audioSource?: number;
    bufferSize?: number;
    wavFile?: string;
  }
  export interface PcmAudioRecord {
    init: (options: PcmStreamOptions) => void;
    start: () => void;
    stop: () => Promise<string>;
    on: (
      event: 'data',
      callback: (data: string) => void,
    ) => {remove: () => void};
  }
  const AudioRecord: PcmAudioRecord;
  export default AudioRecord;
}
