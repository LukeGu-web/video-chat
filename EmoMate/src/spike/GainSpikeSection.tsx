/**
 * THROWAWAY SPIKE (branch spike/offline-gain) - not for merging as is.
 *
 * Question: can native playback (expo-audio) of a WAV amplified in JS before
 * playback be as loud as the current WebView GainNode 3x path?
 *
 * All modes play the same Fish Audio WAV (one synthesis, reused), in playback mode
 * (allowsRecording false, speaker), exactly like FishAudioProvider does today:
 *   A    WebView GainNode 3x (current path)
 *   N1   native, no gain                        -> native baseline
 *   H3   native, x3 hard clip (same math as A)   -> is the native output stage the limit?
 *   L3   native, x3 look-ahead limiter
 *   L4   native, x4 limiter
 *   L5   native, x5 limiter
 *   A/L3 A, then L3 after a short pause         -> side by side
 *
 * Normal listening is muted for the duration of a run and restored afterwards.
 * Logs use the "Spike" tag: DEBUG_TAGS=Spike npm run debug
 */
import React, { useRef, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { createAudioPlayer } from 'expo-audio';
import { synthesizeWithFishAudio } from '../capabilities/speak/fishAudioAPI';
import { amplifiedAudioBridge, AUDIO_GAIN } from '../capabilities/speak/providers/amplifiedAudioBridge';
import { amplifyWav, GainOptions, GainStats } from '../capabilities/speak/offlineGain';
import { audioModeManager } from '../utils/audioModeManager';
import { useListeningStore } from '../store/listeningStore';
import { debugLog } from '../utils/debug';

const SENTENCE =
  '今天天气特别好，我们一起去公园散步吧。那里有很多漂亮的郁金香，还有一只小白狗在草地上跑来跑去。';

type Mode = 'A' | 'N1' | 'H3' | 'L3' | 'L4' | 'L5' | 'A/L3';

const NATIVE_GAIN: Record<Exclude<Mode, 'A' | 'A/L3'>, GainOptions> = {
  N1: { gain: 1, mode: 'hard' },
  H3: { gain: 3, mode: 'hard' },
  L3: { gain: 3, mode: 'limiter' },
  L4: { gain: 4, mode: 'limiter' },
  L5: { gain: 5, mode: 'limiter' },
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (msg: string) => debugLog('Spike', msg);
const db = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '-inf');

export const GainSpikeSection: React.FC = () => {
  const [running, setRunning] = useState<Mode | null>(null);
  const [status, setStatus] = useState('—');
  const sourceUriRef = useRef<string | null>(null);
  const amplifiedRef = useRef<Map<string, { uri: string; stats: GainStats; ms: number }>>(new Map());

  const getSourceWav = async (): Promise<string> => {
    if (sourceUriRef.current) return sourceUriRef.current;
    const t0 = Date.now();
    const result = await synthesizeWithFishAudio(SENTENCE, { format: 'wav' });
    log(`synthesized wav in ${Date.now() - t0}ms: ${result.audioUri}`);
    sourceUriRef.current = result.audioUri;
    return result.audioUri;
  };

  const getAmplified = async (mode: keyof typeof NATIVE_GAIN) => {
    const cached = amplifiedRef.current.get(mode);
    if (cached) return cached;
    const src = await getSourceWav();
    const input = await new File(src).bytes();
    const t0 = Date.now();
    const { bytes, stats } = amplifyWav(input, NATIVE_GAIN[mode]);
    const ms = Date.now() - t0;
    const out = new File(Paths.cache, `gain_spike_${mode}_${Date.now()}.wav`);
    out.create();
    await out.write(bytes);
    const entry = { uri: out.uri, stats, ms };
    amplifiedRef.current.set(mode, entry);
    log(
      `${mode}: dsp ${ms}ms, ${input.length}B in, input peak ${db(stats.inputPeakDb)} dBFS, ` +
        `output rms ${db(stats.outputRmsDb)} dBFS, limited ${(stats.limitedFraction * 100).toFixed(1)}%`
    );
    return entry;
  };

  const playWebView = async (uri: string) => {
    const base64 = await new File(uri).base64();
    await new Promise<void>((resolve) => {
      amplifiedAudioBridge.play(
        base64,
        AUDIO_GAIN,
        {
          onStart: () => log('A start'),
          onEnd: () => {
            log('A end');
            resolve();
          },
          onError: (err) => {
            log(`A error ${err.message}`);
            resolve();
          },
        },
        'audio/wav'
      );
    });
  };

  const playNative = async (uri: string) => {
    const player = createAudioPlayer(uri);
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = (why: string) => {
        if (done) return;
        done = true;
        log(`native ${why}`);
        sub.remove();
        resolve();
      };
      const sub = player.addListener('playbackStatusUpdate', (st) => {
        if (st.didJustFinish) finish('end');
      });
      player.play();
      // Safety net in case the finish event never comes
      setTimeout(() => finish('timeout'), 30000);
    });
    player.remove();
  };

  const playMode = async (mode: Exclude<Mode, 'A/L3'>) => {
    if (mode === 'A') {
      setStatus('A: WebView 3x');
      await playWebView(await getSourceWav());
      return;
    }
    const { uri, stats, ms } = await getAmplified(mode);
    setStatus(
      `${mode}: 峰值 ${db(stats.inputPeakDb)} → RMS ${db(stats.outputRmsDb)} dBFS, ` +
        `限幅 ${(stats.limitedFraction * 100).toFixed(0)}%, ${ms}ms`
    );
    await playNative(uri);
  };

  const run = async (mode: Mode) => {
    if (running) return;
    const store = useListeningStore.getState();
    const wasMuted = store.isMicMuted;
    setRunning(mode);
    try {
      if (!wasMuted) store.setMicMuted(true);
      await sleep(600);
      // Same audio session as FishAudioProvider.play
      await audioModeManager.setPlaybackMode();
      log(`===== ${mode} begin =====`);
      if (mode === 'A/L3') {
        await playMode('A');
        await sleep(800);
        await playMode('L3');
      } else {
        await playMode(mode);
      }
      log(`===== ${mode} end =====`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log(`run failed: ${msg}`);
      setStatus(`失败: ${msg}`);
    } finally {
      if (!wasMuted) useListeningStore.getState().setMicMuted(false);
      setRunning(null);
    }
  };

  const Button: React.FC<{ mode: Mode; label: string }> = ({ mode, label }) => (
    <TouchableOpacity
      onPress={() => run(mode)}
      disabled={running !== null}
      className={`px-2 py-1 rounded ${running === mode ? 'bg-orange-600' : 'bg-teal-700'}`}
    >
      <Text className='text-xs text-white'>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View>
      <View className='flex-row flex-wrap gap-1'>
        <Button mode='A' label='A 网页3x' />
        <Button mode='N1' label='N1 原生' />
        <Button mode='H3' label='H3 硬削3x' />
        <Button mode='L3' label='L3 限幅3x' />
        <Button mode='L4' label='L4 限幅4x' />
        <Button mode='L5' label='L5 限幅5x' />
        <Button mode='A/L3' label='A→L3 连播' />
      </View>
      <Text className='font-mono text-xs text-gray-100 mt-1' numberOfLines={3}>
        {running ? `播放中 ${running}… ` : ''}
        {status}
      </Text>
    </View>
  );
};
