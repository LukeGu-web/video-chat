# Whisper in continuous listening — design

Date: 2026-12-18. Status: approved by the user 2026-12-18.
Background: `2026-12-16-offline-asr-benchmark-design.md` (Mac bake-off, prompt pre-check, device results). Spike code: branch `spike/device-asr`, `src/spike/asr/` (not merged; reuse what helps).

## Intent

The iOS on-device recognizer (expo-speech-recognition, `zh-CN`, on-device only) mishears mixed Chinese/English brand and person names (David Jones → `DV Jones`, GitHub → `g哈`). Those names are what the user cares about most. On the user's iPhone, Whisper small (whisper.rn, Metal) with a short natural-sentence prompt got every brand right, ~1.7 s from end of speech to text, which is in the same range as today. This change makes Whisper the recognizer of the continuous half-duplex listening loop, with the iOS recognizer as the fallback.

## Goals

- Brand and person names in mixed speech come out right in everyday conversation with 兰兰.
- End of speech → text stays around today's (~1.7 s with an 800 ms end-of-speech wait).
- Works for every user and every build (TestFlight included) without setup: the model downloads itself.
- Listening keeps working before the model is there, while it loads, and if Whisper fails.

## Non-goals

- Full duplex / barge-in (paused, see `project_full_duplex`).
- Live (interim) text while the user speaks: nothing in the app shows it today.
- A user-editable word list. Names come from people memory, brands from a list in the repo.
- SenseVoice or any second offline engine.
- Android.

## Anti-goals (a failure even if it technically works)

- Text invented from silence or noise reaching 兰兰 (`欢迎订阅…`, `字幕by…`): she would answer something nobody said.
- Words from the prompt inserted into what the user said (`Slack、小红书一直在找我`).
- Listening that never ends a turn because the room is not silent (fan, air conditioner). A TV or other people talking may keep a turn going up to the 30 s cap, as today.
- Quieter or earpiece-routed TTS after switching back from recording (a problem this app has fought before, `project_audio_volume_fix`).
- A broken or half-downloaded model leaving the user with no listening at all.

## Decisions made with the user

- **Prompt words (A):** names from the "人物" memory plus a built-in list of common brands kept in the repo (updated by editing the list). No settings page for words, no brands mined from memory.
- **Model delivery (A):** every build carries the feature; the app downloads the model in the background on Wi-Fi at start, resumes interrupted downloads, and switches to Whisper by itself once the model is loaded. Until then, the iOS recognizer. The settings page shows progress and lets the user delete the model.
- **Build approach (1):** a JS recognizer with the same interface as `useSpeechToText`, Silero VAD for end-of-speech detection.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| 1. JS recognizer, Silero VAD decides end of speech (every ~300 ms on the last second of audio) | Robust to steady noise (VAD looks for a voice, not loudness); thresholds need tuning on the device; not tried in the spike | **Chosen** |
| 2. JS recognizer, energy endpointer from the spike | Already measured on the device; a fan or TV can keep it from ever ending a turn | Kept only for the level meter and as a fallback if VAD cannot load |
| 3. Native Swift module (capture + VAD + Whisper) | Finest audio-session control, lowest overhead; every change needs an EAS build because local Xcode is too old | Only if 1 hits an audio-session wall |

## Design

### 1. Recognizer interface and selection

- Name the existing return type of `useSpeechToText` (`UseSpeechToTextReturn`) as the recognizer interface: `isListening`, `transcript`, `error`, `startListening`, `stopListening`, `clearTranscript`, `isSupported`, `lastSession`.
- New `useWhisperSpeechToText()` implements it (in `capabilities/listen/whisper/`).
- A small selector hook in `HomeScreen` (or `capabilities/listen`) returns the Whisper recognizer when the model is loaded and Whisper is not disabled for this run, else the iOS one. It switches **only between sessions** (when the active recognizer is not listening), so a session never changes engine midway. Both hooks are mounted; only the active one is started.
- `listeningMachine.ts`, `speechFilter.ts` and `useContinuousListening.ts` need no behavior change. Whisper sessions never update `transcript` while listening, so the 1.2 s `endpoint` timer (iOS only) never fires for them; the Whisper recognizer sets `transcript` and `lastSession` together when a session ends.

### 2. One Whisper session

1. `startListening`: `audioModeManager.setRecordingMode()` first (so the manager knows the mic is on), then start the PCM stream (`@fugood/react-native-audio-pcm-stream`, 16 kHz mono PCM16, 100 ms chunks). Publish the same `start` bookkeeping as today (`speechSessionTracker`).
2. Chunks go into a buffer. Before speech starts, keep only a pre-roll of the last ~500 ms.
3. Every ~300 ms, run Silero VAD (`whisper.rn` `detectSpeechData`) on the last 1 s of audio. A pure reducer (`vadEndpointer.ts`, unit-tested) turns these window verdicts into events:
   - speech start: speech in the window for at least ~250 ms;
   - end: after speech started, no speech in the last 500 ms (`WHISPER_END_SILENCE_MS`; started at the spike's 800 ms, lowered after the device test, see Device results);
   - max length: force end at 30 s, Whisper's window (60 s was considered and dropped: a second window doubles recognition time and the prompt only steers the first window).
   Other voices in the room (TV, people talking) count as speech, like today with the iOS recognizer: a session forced to end at 30 s is still transcribed and sent (user's decision 2026-12-18; revisit only when a concrete need comes up, e.g. accepting speech only while a face is in view).
   A session without speech keeps running until `stopListening` (gates closed, AI busy); it does not end by itself, so there is no restart churn while the user is quiet.
4. On end: stop the PCM stream, `audioModeManager.setPlaybackMode()`, trim the utterance with VAD (200 ms padding; no speech → empty transcript), transcribe with Whisper (`language` from §5, `prompt` from §4, `beamSize: 1` after the device test; at most 30 s of audio), run the hallucination guard (§6), then publish `transcript` + `lastSession` together.
5. `stopListening` while capturing: stop the stream, drop the audio, publish an empty healthy session (the machine ignores it unless it is in `listening`). While transcribing: let the transcription finish (one Whisper call at a time) and publish it empty: the user muted, opened the menu or 兰兰 started talking, so the sentence is not sent (changed 2026-12-18 from publishing the text, which a quick mute → unmute let through). A `startListening` during the transcription starts the next session right after the publish.
6. Errors: a transcription or stream error ends the session with a non-fatal `errorCode` (`whisper-failed` / `mic-failed`), so the machine's backoff applies. Three failed Whisper sessions in a row disable Whisper for this app run and the selector falls back to the iOS recognizer. Microphone permission denied stays fatal, as today.

`isHealthyEmptySession` and `speechErrors.ts` must classify the new codes: a VAD-empty session is healthy, `whisper-failed` / `mic-failed` are failures.

### 3. Audio session

The PCM module sets PlayAndRecord + DefaultToSpeaker itself on start and does not reset it on stop. Calling `setRecordingMode()` before starting and `setPlaybackMode()` after stopping keeps `audioModeManager`'s view right, so `whenNotRecording()` (used before TTS playback) still works and playback gets `allowsRecording: false` (speaker, full volume). The device test must check, after many record → play → record cycles: TTS volume and route (speaker, not earpiece), WebView lip sync, no `!pri` (561017449) playback errors, and the camera keeps running.

### 4. Prompt

- `buildWhisperPrompt(people, brands, lang)` — pure, unit-tested — in `capabilities/listen/whisper/`.
- Names: the main user's name, then other people by `max(lastMentionedAt, updatedAt)`, newest first, at most 10 names in total. Primary name only, no aliases.
- Brands: `src/constants/asrVocabulary.ts`, an ordered list (most important first), at most 10 used. Starts from the bake-off vocabulary minus names: GitHub, Claude, ChatGPT, Slack, David Jones, Costco, Uniqlo, Gmail, Notion, YouTube, …; editing the file is how it gets updated.
- Wording follows the device-tested natural sentence: `我和 {names} 聊天时常说到 {brands}。`, without names `聊天时常说到 {brands}。`, with an English sentence when the language is English. Built at the start of each session (cheap), so new people count from the next turn.

### 5. Language

Whisper's `language` follows the conversation: `zh` unless the user's last message was detected as English (`utils/languageDetection.ts`), then `en`. Not `auto`: auto-detection risks reading mixed zh/en sentences as English.

### 6. Hallucination guard

VAD trimming is the main guard (device: both silent clips dropped). As a second line, drop a transcript that contains a known outro phrase (`订阅`, `点赞`, `字幕`, `明镜`, `感谢观看`, …) and is not plausibly what the user said: a short list in `whisper/hallucinations.ts`, unit-tested. The exact rule is the builder's call; it must not drop ordinary sentences that mention subscribing in passing more often than it catches inventions.

### 7. Model download and loading

- Files: Whisper small `ggml-small-q5_1.bin` (190,085,487 bytes) and Silero `ggml-silero-v5.1.2.bin` (885,098 bytes) from the Hugging Face URLs in the spike's `models.ts`, into `Documents/asr-models/`. A file of the wrong size counts as missing.
- At app start (after the existing warmups, not competing with the first reply), if a file is missing and the phone is on Wi-Fi (`expo-network`, new dependency → new build), start a download (`File.createDownloadTask`). Cellular never downloads.
- Resume (builder's-check answer, my call): `savable()` only works on a paused task, so the app pauses the task and saves its state in MMKV when it goes to the background or Wi-Fi drops, and resumes from that state later. A download cut by a crash or a force quit has nothing saved and starts over on the next start on Wi-Fi; that is accepted (190 MB, Wi-Fi only).
- When both files are present, load the VAD and Whisper contexts in the background (`useGpu: true`) and keep them for the app's lifetime. The first Metal load took 15.5 s on the device (later loads 0.16 s), so nothing may wait on it.
- State in a small zustand store (`whisperModelStore`): `missing | downloading(progress) | paused | loading | ready | failed(reason)`, plus `userDeleted`.
- Deleting the model in settings sets `userDeleted`: no automatic re-download until the user taps "下载" on the settings page.
- Account reset (`resetAllData`) keeps the model files (they hold no personal data).

### 8. Settings page

New menu item "语音识别" (all builds) → page showing: the engine in use now (Whisper / iOS 识别, the one the home screen actually runs, which switches only between sessions) and why (downloading 63% / loading / failed / deleted), the model size, and "删除模型" or "下载模型". Same look as the Gmail page.

### 9. Debug

- Log tag `Whisper`: VAD window results (sparse), endpoint wait, VAD trim, transcription time, language, prompt length, guard drops.
- The test panel's listening line shows the engine.

### 10. Packages and cleanup

- Keep from the spike: `whisper.rn` (import `whisper.rn/index` + the `tsconfig.json` path to its `.d.ts`), `@fugood/react-native-audio-pcm-stream`, `buffer`. Add `expo-network`.
- Do not bring over `@siteed/sherpa-onnx.rn`, its config plugin, or `src/spike/asr/`. The spike's `wav.ts` helpers and model specs can be copied.
- Docs: `docs/OTHER_FEATURES.md` (listening), `EmoMate/CLAUDE.md` (stack + listening), root `CLAUDE.md`, `docs/TODO.md` item.

### 11. Order of work and stop points (my calls, from the builder's check)

- **Audio session first:** the first device build is a minimal check, PCM capture ↔ TTS playback through the real home screen, many cycles, before the rest is built. If TTS gets quieter, goes to the earpiece or fails with `!pri`, stop and bring it back to the user before considering approach 3 (native module); do not switch on our own.
- **Latency and memory in the real app:** the spike measured with the home screen paused (no camera, perception models or WebGL). `beamSize`, the end-of-speech wait and the model file are constants in one config file. If on the device end of speech → text is clearly over ~2.5 s, or memory pressure kills the app, stop and bring the numbers back before trying beam 1, a 500 ms wait or the base model.

## Testing

- Unit: `vadEndpointer` reducer, `buildWhisperPrompt`, language choice, hallucination guard, session-code classification in `speechErrors`, the selector's "switch only between sessions" rule, model store transitions (download / resume / size check / delete).
- Device (before merge, per `feedback_device_testing_scope`): first launch on Wi-Fi downloads and switches to Whisper without a restart; the same on cellular does not download; background the app or drop Wi-Fi mid-download and see it resume; force-quit mid-download and see it start over; brands and names from the spike sentences in normal chat; end-of-speech feel (~1.7 s); a fan or air conditioner on: turns still end; silence and room noise: nothing invented reaches 兰兰; many turns in a row: TTS volume, speaker route, lip sync, no playback errors; delete the model: back to iOS recognition immediately for the next turn.

## Left to the builder

- VAD window/step sizes and thresholds (start with the values above, tune on the device).
- Whether the energy level is still computed (meter / fallback when VAD cannot load).
- File layout inside `capabilities/listen/whisper/` and the selector's exact home.
- The hallucination guard's exact rule (§6).

## Device results (2026-12-18, dev build on iPhone, Metro debug mode)

- **Audio session (stop point 1):** PCM capture ↔ TTS playback, 10 cycles through the home screen: volume, speaker route and lip sync normal, no `!pri` errors. The toast seen during the check was the old iOS recognizer's 561017449 when listening was muted mid-session (pre-existing, logged in `docs/TODO.md`).
- **Model:** downloaded on Wi-Fi in about 12 s and switched to Whisper without a restart; loads in 300–330 ms (Metal cache warm from the spike).
- **Latency, first try (beam 5, 800 ms wait):** end→text 1.1–3.6 s over 6 turns, perceived (wait + end→text) 1.9 / 2.8 / 2.5 / 2.6 / 4.4 / 3.2 s: over the 2.5 s line, stopped and brought back to the user.
- **Latency, final (beam 1, 500 ms wait, user's choice):** end→text 1.10 / 1.38 / 1.46 / 1.49 s, perceived about 1.6–2.0 s. No sentence cut off by the shorter wait (user's report).
- **Recognition:** "我等一下想去David Jones 买点礼物" and "对!清淡一点的香味儿" right (beam 5 had heard 清淡 as 表淡). Known issue: 柑橘 comes out as 干局 with both settings; the prompt stays brands and names only (user's decision).
- **Stability:** no 561017449 / 560557684 during Whisper turns, no memory kill with the camera and 兰兰 on.
- **Not tested on the device (user's decision to skip):** cellular does not download, pause/resume and force-quit mid-download, fan / air conditioner, silence and room noise, delete the model → iOS, many turns in a row.
