# Whisper Listening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Whisper small (whisper.rn) the recognizer of the continuous half-duplex listening loop, with Silero VAD end-of-speech detection, an auto-built natural-sentence prompt, an in-app Wi-Fi download of the model, and the iOS recognizer as fallback.

**Architecture:** A new `capabilities/listen/whisper/` module provides a recognizer hook with the exact interface of `useSpeechToText` (`UseSpeechToTextReturn`); a selector in `HomeScreen` picks Whisper or iOS between sessions, so `listeningMachine` / `speechFilter` / `useContinuousListening` stay unchanged. The session logic lives in a plain, dependency-injected controller (testable without native code); native calls (PCM mic, whisper.rn contexts, downloads) sit in thin wrappers.

**Tech Stack:** Expo SDK 58, React Native 0.88 (new arch), TypeScript 6 strict, zustand, react-native-mmkv, expo-file-system 58 (`File.createDownloadTask`), whisper.rn 0.7.4, @fugood/react-native-audio-pcm-stream 1.1.4, buffer 6, expo-network (SDK 58), jest-expo.

**Spec:** `docs/superpowers/specs/2026-12-18-whisper-listening-design.md` (read it; background in `2026-12-16-offline-asr-benchmark-design.md`, spike code on branch `spike/device-asr` under `src/spike/asr/` — `git show spike/device-asr:EmoMate/src/spike/asr/<file>`).

## Global Constraints

- Branch `feat/whisper-listening`; work in `EmoMate/`. Code comments in English; user-facing strings in Chinese.
- iOS only; builds only through EAS (`npm run build:dev`, profile `development`, app "Yume Dev"). Local Xcode is too old.
- Do not change behavior of `listeningMachine.ts`, `speechFilter.ts`, `useContinuousListening.ts`, `useSpeechToText.ts`.
- Import whisper.rn as `whisper.rn/index` and add to `tsconfig.json` `paths`: `"whisper.rn/index": ["./node_modules/whisper.rn/lib/typescript/index.d.ts"]` (its `exports` have no root entry; its `src` does not type-check).
- Models: `ggml-small-q5_1.bin` 190085487 bytes from `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin`; `ggml-silero-v5.1.2.bin` 885098 bytes from `https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin`; stored in `Documents/asr-models/`; a file of any other size counts as missing.
- Audio: 16 kHz mono PCM16, 100 ms chunks (`bufferSize` 3200 bytes).
- Values: end-of-speech silence 800 ms; VAD step ~300 ms over the last 1000 ms; speech start ≥ 250 ms of speech in the window; pre-roll 500 ms; max utterance 30 s (still transcribed and sent); trim padding 200 ms; beam 5; `useGpu: true`; at most 10 names and 10 brands in the prompt; 3 consecutive Whisper failures disable Whisper for the app run.
- Prompt wording: `我和 {names} 聊天时常说到 {brands}。`, without names `聊天时常说到 {brands}。`; names joined with `、`, brands joined with `、` and the last one with ` 和 ` (as in the device-tested sentence).
- Language: `zh` unless the user's last message is detected as English (`detectLanguage` from `utils/languageDetection.ts`), then `en`; never `auto`.
- Downloads only on Wi-Fi; pause + save resume state (MMKV) when the app goes to background or Wi-Fi drops; a crash/force-quit restarts the download.
- Deleting the model sets `userDeleted`: no automatic re-download until the user taps 下载 in settings. Account reset keeps the model (`clearAppFiles` already leaves `asr-models/` alone — keep it that way).
- Stop points: after Task 2 (audio-session device check) and at the end (device test) — report to the user; on audio-session failure or end-of-speech → text clearly over ~2.5 s or memory kills, stop and report, do not switch approach on your own.

## Review Focus

- A mic chunk that arrives after `stop()` must not leak into the next session — Task 7 test `ignores chunks after stop`.
- `stopListening` while Whisper is transcribing: exactly one session report, none duplicated — Task 7 test `stop during transcription publishes once`.
- Model deleted or Whisper disabled while a session is running (or the model becomes ready mid-session): the engine changes only at the next session — Task 8 test `does not switch while listening`.
- App backgrounded mid-capture (gates close): mic stopped and playback mode restored — Task 7 test `stop during capture stops the mic and restores playback`.
- Wi-Fi → cellular mid-download pauses and saves; Wi-Fi back resumes — Task 6 test `pauses on cellular, resumes on wifi`.

---

### Task 1: Packages, PCM helpers, mic stream

**Files:**
- Modify: `package.json`, `package-lock.json` (`npm install whisper.rn@0.7.4 @fugood/react-native-audio-pcm-stream@1.1.4 buffer@6` and `npx expo install expo-network`), `tsconfig.json` (path above)
- Create: `src/capabilities/listen/whisper/whisperConfig.ts`, `src/capabilities/listen/whisper/pcm.ts`, `src/capabilities/listen/whisper/micStream.ts`
- Test: `src/capabilities/listen/whisper/pcm.test.ts`

**Interfaces:**
- Produces (`whisperConfig.ts`): `SAMPLE_RATE = 16000`, `CHUNK_MS = 100`, `WHISPER_END_SILENCE_MS = 800`, `VAD_STEP_MS = 300`, `VAD_WINDOW_MS = 1000`, `MIN_SPEECH_MS = 250`, `PRE_ROLL_MS = 500`, `MAX_UTTERANCE_MS = 30000`, `TRIM_PAD_MS = 200`, `WHISPER_BEAM_SIZE = 5`, `MAX_PROMPT_NAMES = 10`, `MAX_PROMPT_BRANDS = 10`, `MAX_WHISPER_FAILURES = 3`.
- Produces (`pcm.ts`): `base64ToBytes(b64: string): Uint8Array`, `concatBytes(chunks: Uint8Array[]): Uint8Array`, `pcmDurationMs(pcm: Uint8Array): number`, `slicePcmMs(pcm: Uint8Array, startMs: number, endMs: number): Uint8Array` (clamped, whole samples), `tailPcmMs(pcm: Uint8Array, ms: number): Uint8Array`, `toArrayBuffer(bytes: Uint8Array): ArrayBuffer`. Copy from the spike's `wav.ts` (drop `pcmToWav`).
- Produces (`micStream.ts`): `startMic(onChunk: (bytes: Uint8Array) => void): Promise<void>` — `await audioModeManager.setRecordingMode()` then init + start the PCM stream; `stopMic(): Promise<void>` — stop the stream, remove the listener, `await audioModeManager.setPlaybackMode()`; both idempotent. Type the package locally as the spike's `recorder.ts` does.

- [ ] **Step 1: Write failing tests** in `pcm.test.ts`: `slicePcmMs(new Uint8Array(3200), 50, 1000).length === 1600`; slice lengths always even; `tailPcmMs(new Uint8Array(32000), 500).length === 16000`; `tailPcmMs` of a shorter buffer returns all of it; `concatBytes([a, b])` equals the joined bytes; `pcmDurationMs(new Uint8Array(32000)) === 1000`.
- [ ] **Step 2: Run** `npx jest src/capabilities/listen/whisper/pcm` — FAIL (module missing).
- [ ] **Step 3: Install packages, add the tsconfig path, implement the three files.**
- [ ] **Step 4: Run** `npx jest src/capabilities/listen/whisper/pcm && npx tsc --noEmit` — PASS, no type errors.
- [ ] **Step 5: Commit** `feat(listen): whisper packages, PCM helpers and mic stream`.

### Task 2: Audio-session check (device stop point)

**Files:**
- Create: `src/capabilities/listen/whisper/audioCycleCheck.ts`
- Modify: `src/components/TestPanel.tsx` (new prop + button), `src/screens/HomeScreen.tsx` (pass the prop)

**Interfaces:**
- Consumes: `startMic`, `stopMic` (Task 1); `smallTalkTTS.speak(text)` from `HomeScreen` (`useTTS`).
- Produces: `runAudioCycleCheck(speak: (text: string) => Promise<void>, cycles: number, log: (line: string) => void): Promise<void>` — per cycle: `startMic` 1.5 s (count chunks and bytes), `stopMic`, `speak('第N次，测试一下声音。')`, log chunk count and timings; catch and log errors per cycle (look for OSStatus 561017449). TestPanel gets `onAudioCycleCheck?: () => void` and a button "录音↔播放 ×10" (debug mode only — the panel is debug-only already).

- [ ] **Step 1: Implement** `audioCycleCheck.ts`, the TestPanel button and the HomeScreen prop (`runAudioCycleCheck(smallTalkTTS.speak, 10, (l) => debugLog('Whisper', l))`).
- [ ] **Step 2: Run** `npx tsc --noEmit && npx jest` — PASS.
- [ ] **Step 3: Commit** `chore(listen): debug audio-session cycle check`.
- [ ] **Step 4: Build** `npm run build:dev` (EAS, non-interactive) and give the user the install link.
- [ ] **Step 5: STOP — device check with the user** (`npm run debug`, button pressed with the home screen live: camera, WebView, listening): every cycle records chunks, TTS is as loud as before and comes from the speaker, lip sync runs, no `!pri`, and normal iOS listening still works afterwards. On any failure, report and wait for the user's decision.

### Task 3: VAD endpointer (pure)

**Files:**
- Create: `src/capabilities/listen/whisper/vadEndpointer.ts`
- Test: `src/capabilities/listen/whisper/vadEndpointer.test.ts`

**Interfaces:**
- Consumes: constants from `whisperConfig.ts`.
- Produces:
  - `interface WindowSpeech { speechMs: number; silenceAfterSpeechMs: number | null }` — speech inside the window and the time from the window's last speech end to the window end (null: no speech).
  - `summarizeWindow(segments: { t0: number; t1: number }[], windowMs: number): WindowSpeech` — segments in whisper.rn units (10 ms).
  - `interface VadEndpointerState { speechStarted: boolean; startedAtMs: number | null }`, `initialVadEndpointerState`.
  - `stepVadEndpointer(state, window: WindowSpeech, nowMs: number): { state: VadEndpointerState; event: 'none' | 'speech-start' | 'end' | 'max-length' }` — start when `speechMs >= MIN_SPEECH_MS`; after start, `end` when `silenceAfterSpeechMs === null || silenceAfterSpeechMs >= WHISPER_END_SILENCE_MS`; `max-length` when `nowMs - startedAtMs >= MAX_UTTERANCE_MS`.

- [ ] **Step 1: Write failing tests:** `summarizeWindow([{t0:10,t1:40}], 1000)` → `{ speechMs: 300, silenceAfterSpeechMs: 600 }`; `summarizeWindow([], 1000)` → `{ speechMs: 0, silenceAfterSpeechMs: null }`; 200 ms of speech does not start; 300 ms starts (`speech-start`); started + 700 ms silence → `none`; started + 800 ms → `end`; started + window without speech → `end`; never started + silence → `none` forever; started and still talking at +30000 ms → `max-length`.
- [ ] **Step 2: Run** `npx jest src/capabilities/listen/whisper/vadEndpointer` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(listen): VAD end-of-speech reducer`.

### Task 4: Prompt, brand list, language

**Files:**
- Create: `src/constants/asrVocabulary.ts`, `src/capabilities/listen/whisper/prompt.ts`
- Test: `src/capabilities/listen/whisper/prompt.test.ts`

**Interfaces:**
- Consumes: `Person` (`capabilities/people/types.ts`; name = `fields.name?.value` when it is a non-empty string and `state !== 'declined'`), `detectLanguage`, `SupportedLanguage`.
- Produces:
  - `ASR_BRANDS: readonly string[]` — ordered, starting `['GitHub', 'Claude', 'ChatGPT', 'Slack', 'David Jones', 'Costco', 'Uniqlo', 'Gmail', 'Notion', 'YouTube', 'iPhone', 'Google', 'Netflix', 'Amazon', 'Starbucks', "McDonald's", 'Airbnb', 'Spotify', 'Zoom', 'Excel', 'WhatsApp', 'Tesla', 'Nike', '小红书', '微信']`, header comment: edit this list to update the prompt.
  - `promptNames(people: Person[], max: number): string[]` — main user (`isMe`) first, then others by `max(lastMentionedAt ?? 0, updatedAt)` newest first, deduped, at most `max`.
  - `buildWhisperPrompt(people: Person[], brands: readonly string[], lang: SupportedLanguage): string` — wording from Global Constraints for `zh`; for `en`: `I often talk with {names} about {brands}.` / `I often talk about {brands}.`
  - `whisperLanguage(lastUserText: string | null): SupportedLanguage`.

- [ ] **Step 1: Write failing tests:** names order (me first, then recency), a declined or empty name skipped, 12 people → 10 names; `buildWhisperPrompt([me 'Luke', 'Tracy', 'Michael'], ['GitHub','Claude','Slack'], 'zh') === '我和 Luke、Tracy、Michael 聊天时常说到 GitHub、Claude 和 Slack。'`; no people → `'聊天时常说到 GitHub、Claude 和 Slack。'`; uses at most 10 brands from `ASR_BRANDS`; English form; `whisperLanguage(null) === 'zh'`, `whisperLanguage('what is this') === 'en'`, `whisperLanguage('用 GitHub 看看') === 'zh'`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(listen): whisper prompt from people and brand list`.

### Task 5: Hallucination guard and session codes

**Files:**
- Create: `src/capabilities/listen/whisper/hallucinations.ts`
- Modify: `src/capabilities/listen/speechErrors.ts` (only if the tests below fail; export `WHISPER_FAILED = 'whisper-failed'`, `MIC_FAILED = 'mic-failed'` from `whisperConfig.ts`)
- Test: `src/capabilities/listen/whisper/hallucinations.test.ts`, `src/capabilities/listen/speechErrors.test.ts` (add cases)

**Interfaces:**
- Produces: `isLikelyHallucination(text: string): boolean` — the rule is the builder's (spec §6): catch outro boilerplate, keep ordinary sentences.

- [ ] **Step 1: Write failing tests:** true for `请不吝点赞 订阅 转发 打赏 支持明镜与点点栏目`, `欢迎订阅我们的频道!`, `字幕by索兰娅`, `感谢观看`; false for `我订阅了一个新的播客`, `Slack上同事一直在找我`, `昨天我问了ChatGPT一个问题。`, `给这个视频点个赞吧`. In `speechErrors.test.ts`: `isHealthyEmptySession(5000, null) === true`; `isHealthyEmptySession(5000, 'whisper-failed') === false`; `isHealthyEmptySession(5000, 'mic-failed') === false`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(listen): whisper hallucination guard`.

### Task 6: Model files, download and store

**Files:**
- Create: `src/capabilities/listen/whisper/models.ts`, `src/capabilities/listen/whisper/engine.ts`, `src/capabilities/listen/whisper/modelPolicy.ts`, `src/capabilities/listen/whisper/whisperModelStore.ts`, `src/capabilities/listen/whisper/useWhisperModelLifecycle.ts`
- Modify: `App.tsx` (call `useWhisperModelLifecycle()`; start after the existing `initializeApp` warmups resolve)
- Test: `src/capabilities/listen/whisper/modelPolicy.test.ts`, `src/capabilities/listen/whisper/whisperModelStore.test.ts`

**Interfaces:**
- Produces (`models.ts`): `MODEL_FILES` (`whisper` and `vad` specs: url, fileName, bytes), `modelFile(id: 'whisper' | 'vad'): File`, `isModelPresent(id): boolean`, `modelPath(id): string` (no `file://`), `deleteModelFiles(): void`.
- Produces (`engine.ts`, thin whisper.rn wrapper, not unit-tested): `loadWhisper(): Promise<void>` (VAD `initWhisperVad` then `initWhisper({ filePath, useGpu: true })`, keeps both contexts; sets store `loading` → `ready` / `failed`), `releaseWhisper(): Promise<void>`, `detectSpeech(pcm: Uint8Array): Promise<{ t0: number; t1: number }[]>`, `transcribe(pcm: Uint8Array, opts: { prompt: string; language: SupportedLanguage }): Promise<string>` (`language`, `prompt`, `beamSize: WHISPER_BEAM_SIZE`).
- Produces (`modelPolicy.ts`): `nextModelAction(s: { filesPresent: boolean; onWifi: boolean; appActive: boolean; userDeleted: boolean; status: WhisperModelStatus }): 'load' | 'download' | 'resume' | 'pause' | 'none'`.
- Produces (`whisperModelStore.ts`, zustand + MMKV id `whisper-model` for `userDeleted` and the saved `DownloadPauseState`): `type WhisperModelStatus = 'missing' | 'downloading' | 'paused' | 'loading' | 'ready' | 'failed'`; state `{ status; progress: number /* 0..1 */; error: string | null; userDeleted: boolean; disabledForRun: boolean }`; actions `download(): Promise<void>`, `pause(): Promise<void>`, `markLoading()`, `markReady()`, `markFailed(reason: string)`, `deleteModel(): Promise<void>` (releases contexts via `releaseWhisper`, deletes files, sets `userDeleted`), `requestDownload()` (clears `userDeleted`, starts `download`), `disableForRun()`.
- Produces (`useWhisperModelLifecycle.ts`): the hook wires `expo-network` (`getNetworkStateAsync`, `addNetworkStateListener`; Wi-Fi = `type === NetworkStateType.WIFI`), `AppState`, and the store through `nextModelAction`; on `load` calls `loadWhisper()`.

- [ ] **Step 1: Write failing tests** for `nextModelAction`: files present + status missing → `load`; files missing + Wi-Fi + active + not deleted → `download` (or `resume` when status `paused`); downloading + not Wi-Fi → `pause`; downloading + background → `pause`; userDeleted → `none`; cellular + missing → `none`; ready → `none`. Store test (mock `expo-file-system` and `react-native-mmkv` like `actionLogStore.test.ts`): `pauses on cellular, resumes on wifi` — `download()` then `pause()` saves `savable()` state to MMKV, then `download()` resumes from it (`File.createDownloadTask` called with the saved state); a finished file of the wrong size → status `failed`, file deleted; `deleteModel()` sets `userDeleted` and it survives a store reload.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npx jest src/capabilities/listen/whisper && npx tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** `feat(listen): whisper model download and lifecycle`.

### Task 7: Whisper engine, session controller, recognizer hook

**Files:**
- Create: `src/capabilities/listen/whisper/whisperSession.ts`, `src/capabilities/listen/whisper/useWhisperSpeechToText.ts`, `src/capabilities/listen/whisper/index.ts`
- Modify: `src/capabilities/listen/index.ts` (export the whisper barrel)
- Test: `src/capabilities/listen/whisper/whisperSession.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 3, 4, 5, 6; `SessionReport` from `speechSessionTracker.ts`; `UseSpeechToTextReturn`, `SpeechSession` from `useSpeechToText.ts`; `usePeopleStore`, `useChatStore` (last `role === 'user'` message).
- Consumes from Task 6 `engine.ts`: `detectSpeech`, `transcribe`.
- Produces (`whisperSession.ts`):
  ```ts
  interface WhisperSessionDeps {
    startMic(onChunk: (b: Uint8Array) => void): Promise<void>;
    stopMic(): Promise<void>;
    detectSpeech(pcm: Uint8Array): Promise<{ t0: number; t1: number }[]>;
    transcribe(pcm: Uint8Array, opts: { prompt: string; language: SupportedLanguage }): Promise<string>;
    promptAndLanguage(): { prompt: string; language: SupportedLanguage };
    now(): number;
    setInterval(fn: () => void, ms: number): unknown; clearInterval(h: unknown): void;
    log(line: string): void;
  }
  createWhisperSession(deps, cb: { onStart(): void; onEnd(r: SessionReport): void }): { start(): void; stop(): void }
  ```
  Flow per spec §2: buffer with `PRE_ROLL_MS` before speech; every `VAD_STEP_MS` run `detectSpeech(tailPcmMs(buffer, VAD_WINDOW_MS))` (skip a tick while the previous one runs) → `summarizeWindow` → `stepVadEndpointer`; on `end`/`max-length`: `stopMic`, trim with one `detectSpeech` over the utterance (`TRIM_PAD_MS`), empty → transcript `''`; else `transcribe`; `isLikelyHallucination` → `''`; then `onEnd({ transcript, fatalError: false, durationMs, errorCode: null })`. Errors: transcription → `errorCode: 'whisper-failed'`, mic → `'mic-failed'`. `stop()` while capturing → `stopMic`, drop audio, `onEnd` with `''`; while transcribing → let it finish, `onEnd` once.
- Produces (`useWhisperSpeechToText.ts`): `useWhisperSpeechToText(): UseSpeechToTextReturn` — `isSupported` = store `status === 'ready' && !disabledForRun`; sets `transcript` and `lastSession` together on end; counts consecutive `whisper-failed` and calls `disableForRun()` at `MAX_WHISPER_FAILURES`; debug log tag `Whisper` (endpoint wait, VAD trim ms, transcription ms, language, prompt length, guard drops).

- [ ] **Step 1: Write failing tests** with fake deps and jest fake timers: `ends after speech then silence` (VAD fake returns speech for 1 s then none → one `onEnd` with the fake transcript, `stopMic` called once); `no speech keeps running` (5 s of silence → no `onEnd`); `max length still transcribes` (speech for 31 s → `onEnd` with text); `VAD-empty trim gives empty transcript`; `hallucination dropped` (transcribe returns `欢迎订阅我们的频道!` → transcript `''`); `transcription error reports whisper-failed`; `stop during capture stops the mic and restores playback` (`stopMic` called, `onEnd` with `''`, no `transcribe`); `stop during transcription publishes once`; `ignores chunks after stop` (a chunk delivered after `stop()` does not appear in the next session's audio); `passes prompt and language` from `promptAndLanguage()`.
- [ ] **Step 2: Run** `npx jest src/capabilities/listen/whisper/whisperSession` — FAIL.
- [ ] **Step 3: Implement** `whisperSession.ts`, then the hook.
- [ ] **Step 4: Run** `npx jest && npx tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** `feat(listen): whisper recognizer`.

### Task 8: Recognizer selection in the home screen

**Files:**
- Create: `src/capabilities/listen/recognizerSelection.ts`, `src/capabilities/listen/useRecognizer.ts`
- Modify: `src/screens/HomeScreen.tsx` (replace the direct `useSpeechToText()` call with `useRecognizer()`), `src/components/TestPanel.tsx` (line `识别: whisper | ios`)
- Test: `src/capabilities/listen/recognizerSelection.test.ts`

**Interfaces:**
- Produces: `type RecognizerKind = 'whisper' | 'ios'`; `pickRecognizer(current: RecognizerKind, whisperUsable: boolean, currentIsListening: boolean): RecognizerKind`; `useRecognizer(): UseSpeechToTextReturn & { kind: RecognizerKind }` (mounts both hooks, returns the chosen one; `isSupported` of the returned object is the chosen recognizer's, iOS's when falling back).

- [ ] **Step 1: Write failing tests:** idle + whisper usable → `whisper`; idle + not usable → `ios`; `does not switch while listening` (current `ios`, listening, whisper becomes usable → stays `ios`; current `whisper`, listening, whisper disabled → stays `whisper` until not listening).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement and wire HomeScreen + TestPanel.** **Step 4: Run** `npx jest && npx tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** `feat(listen): pick Whisper or iOS recognizer between sessions`.

### Task 9: Settings page

**Files:**
- Create: `src/screens/SpeechRecognitionScreen.tsx`
- Modify: `App.tsx` (route `SpeechRecognition`), `src/types/navigation.ts` (`SpeechRecognition: undefined` + nav prop type), `src/components/Header.tsx` (menu item `语音识别`, icon `🎙️`, all builds, before `API Key`), `src/screens/index.ts`
- Test: `src/screens/SpeechRecognitionScreen.test.tsx`

**Interfaces:**
- Consumes: `whisperModelStore` (Task 6): status, progress, `deleteModel`, `requestDownload`; `MODEL_FILES` sizes.
- Produces: page in the Gmail page's style: line "当前使用：Whisper 离线识别" or "当前使用：iOS 识别" + reason (`下载中 63%` / `已暂停，连上 Wi-Fi 后继续` / `加载中` / `出错：…` / `已删除`), size `约 191 MB`, button `删除模型` (confirm alert) when present, else `下载模型` (note: 仅在 Wi-Fi 下下载).

- [ ] **Step 1: Write failing tests** (React Native Testing Library, mocked store like `GmailScreen.test.tsx`): ready → shows `Whisper` and `删除模型`; downloading 0.63 → `下载中 63%`; userDeleted → `已删除` and `下载模型`, pressing it calls `requestDownload`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npx jest && npx tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** `feat(settings): speech recognition page`.

### Task 10: Docs, build, device test (stop point)

**Files:**
- Modify: `docs/OTHER_FEATURES.md` (listening section), `EmoMate/CLAUDE.md` (stack + continuous listening bullet), `../CLAUDE.md` (status + listening), `docs/TODO.md` (offline ASR item → done pending device test, with the device checklist)

- [ ] **Step 1: Update the docs** (behavior as built; no completion-percentage claims).
- [ ] **Step 2: Run** `npx jest && npx tsc --noEmit && SHOW_TEST_COMPONENTS=true npx expo export --platform ios --output-dir <scratch>` — PASS, bundle builds.
- [ ] **Step 3: Commit** `docs: Whisper listening`.
- [ ] **Step 4: Build** `npm run build:dev`; give the user the link.
- [ ] **Step 5: STOP — device test with the user** (spec "Testing → Device"): first launch on Wi-Fi downloads and switches without restart; cellular does not download; background / Wi-Fi drop resumes, force-quit restarts; spike sentences' brands and names in normal chat; ~1.7 s feel; fan/air conditioner on: turns still end; silence: nothing reaches 兰兰; many turns: TTS volume, speaker route, lip sync, no `!pri`; delete model → next turn uses iOS. Record results in the spec; merge only after the user's go.
