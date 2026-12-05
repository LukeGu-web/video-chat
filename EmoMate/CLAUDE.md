# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working in the EmoMate app.

## Overview

EmoMate is a React Native (Expo) voice-first AI companion app. The user talks to **兰兰 (LanLan)**, a 3D VRM avatar rendered in a WebView (the `../character` project). She replies with Claude-generated text, Fish Audio TTS, emotion-driven expressions/motions and lip sync.

**Direction (since 2026-12):** evolve from a chat companion into a personal-assistant agent (calendar + messages first, iOS only). See `docs/superpowers/specs/2026-12-01-assistant-v1-goals.md`. That spec is a goals document only — the design has not been approved, so do not implement it before the brainstorming/design step is done.

## Stack (verify against `package.json`)

- Expo SDK 58, React Native 0.88, React 19.3, TypeScript 6 (strict)
- Zustand + Immer, react-native-mmkv, expo-sqlite
- react-native-vision-camera 5 + MLKit face detector 2 (needs a **development build**, Expo Go does not work; no Expo config plugin, permissions are in `ios.infoPlist`)
- expo-speech-recognition (STT), expo-audio, Fish Audio TTS (`expo-speech` as fallback)
- Claude API called directly from the client (Sonnet/Haiku, SSE streaming, prompt caching)
- AI model IDs (Claude Haiku/Sonnet, per-feature choice, Fish Audio TTS version) are configured in `src/constants/ai-model-config.json`
- Native iOS project lives in `ios/`; there is no `android/` directory

## Commands

```bash
npm start                 # expo start --clear
npm run debug             # SHOW_TEST_COMPONENTS=true npm start
npm run ios               # expo start --ios
npm run package:check     # expo install --check
npx tsc --noEmit          # type check (currently clean)
npm run build:dev         # eas build --platform ios --profile development
npm test                  # jest (jest-expo + React Native Testing Library)
npm run test:watch        # jest --watch
```

Tests live next to the code as `*.test.ts(x)`. `expo-secure-store` is mocked by `__mocks__/expo-secure-store.ts`. No linter is configured.

## Environment

Copy `.env.example` to `.env` (git-ignored). Variables read by `app.config.ts`:

- `CLAUDE_API_KEY`, `FISH_AUDIO_API_KEY`
- `HIYORI_VIEW_URL` — URL of the character web app (legacy name, it is the VRM character page). Local dev uses the LAN address of `../character` on port 5174.
- `SHOW_TEST_COMPONENTS=true` — enables debug panels and logs (`src/utils/debug.ts`)

**API keys are entered by each user in the app** (setup screen on first launch, "API Key" item in the settings menu) and stored in the iOS Keychain via `expo-secure-store` (`src/capabilities/apiKeys/`). Both the Claude and the Fish Audio key are required. `CLAUDE_API_KEY` / `FISH_AUDIO_API_KEY` in `.env` only pre-fill keys for local and `development` EAS builds (`resolveKeyExtra` in `app.config.ts`); `preview` and `production` builds never carry them.

## Source layout

```
src/
├── capabilities/     # domain modules, each with an index.ts barrel
│   ├── apiKeys/      # user-supplied API keys: Keychain store, validation, key-rejected event
│   ├── people/       # people memory: profile + people tables, merge rules, avatars, follow-up questions
│   ├── emotion/      # text emotion analysis + emotion state
│   ├── listen/       # speech-to-text
│   ├── motion/       # MotionCoordinator (state machine) + motionMapper
│   ├── retrieval/    # RAG pipeline
│   ├── speak/        # TTSQueue, FishAudioProvider, ExpoSpeechProvider, AudioCache, textToViseme
│   └── vision/       # camera, face detection, visual moments (photos the user shows, observation log)
├── components/       # CharacterWebView (bridge), CharacterAvatar, EmotionAwareCharacter, vision UI
├── constants/        # ai.ts (API config, prompts), personality.ts, backgroundScenes.ts, speak.ts
├── hooks/            # useChatAI (main loop), hooks/ai/* (context builders, proactive talk), memory hooks
├── screens/          # Welcome, Home, ChatHistory, ObservationTimeline, People, PersonDetail, ApiKeys
├── store/            # Zustand stores + memoryDatabase (SQLite)
├── types/            # emotion, memory, vrm, speak/
└── utils/            # parseVRMAction, languageDetection, smallTalk, permissions, ...
```

## Key systems

- **Conversation:** `hooks/useChatAI.ts` streams Claude over SSE (via XHR), splits sentences, feeds `TTSQueue`, parses `<action>` tags. Context is built by `hooks/ai/buildAIContext.ts` (prompt caching on stable blocks) and `buildMemoryContext.ts` (not cached).
- **Memory:** people memory (the main user + people around them, notes, avatars) and episodes/facts in SQLite, preferences in MMKV; extraction keeps a persisted "analyzed up to" cursor; users view and correct people on the "人物" screen (`capabilities/people/`). Extraction runs on message count, silence, background and startup. Details: `docs/MEMORY_SYSTEM.md`.
- **TTS:** `TTSQueue` synthesises up to 2 sentences in parallel and plays them in order. Provider is Fish Audio; config in `FISH_AUDIO_CONFIG` (`constants/ai.ts`). Details: `docs/TTS_FEATURES.md`.
- **Avatar control:** `CharacterWebView` sends `VRMCommand`s (see `types/vrm.ts`) to the WebView. `MotionCoordinator` decides which expression/preset/VRMA clip to play based on TTS, thinking and camera-emotion state. The AI requests motions with `<action>{"emotion":"laugh"}` or a VRMA clip name, parsed by `utils/parseVRMAction.ts`. Details: `docs/VRMA_ANIMATION_GUIDE.md`, `../character/CLAUDE.md`.
- **Face recognition:** on-device MobileFaceNet (react-native-fast-tflite) matches faces against people's avatars; who is in view goes into the next turn's prompt, she greets a recognized person once, and the user can say who a face is (`face=` in `<profile>`). Code in `capabilities/people/recognition/`. Details: `docs/MEMORY_SYSTEM.md`.
- **Emotion:** MLKit facial emotion + text analysis (Plutchik 8 emotions; text takes priority). Details: `docs/EMOTION_VISION.md`.
- **Vision (visual moments):** photos are taken only when the user shows something (camera flip, object held in front of the face, speaking on the back camera, "what is this"). The photo goes into that turn's Claude request; unused photos get a short background observation the character may bring up once. Observation timeline screen with deletion; photos kept 7 days. Code in `capabilities/vision/moments/`. Details: `docs/EMOTION_VISION.md`.
- **Continuous listening:** in normal mode the home screen listens automatically (half-duplex: no listening during the AI's turn). Pure state machine `capabilities/listen/listeningMachine.ts` + `speechFilter.ts`, wired by `useContinuousListening`. Mic mute switch lives in the settings menu (`listeningStore`). Debug mode (`SHOW_TEST_COMPONENTS`) keeps the manual buttons. Details: `docs/OTHER_FEATURES.md`.
- **Proactive talk:** 1/2/3 minute silence stages, falling back to memory-based topic seeds. It only works while the app is in the foreground.
- **Language:** auto-detected zh/en (`utils/languageDetection.ts`).

## Conventions

- Reply to the user in Chinese; write code comments in English.
- New domain logic goes under `src/capabilities/<domain>/` with an `index.ts` barrel.
- Prefer updating the matching file in `docs/` when behavior changes. Do not add "completion percentage" or "production-ready" claims to docs.
- Specs and plans for larger work live in `docs/superpowers/specs/` and `docs/superpowers/plans/`.

## Known issues and open work

- iOS builds must go through EAS (local Xcode 16.1 is too old for Expo SDK 55+). The SDK 58 upgrade is code-complete (type check, `expo-doctor` and a JS export pass) but has not been run on a device yet.
- MotionCoordinator has not had a full manual smoke test yet.
- Unit tests cover pure logic only (parseVRMAction, model config, API key store/validation, key screen); no linter, no CI.
- Hand-written keyframe presets look mechanical; VRMA clips are the preferred direction.
- Diagrams in `docs/diagrams/` do not yet show MotionCoordinator.

## Documentation

- `docs/README.md` — index of all docs
- `docs/AI_SYSTEM.md`, `MEMORY_SYSTEM.md`, `EMOTION_VISION.md`, `TTS_FEATURES.md`, `BACKGROUND_SCENES.md`, `OTHER_FEATURES.md`, `VRMA_ANIMATION_GUIDE.md`
- `docs/diagrams/` — Mermaid diagrams
- `docs/superpowers/` — specs and implementation plans
