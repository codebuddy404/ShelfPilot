export * from './constants';
export * from './types';
export {energyVad, inputLevel, int16PcmToFloat32} from './energyVad';
export {SpeechSegmenter} from './speechSegmenter';

import {whisperAsrEngine} from './engines/whisper';
import type {AsrEngine} from './types';

/**
 * THE swap point. The hook and store use only `asrEngine`.
 * Real Whisper is active. To go back to the fake engine (no model, no native
 * modules), import `mockAsrEngine` from './engines/mock' and use it here.
 */
export const asrEngine: AsrEngine = whisperAsrEngine;
