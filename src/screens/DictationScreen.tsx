import React, {useEffect, useState} from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {observer} from 'mobx-react-lite';

import {asrStore} from '../store';
import {
  ASR_LANGUAGE_MODES,
  ASR_LANGUAGE_ORDER,
  ASR_MAX_RECORD_MS,
  ASR_RECORD_WARNING_MS,
  ASR_TIERS,
  ASR_TIER_ORDER,
} from '../services/asr';
import type {AsrErrorKind} from '../services/asr';
import {useVoiceCapture} from '../hooks/useVoiceCapture';
import {openMicSettings} from '../utils/micPermission';

const ERROR_TEXT: Record<AsrErrorKind, string> = {
  permission_denied: 'Microphone permission was denied. Tap the mic to retry.',
  permission_blocked:
    'Microphone access is blocked. Enable it in Settings, then retry.',
  transcribe_failed: 'Could not transcribe the audio. Please try again.',
  not_installed: 'The speech model is not installed.',
  mic_unavailable: 'No audio from the microphone. Check your mic and retry.',
  transcript_partial: 'Part of the recording could not be transcribed.',
};

const mmss = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const mb = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;

// ---------------------------------------------------------------- waveform

const Waveform = observer(() => (
  <View style={styles.wave}>
    {asrStore.inputLevels.map((level, i) => (
      <View
        key={i}
        style={[styles.waveBar, {height: 4 + Math.round(level * 32)}]}
      />
    ))}
  </View>
));

// ------------------------------------------------------------ recording UI

const RecordingTimer = observer(() => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const started = asrStore.recordStartedAt;
  const elapsed = started ? now - started : 0;
  const nearCap = elapsed >= ASR_MAX_RECORD_MS - ASR_RECORD_WARNING_MS;
  return (
    <Text style={[styles.timer, nearCap && styles.timerWarn]}>
      {mmss(elapsed)}
    </Text>
  );
});

// ---------------------------------------------------------- language picker

const LanguagePicker = observer(() => {
  const locked =
    asrStore.captureState === 'recording' ||
    asrStore.captureState === 'transcribing';
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Language you will speak</Text>
      <View style={styles.row}>
        {ASR_LANGUAGE_ORDER.map(m => (
          <Pressable
            key={m}
            disabled={locked}
            onPress={() => asrStore.setLanguageMode(m)}
            style={[
              styles.chip,
              asrStore.languageMode === m && styles.chipOn,
              locked && styles.micBtnOff,
            ]}>
            <Text
              style={
                asrStore.languageMode === m
                  ? styles.chipTextOn
                  : styles.chipText
              }>
              {ASR_LANGUAGE_MODES[m].label}
            </Text>
          </Pressable>
        ))}
      </View>
      {asrStore.languageMode === 'hinglish' && (
        <Text style={styles.muted}>
          Hindi and English mixed, written in Roman letters. Works best with the
          Small or Large turbo model.
        </Text>
      )}
    </View>
  );
});

// ------------------------------------------------------------- model setup

const ModelSetup = observer(() => {
  const tier = asrStore.selectedTier;
  const state = asrStore.tierState[tier];
  const manifest = ASR_TIERS[tier];
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Speech model</Text>
      <View style={styles.row}>
        {ASR_TIER_ORDER.map(t => (
          <Pressable
            key={t}
            onPress={() => asrStore.selectTier(t)}
            style={[styles.chip, t === tier && styles.chipOn]}>
            <Text style={t === tier ? styles.chipTextOn : styles.chipText}>
              {ASR_TIERS[t].label}
              {asrStore.tierState[t] === 'ready' ? ' ✓' : ''}
            </Text>
          </Pressable>
        ))}
      </View>
      {state === 'ready' ? (
        <Pressable onPress={() => asrStore.deleteModel(tier)}>
          <Text style={styles.link}>Delete {manifest.label} model</Text>
        </Pressable>
      ) : state === 'downloading' ? (
        <Text style={styles.muted}>
          Downloading… {Math.round(asrStore.downloadProgress[tier] * 100)}%
        </Text>
      ) : (
        <View>
          <Pressable
            style={styles.primaryBtn}
            onPress={() => asrStore.downloadModel(tier)}>
            <Text style={styles.primaryBtnText}>
              Download {manifest.label} ({mb(manifest.estimatedBytes)})
            </Text>
          </Pressable>
          {state === 'error' && (
            <Text style={styles.error}>{asrStore.downloadError[tier]}</Text>
          )}
        </View>
      )}
    </View>
  );
});

// ------------------------------------------------------------------ screen

export const DictationScreen = observer(() => {
  const [text, setText] = useState('');

  useEffect(() => {
    asrStore.init();
  }, []);

  // The transcript is appended to the composer, never sent automatically.
  const {start, stop, cancel} = useVoiceCapture({
    onTranscript: t => setText(prev => (prev ? `${prev} ${t}` : t)),
  });

  const state = asrStore.captureState;
  const busy = state === 'requesting_perm' || state === 'transcribing';
  const recording = state === 'recording';
  const ready = asrStore.isSelectedTierReady;

  const onMicPress = () => (recording ? stop() : start());

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Voice to text</Text>

        <ModelSetup />
        <LanguagePicker />

        <View style={styles.composer}>
          <TextInput
            style={styles.input}
            multiline
            value={text}
            onChangeText={setText}
            placeholder="Type, or tap the mic and talk…"
            editable={!recording}
          />
          <View style={styles.composerFooter}>
            {recording ? (
              <View style={styles.flex}>
                <Waveform />
              </View>
            ) : (
              <Text style={[styles.muted, styles.flex]}>
                {state === 'requesting_perm'
                  ? 'Requesting microphone…'
                  : state === 'transcribing'
                  ? 'Transcribing…'
                  : ready
                  ? 'Ready'
                  : 'Download a model to enable the mic'}
              </Text>
            )}
            {recording && <RecordingTimer />}
            {(recording || busy) && (
              <Pressable onPress={cancel} style={styles.cancelBtn}>
                <Text style={styles.link}>Cancel</Text>
              </Pressable>
            )}
            <Pressable
              onPress={onMicPress}
              disabled={busy || !ready}
              style={[
                styles.micBtn,
                recording && styles.micBtnRec,
                (busy || !ready) && styles.micBtnOff,
              ]}>
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.micText}>{recording ? '■' : '🎤'}</Text>
              )}
            </Pressable>
          </View>
        </View>

        {state === 'error' && asrStore.errorKind && (
          <View style={styles.errorBox}>
            <Text style={styles.error}>{ERROR_TEXT[asrStore.errorKind]}</Text>
            <View style={styles.row}>
              {asrStore.errorKind === 'permission_blocked' && (
                <Pressable onPress={openMicSettings}>
                  <Text style={styles.link}>Open settings</Text>
                </Pressable>
              )}
              <Pressable onPress={() => asrStore.resetCapture()}>
                <Text style={styles.link}>Dismiss</Text>
              </Pressable>
            </View>
          </View>
        )}

      </ScrollView>
    </KeyboardAvoidingView>
  );
});

const styles = StyleSheet.create({
  flex: {flex: 1},
  content: {padding: 20, paddingTop: 56, gap: 16},
  title: {fontSize: 22, fontWeight: '700'},
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#bbb',
    borderRadius: 12,
    padding: 14,
    gap: 10,
  },
  cardTitle: {fontWeight: '600'},
  row: {flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center'},
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#999',
  },
  chipOn: {backgroundColor: '#2a6', borderColor: '#2a6'},
  chipText: {color: '#333'},
  chipTextOn: {color: '#fff'},
  primaryBtn: {
    backgroundColor: '#2a6',
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryBtnText: {color: '#fff', fontWeight: '600'},
  muted: {color: '#777'},
  link: {color: '#27c'},
  error: {color: '#c33'},
  errorBox: {
    backgroundColor: '#fdecec',
    padding: 12,
    borderRadius: 10,
    gap: 8,
  },
  composer: {
    borderWidth: 1,
    borderColor: '#999',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  input: {minHeight: 90, textAlignVertical: 'top', fontSize: 16},
  composerFooter: {flexDirection: 'row', alignItems: 'center', gap: 10},
  wave: {flexDirection: 'row', alignItems: 'center', gap: 2, height: 40},
  waveBar: {width: 3, borderRadius: 2, backgroundColor: '#d33'},
  timer: {fontVariant: ['tabular-nums']},
  timerWarn: {color: '#c33', fontWeight: '700'},
  cancelBtn: {paddingHorizontal: 6},
  micBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#2a6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnRec: {backgroundColor: '#d33'},
  micBtnOff: {opacity: 0.4},
  micText: {color: '#fff', fontSize: 20},
});
