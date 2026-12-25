/**
 * Headless check of the capture pipeline with the MOCK mic and engine
 * (no React Native needed):
 *   fake mic -> SpeechSegmenter -> energyVad -> MockAsrEngine
 * Run:  npx tsx scripts/pipeline-test.ts
 */
import {toByteArray, fromByteArray} from 'base64-js';

// Imports the mock pieces directly (not the index, which now loads
// whisper.rn and React Native and can't run in plain Node).
import {energyVad, int16PcmToFloat32} from '../src/services/asr/energyVad';
import {SpeechSegmenter} from '../src/services/asr/speechSegmenter';
import {mockAsrEngine as asrEngine} from '../src/services/asr/engines/mock';
import {mockAudioSource} from '../src/services/asr/mockAudioSource';

const assert = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('ok  -', msg);
};

async function main() {
  // 1. VAD: silence is rejected, a tone is accepted.
  const silence = new Float32Array(16_000);
  const tone = Float32Array.from({length: 16_000}, (_, i) =>
    0.2 * Math.sin((2 * Math.PI * 200 * i) / 16_000),
  );
  assert(!energyVad(silence).passed, 'VAD rejects silence');
  assert(energyVad(tone).passed, 'VAD accepts speech-like audio');

  // 2. Engine: must be installed first, then transcribes.
  let threw = false;
  try {
    await asrEngine.transcribe('', {tier: 'base'});
  } catch {
    threw = true;
  }
  assert(threw, 'transcribe throws when model not installed');
  await asrEngine.downloadModel('base');
  assert(await asrEngine.isInstalled('base'), 'download marks tier installed');

  // 3. Live pipeline for ~8 s of fake audio.
  const segments: Uint8Array[] = [];
  // Short segment lengths so the 8 s run yields several segments.
  const segmenter = new SpeechSegmenter(pcm => segments.push(pcm), {
    minSegmentMs: 2_000,
    maxSegmentMs: 6_000,
  });
  const sub = mockAudioSource.on('data', chunk =>
    segmenter.push(toByteArray(chunk)),
  );
  mockAudioSource.start();
  await new Promise(r => setTimeout(r, 8000));
  await mockAudioSource.stop();
  sub.remove();
  const tail = segmenter.flush();
  if (tail) {
    segments.push(tail);
  }
  assert(segments.length >= 2, `segmenter produced ${segments.length} segments`);

  const texts: string[] = [];
  for (const seg of segments) {
    if (!energyVad(int16PcmToFloat32(seg)).passed) {
      continue;
    }
    const {text} = await asrEngine.transcribe(fromByteArray(seg), {
      tier: 'base',
    });
    texts.push(text);
  }
  assert(texts.length >= 2, 'each voiced segment was transcribed');
  console.log('\nTranscript:', texts.join(' '));
}

main();
