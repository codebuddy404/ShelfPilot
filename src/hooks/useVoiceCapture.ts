import {useCallback, useEffect, useRef} from 'react';
import {AppState, type AppStateStatus} from 'react-native';

import AudioRecord from '@fugood/react-native-audio-pcm-stream';
import {fromByteArray, toByteArray} from 'base64-js';
import {when} from 'mobx';

import {asrStore} from '../store';
import {
  ASR_BITS_PER_SAMPLE,
  ASR_CHANNELS,
  ASR_CHUNK_BYTES,
  ASR_LANGUAGE_MODES,
  ASR_LEVEL_CHUNKS,
  ASR_MAX_RECORD_MS,
  ASR_NO_AUDIO_MS,
  ASR_PROMPT_CHARS,
  ASR_SAMPLE_RATE,
  SpeechSegmenter,
  asrEngine,
  energyVad,
  inputLevel,
  int16PcmToFloat32,
} from '../services/asr';
import {ensureMicPermission} from '../utils/micPermission';

interface UseVoiceCaptureOptions {
  /** Called with the final transcript. Append to the composer, never auto-send. */
  onTranscript: (text: string) => void;
}

interface UseVoiceCaptureReturn {
  start: () => void;
  stop: () => void;
  cancel: () => void;
}

/**
 * Tap-to-start / tap-to-stop voice capture. Same structure as PocketPal's
 * useVoiceCapture, minus the memory-fit check and the "wait for chat" logic.
 *
 * Pipeline:  mic chunks -> SpeechSegmenter (cut at pauses)
 *            -> energyVad (skip silence) -> engine.transcribe -> text
 */
export function useVoiceCapture(
  options: UseVoiceCaptureOptions,
): UseVoiceCaptureReturn {
  const {onTranscript} = options;

  const recordingRef = useRef(false);
  // Only the instance that started a capture cancels it on unmount.
  const ownsCaptureRef = useRef(false);
  // Bumped by start, cancel and unmount. Work from an older session drops its
  // result instead of touching capture state.
  const sessionRef = useRef(0);
  const segmenterRef = useRef<SpeechSegmenter | null>(null);
  // Segments are transcribed one at a time, in order.
  const engineQueueRef = useRef<Promise<void>>(Promise.resolve());
  const textsRef = useRef<string[]>([]);
  const failedRef = useRef(false);
  const listenerRef = useRef<{remove: () => void} | null>(null);
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noAudioTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const enqueueEngine = useCallback((work: () => Promise<void>) => {
    engineQueueRef.current = engineQueueRef.current.then(work).catch(err => {
      console.warn('[useVoiceCapture] engine work failed:', err);
    });
  }, []);

  const releaseEngine = useCallback(() => {
    enqueueEngine(() => asrEngine.release());
  }, [enqueueEngine]);

  const transcribeSegment = useCallback(
    (pcm: Uint8Array, session: number) => {
      enqueueEngine(async () => {
        if (session !== sessionRef.current) {
          return;
        }
        // Whisper hallucinates on silence: never decode a silent segment.
        if (!energyVad(int16PcmToFloat32(pcm)).passed) {
          return;
        }
        // The seed prompt steers the script (e.g. Roman-letter Hinglish);
        // earlier text is added so segments read as one passage.
        const mode = ASR_LANGUAGE_MODES[asrStore.languageMode];
        const prior = textsRef.current.join(' ').slice(-ASR_PROMPT_CHARS);
        const prompt = [mode.seedPrompt, prior].filter(Boolean).join(' ');
        const language = mode.language ?? asrStore.spokenLanguage ?? undefined;
        try {
          const {text, language: detected} = await asrEngine.transcribe(
            fromByteArray(pcm),
            {
              tier: asrStore.selectedTier,
              language,
              prompt: prompt || undefined,
            },
          );
          if (session === sessionRef.current && text.length > 0) {
            textsRef.current.push(text);
            // Auto mode: lock to what the first segment was detected as,
            // for the rest of this recording only.
            if (!mode.language && !asrStore.spokenLanguage && detected) {
              asrStore.setSpokenLanguage(detected);
            }
          }
        } catch (err) {
          if (session === sessionRef.current) {
            console.warn('[useVoiceCapture] transcribe failed:', err);
            failedRef.current = true;
          }
        }
      });
    },
    [enqueueEngine],
  );

  const teardownCapture = useCallback(() => {
    recordingRef.current = false;
    if (maxTimerRef.current) {
      clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (noAudioTimerRef.current) {
      clearTimeout(noAudioTimerRef.current);
      noAudioTimerRef.current = null;
    }
    listenerRef.current?.remove();
    listenerRef.current = null;
    Promise.resolve(AudioRecord.stop()).catch(() => {});
  }, []);

  const finish = useCallback(
    async (session: number) => {
      if (!recordingRef.current || session !== sessionRef.current) {
        return;
      }
      teardownCapture();
      // Whatever audio is left after the last pause is the final segment.
      const tail = segmenterRef.current?.flush();
      segmenterRef.current = null;
      if (tail) {
        transcribeSegment(tail, session);
      }

      asrStore.setCaptureState('transcribing');
      await engineQueueRef.current;
      if (session !== sessionRef.current) {
        return;
      }
      releaseEngine();
      const text = textsRef.current.join(' ');
      if (failedRef.current && text.length === 0) {
        asrStore.setError('transcribe_failed');
        return;
      }
      asrStore.resetCapture();
      if (text.length > 0) {
        onTranscriptRef.current(text);
      }
      if (failedRef.current) {
        asrStore.setError('transcript_partial');
      }
    },
    [releaseEngine, teardownCapture, transcribeSegment],
  );

  const start = useCallback(() => {
    if (!asrStore.asrAvailable || !asrStore.isSelectedTierReady) {
      return;
    }
    // Ignore a re-entrant start; 'error' is a resting state so retry is fine.
    if (
      recordingRef.current ||
      (asrStore.captureState !== 'idle' && asrStore.captureState !== 'error')
    ) {
      return;
    }
    const session = ++sessionRef.current;
    asrStore.setCaptureState('requesting_perm');
    ownsCaptureRef.current = true;
    when(
      () =>
        asrStore.captureState === 'idle' || asrStore.captureState === 'error',
      () => {
        ownsCaptureRef.current = false;
      },
    );
    (async () => {
      let permission;
      try {
        permission = await ensureMicPermission();
      } catch (err) {
        console.warn('[useVoiceCapture] permission check failed:', err);
        permission = 'denied' as const;
      }
      if (session !== sessionRef.current) {
        return;
      }
      if (permission === 'blocked') {
        asrStore.setError('permission_blocked');
        return;
      }
      if (permission !== 'granted') {
        asrStore.setError('permission_denied');
        return;
      }
      try {
        await AudioRecord.init({
          sampleRate: ASR_SAMPLE_RATE,
          channels: ASR_CHANNELS,
          bitsPerSample: ASR_BITS_PER_SAMPLE,
          bufferSize: ASR_CHUNK_BYTES,
          wavFile: '',
        });
      } catch (err) {
        console.warn('[useVoiceCapture] audio init failed:', err);
        if (session === sessionRef.current) {
          asrStore.setError('transcribe_failed');
        }
        return;
      }
      if (session !== sessionRef.current) {
        return;
      }
      textsRef.current = [];
      failedRef.current = false;
      asrStore.setSpokenLanguage(null); // never carry a language between takes
      segmenterRef.current = new SpeechSegmenter(pcm =>
        transcribeSegment(pcm, session),
      );
      recordingRef.current = true;
      let chunkCount = 0;
      let peakLevel = 0;
      listenerRef.current = AudioRecord.on('data', (chunk: string) => {
        if (!recordingRef.current) {
          return;
        }
        const bytes = toByteArray(chunk);
        segmenterRef.current?.push(bytes);
        peakLevel = Math.max(peakLevel, inputLevel(int16PcmToFloat32(bytes)));
        if (++chunkCount % ASR_LEVEL_CHUNKS === 0) {
          asrStore.pushInputLevel(peakLevel);
          peakLevel = 0;
        }
      });
      AudioRecord.start();
      asrStore.setCaptureState('recording');
      // Hitting the cap ends capture as if the user tapped stop.
      maxTimerRef.current = setTimeout(() => {
        finish(session).catch(() => {});
      }, ASR_MAX_RECORD_MS);
      // No chunks at all => the mic is dead (silence still delivers chunks).
      noAudioTimerRef.current = setTimeout(() => {
        noAudioTimerRef.current = null;
        if (chunkCount === 0 && session === sessionRef.current) {
          teardownCapture();
          segmenterRef.current = null;
          asrStore.setError('mic_unavailable');
        }
      }, ASR_NO_AUDIO_MS);
    })();
  }, [finish, teardownCapture, transcribeSegment]);

  const stop = useCallback(() => {
    finish(sessionRef.current).catch(() => {});
  }, [finish]);

  const cancel = useCallback(() => {
    sessionRef.current++;
    if (recordingRef.current) {
      teardownCapture();
    }
    segmenterRef.current = null;
    asrEngine.cancelTranscription().catch(err => {
      console.warn('[useVoiceCapture] cancel transcription failed:', err);
    });
    releaseEngine();
    asrStore.resetCapture();
  }, [releaseEngine, teardownCapture]);

  // Never leak the mic: stop on background, cancel on unmount.
  useEffect(() => {
    const session = sessionRef;
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'background' && recordingRef.current) {
        stop();
      }
    });
    return () => {
      sub.remove();
      if (recordingRef.current || ownsCaptureRef.current) {
        cancel();
      } else {
        session.current++;
      }
    };
  }, [cancel, stop]);

  return {start, stop, cancel};
}
