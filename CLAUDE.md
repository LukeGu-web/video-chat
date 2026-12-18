# CLAUDE.md - Video Chat Project

This file provides guidance to Claude Code (claude.ai/code) when working with the multi-project video-chat repository.

## Repository Overview

The **Video Chat** repository contains a multi-project ecosystem for VRM character interaction and video chat functionality. It demonstrates the integration between React Native mobile applications and web-based VRM character display.

### Current Status: multi-modal AI companion, moving toward a personal-assistant agent (see `EmoMate/docs/superpowers/specs/2026-12-01-assistant-v1-goals.md`)

- **Multi-Project Architecture**: ✅ Complete with EmoMate + Character integration
- **Voice Conversation System**: ✅ Claude AI + Fish Audio TTS + Speech Recognition (on-device Whisper small with iOS recognition as fallback; Whisper on branch feat/whisper-listening, device test open)
- **Emotion Detection System**: ✅ On-device expression model on MLKit face crops (user's own face drives the avatar) + text analysis
- **VRM Character System**: ✅ VRM avatar (兰兰) with motion + lip sync support
- **React Native WebView Bridge**: ✅ Bi-directional communication
- **Four-Layer Memory System**: ✅ MMKV + SQLite persistent memory across sessions
- **Perception Module**: ✅ Local face tracking + object detection, passive events in the observation log; Claude sees a photo only when the user asks
- **Visual Moments**: ✅ On-request photos (phrases or `look_at_camera`), sent with that turn (Claude Vision) + observation timeline
- **RAG System**: ✅ Retrieval-Augmented Generation for context-aware responses
- **Assistant (task two, Gmail)**: merged into main (owner + OAuth test users, all build profiles incl. TestFlight; read mail + save drafts, no send); device test still open (`EmoMate/docs/TODO.md` §7)
- **Assistant (task one)**: ✅ merged (tool loop, calendar + reminders with undo, action log); part of the device test still open (`EmoMate/docs/TODO.md` §6)
- **Capabilities-Based Architecture**: ✅ Modular capability modules (speak/listen/vision/motion/emotion/retrieval)
- **Cross-Platform Compatibility**: ✅ Mobile and web integration

## Project Structure

```
video-chat/
├── EmoMate/                    # React Native mobile application
│   ├── src/
│   │   ├── capabilities/       # Core capability modules (NEW architecture)
│   │   │   ├── emotion/        # Emotion state management
│   │   │   ├── listen/         # Speech recognition
│   │   │   ├── motion/         # MotionCoordinator + motionMapper
│   │   │   ├── prompt/         # Four prompt blocks, assembly, chat window (pure functions)
│   │   │   ├── perception/     # Frame output (face tracking + object detection), pure reducers, passive events
│   │   │   ├── retrieval/      # RAG pipeline (query → retrieve → generate)
│   │   │   ├── speak/          # TTS system (TTSQueue, providers, cache)
│   │   │   └── vision/         # Camera, emotion algorithm, visual moments (moments/)
│   │   ├── components/
│   │   │   ├── vision/         # PerceptionCamera + debug PerceptionOverlay
│   │   │   ├── observations/   # Observation timeline card
│   │   │   ├── CharacterWebView.tsx # WebView wrapper for character
│   │   │   └── TestPanel.tsx       # Debug test panel
│   │   ├── hooks/
│   │   │   ├── ai/             # AI-specific hooks
│   │   │   │   ├── buildAIContext.ts       # Unified API config with prompt caching
│   │   │   │   ├── buildMemoryContext.ts   # Memory block builder
│   │   │   │   ├── useProactiveConversation.ts
│   │   │   │   └── useTopicSeeds.ts        # Memory-based topic seeds
│   │   │   ├── useChatAI.ts         # Main AI conversation hook
│   │   │   ├── useMemoryExtraction.ts
│   │   │   ├── useMemoryTriggers.ts
│   │   │   └── useAIConversationFlow.ts
│   │   ├── screens/
│   │   │   ├── HomeScreen.tsx       # Main screen
│   │   │   ├── ChatHistoryScreen.tsx
│   │   │   ├── ObservationTimelineScreen.tsx  # Observation timeline
│   │   │   └── WelcomeScreen.tsx
│   │   ├── store/
│   │   │   ├── chatStore.ts              # Chat history persistence
│   │   │   ├── memoryDatabase.ts         # SQLite (episodes + facts)
│   │   │   ├── memoryStore.ts            # MMKV (profile + preferences)
│   │   │   ├── observationStore.ts       # Visual moment observations (MMKV)
│   │   │   ├── backgroundStore.ts        # Background scene state
│   │   │   ├── emotionStore.ts           # Emotion state
│   │   │   ├── debugPanelStore.ts        # Test panel: last turn info (debug only)
│   │   │   └── userStore.ts              # User preferences
│   │   ├── types/
│   │   │   ├── memory.ts           # Memory system types
│   │   │   ├── speak/              # TTS type family
│   │   │   └── emotion.ts
│   │   └── constants/
│   │       ├── ai.ts               # Claude API config + conversation system
│   │       ├── personality.ts      # 兰兰 character definition
│   │       ├── backgroundScenes.ts # Background scene library
│   │       └── speak.ts / vision.ts
│   ├── App.tsx                 # Root: audio config + TTS warmup + memory hydration
│   └── package.json
├── character/                  # Web application rendering the VRM avatar
│   ├── app/
│   │   ├── components/         # VRMAvatar, ExpressionController, LipSyncController, VRMAPlayer, motionPresets
│   │   ├── types/vrm-bridge.ts # Bridge command types
│   │   └── routes/_index.tsx
│   ├── public/assets/
│   │   ├── vrm/                # lanlan.vrm
│   │   └── vrma/               # VRMA animation clips
│   ├── vite.config.ts
│   └── package.json
└── CLAUDE.md                   # This file
```

## Multi-Project Architecture

### EmoMate (React Native Mobile App)

**Purpose**: Mobile application providing user interface for VRM character interaction

**Technology Stack**:

- React Native 0.88 with Expo SDK 58
- React 19.3 / TypeScript 6
- Zustand + Immer (state management)
- react-native-mmkv (MMKV key-value storage)
- expo-sqlite (SQLite database for memory)
- React Navigation v7

### Character (Web Application)

**Technology Stack**:

- Remix 2.16 with React 18
- three.js + @react-three/fiber for WebGL rendering
- @pixiv/three-vrm (+ three-vrm-animation for VRMA clips)
- Vite 6

## Feature Overview

### Implemented Features

#### Voice Conversation System

- **File**: `src/hooks/useChatAI.ts`
- Claude Haiku/Sonnet with streaming SSE
- Prompt caching (`cache_control`) for cost optimization
- Dynamic token config (simple: 80 / normal: 150 / detailed: 300 / storytelling: 500)
- Chat window: last 30 minutes, at most 10 messages
- System prompt in four blocks (`capabilities/prompt/`): fixed (cached), long-term memory + RAG (memory cached), short-term memory, current frame

#### TTS System (capabilities/speak/)

- **Architecture**: `TTSQueue` class — parallel synthesis + sequential playback
- **Providers**: FishAudioProvider + ExpoSpeechProvider (fallback)
- **Cache**: `AudioCache` — local file caching to avoid re-synthesis
- **Voice**: Fish Audio (`FISH_AUDIO_CONFIG` in `constants/ai.ts`)
- App startup: TTS warmup in `App.tsx`

#### Four-Layer Memory System (NEW)

- **Layer 1 (MMKV)**: `UserProfile` + `UserPreferences` — always in RAM
- **Layer 2 (MMKV)**: Extraction trigger state + unprocessed messages
- **Layer 3 (SQLite)**: `episodes` table — conversation summaries (max 100 chars each)
- **Layer 4 (SQLite)**: `facts` table — knowledge facts with importance + expiry
- **Extraction**: Claude Haiku triggered on: before messages leave the chat window (≥ 9 unanalyzed or oldest ≥ 25 min), silence (5 min), background, startup
- **Injection**: `buildMemoryContext()` builds the long-term memory block (system prompt block 2, cached; RAG follows uncached); short-term memory (last 30 min) is block 3
- **Topic Seeds**: `useTopicSeeds()` generates conversation openers from memory
- **Key files**: `memoryDatabase.ts`, `memoryStore.ts`, `useMemoryExtraction.ts`, `useMemoryTriggers.ts`, `buildMemoryContext.ts`, `useTopicSeeds.ts`

#### Perception (capabilities/perception/)

- **One frame output**: MLKit face tracking (~5 Hz) + face emotion model on one face per face pass + on-device EfficientDet-Lite0 object detection (every 2 s)
- **Pure reducers**: people (tracking ids, frame-recognition bindings, appear/leave, per-person emotion) and objects (debounced appear/gone)
- **Face recognition on frames**: MobileFaceNet embeddings on roll-aligned face crops per track (skipped for |yaw| > 30° or tiny faces), several frames averaged, rechecked every 30 s (60 s with one face), rebinding needs 2 agreeing rechecks. The main user is only the face recognized as them (no "lone face is the user" guess, no silent photos for recognition; silent crop photos give way to photos the user asks for); the main user keeps at least one avatar; with none, a first meeting takes a silent photo of the one stranger face on the front camera as the first avatar and binds that track as the user (`me.face=` in replies is always ignored), and she asks the main user's name inside a reply once per chat session. Key files: `people/recognition/frameRecognition.ts`, `people/firstMeeting.ts`, `people/mainAvatars.ts`
- **Passive events**: person appeared/left, emotion changed, object appeared/gone, camera flipped; logged silently in the observation log, shown on the "观察记录" timeline (deletable; passive events deleted 30 minutes after they were extracted into memory, photos kept 7 days), injected into each turn's prompt (`# 当前画面` + short-term `## 最近的变化`, last 30 minutes, max 10 by level) and into memory extraction (piggyback, cursor `analyzedObservationsAt`)
- **Debug mode** (`SHOW_TEST_COMPONENTS=true`): overlay with face/object boxes, tap the camera window to enlarge, plus the test panel; normal mode draws nothing
- **Key files**: `usePerceptionFrames.ts`, `usePerception.ts`, `trackReducer.ts`, `objectReducer.ts`; the frame block is `capabilities/prompt/frameBlock.ts`

#### Visual Moments (capabilities/vision/moments/)

- **Claude sees a photo only when the user asks**: "what is this" / "你看看…" phrases, or the `look_at_camera` tool (offered on either camera when the scene is fresh and shows one face at most, recognized or not; not offered with two or more faces when one of them is not the user)
- **Turn with a photo**: the photo goes into that turn's Claude request; no speech is triggered by the moment itself. Introduce photos only save an avatar
- **Observation log**: holds the passive perception events (and photo observations from earlier versions); the session's entries sit in the system prompt and may be mentioned once
- **Timeline**: "观察记录" screen with deletion; photos kept 7 days
- **Background Scenes**: library of dynamic conversation backgrounds

#### RAG System (capabilities/retrieval/)

- **Pipeline**: query analysis → multi-source retrieval → context building → generation
- **Modules**: `queryAnalyzer`, `multiSourceRetriever`, `contextBuilder`, `relevanceScoring`
- **Phase 3**: Conversation summarization + user feedback + performance monitoring
- **Key file**: `ragPipeline.ts`

#### Continuous Listening (capabilities/listen/)

- Normal mode: hands-free, half-duplex listening with a meaningful-speech filter; mic mute switch in settings
- Debug mode (`SHOW_TEST_COMPONENTS=true`): same continuous listening; adds the test panel (listening phase, faces/objects, last turn, VRMA buttons)
- Recognizer: Whisper small on device (whisper.rn, Silero VAD end of speech, prompt from people names + brand list, model downloaded in the app on Wi-Fi; settings page "语音识别"), iOS recognizer until the model is loaded or after repeated failures; switched only between sessions (`useRecognizer`)
- **Key files**: `listeningMachine.ts`, `speechFilter.ts`, `useContinuousListening.ts`, `whisper/`

#### Proactive Conversation System

- 3-stage silence detection: 1min / 2min / 3min
- Memory-based topic seeds as fallback (via `useTopicSeeds`)
- Context-aware topic selection from conversation history
- Paused while the user is in settings (menu open or a page opened from it), together with listening and the camera; a reply under way finishes

#### VRM / Motion System

- **MotionCoordinator** (`capabilities/motion/MotionCoordinator.ts`): state machine that decides which expression, preset or VRMA clip to play (Idle / Thinking / TTS speaking / post-TTS emotion / camera emotion)
- **motionMapper** (`capabilities/motion/motionMapper.ts`): emotion → VRM commands
- AI requests motions with `<action>{"emotion":"laugh"}` or a VRMA clip name (`utils/parseVRMAction.ts`)
- 10 keyframe presets + 8 VRMA clips; text-driven viseme lip sync
- WebView bridge for EmoMate ↔ Character communication (see `character/CLAUDE.md`)

#### Emotion Detection

- **Facial**: on-device expression model (HSEmotion mobilenet_7, react-native-fast-tflite) on MLKit face crops via the perception module — joy / sadness / surprise / neutral only, sadness ignored with closed eyes, confirmed by a 1 s vote per face; only the user's own face drives the avatar (no motion on sadness, 60 s cooldown per emotion)
- **Text**: keyword matching + Claude semantic analysis
- **Fusion**: text emotion takes priority over facial
- **Types** (Plutchik 8): joy, sadness, anger, fear, surprise, disgust, trust, anticipation

#### Bilingual Support

- Language detection: `src/utils/languageDetection.ts`
- Dynamic conversation system adapts to Chinese/English

### In Development / Planned

- ✅ Testing framework (jest-expo + React Native Testing Library), first tests for pure logic
- ✅ User-supplied API keys (Keychain via expo-secure-store), owner's keys excluded from release builds
- ⏳ Expand emotions (5 → 10+ types)
- ⏳ Cloud sync for memory

## Key Files Quick Reference

| System | File |
|--------|------|
| AI config + conversation system | `src/constants/ai.ts` |
| Perception module | `src/capabilities/perception/` |
| Visual moments | `src/capabilities/vision/moments/` |
| Background scene library | `src/constants/backgroundScenes.ts` |
| Main AI chat hook | `src/hooks/useChatAI.ts` |
| Unified API context builder | `src/hooks/ai/buildAIContext.ts` |
| TTS Queue | `src/capabilities/speak/queue/TTSQueue.ts` |
| Main screen | `src/screens/HomeScreen.tsx` |
| Motion mapper | `src/capabilities/motion/motionMapper.ts` |
| Conversation summarizer | `src/capabilities/retrieval/conversationSummarizer.ts` |
| Background story util | `src/utils/backgroundStory.ts` |
| Personality (兰兰) | `src/constants/personality.ts` |

## Development Workflow

### Starting Development Environment

1. **Character Web App**:

   ```bash
   cd character
   npm install
   npm run dev  # Starts on 0.0.0.0:5174 (use your computer's LAN IP from the phone)
   ```

2. **EmoMate Mobile App**:

   ```bash
   cd EmoMate
   npm install
   npx expo start
   ```

### TypeScript Check

```bash
cd EmoMate
npx tsc --noEmit
```

### Debug Mode

```bash
# EmoMate - same behavior, plus test panel, camera overlay and debug logs
npm run debug                                  # SHOW_TEST_COMPONENTS=true npm start
DEBUG_TAGS=FaceDiag,VisionTiming npm run debug # only these log tags (FrameRec is off unless listed)
npm run debug:timing                           # debug mode, only VisionTiming logs
```

## Network Configuration

- Character server: `0.0.0.0:5174` (accessible from mobile)
- WebView connection: set `HIYORI_VIEW_URL` in `EmoMate/.env` to `http://<LAN-IP>:5174/` (legacy variable name), or to the Vercel deployment URL
- Same local network required for EmoMate ↔ Character integration

## Architecture Notes

### Capabilities Module Pattern

`src/capabilities/` groups functionality by capability domain. Each capability has its own `index.ts` barrel export. This replaces the old flat `utils/` structure for domain-specific logic.

### Store Architecture

Zustand stores are organized by domain:

- `chatStore` — persisted conversation history
- `memoryStore` — MMKV-backed user profile/preferences
- `memoryDatabase` — SQLite operations (episodes + facts)
- `observationStore` — visual moment observations
- `emotionStore` — current emotion state
- `backgroundStore` — dynamic background state
- `debugPanelStore` — test panel's last-turn info (debug only)

### Prompt Caching Strategy

`buildAIContext.ts` (via `capabilities/prompt/assemble.ts`) sets `cache_control: { type: 'ephemeral' }` at two points: the end of block 1 (fixed: personality, abilities, background story, reply format) and the end of block 2 (long-term memory). RAG, short-term memory and the current frame are not cached; neither is the chat history.

### Memory Injection

`buildMemoryContext()` assembles a memory block from MMKV (profile + preferences) and SQLite (recent episodes + high-importance facts). This block is system prompt block 2 (long-term memory) with a cache point at its end; it changes only when the profile or memory changes. The RAG section that follows it, short-term memory (block 3) and the current frame (block 4) are non-cached.

## Project Documentation

### Core Docs

- **CLAUDE.md** (this file): Multi-project overview
- **EmoMate/CLAUDE.md**: Detailed EmoMate guide
- **character/CLAUDE.md**: Character (VRM web app) guide
- **EmoMate/docs/README.md**: Index of feature docs (AI, memory/RAG, emotion/vision, TTS, background scenes, VRMA)
- **EmoMate/docs/diagrams/**: Mermaid architecture diagrams
- **EmoMate/docs/superpowers/**: Specs and implementation plans (including the assistant v1 goals)

## Summary

The video-chat repository is a **multi-modal AI companion** with:

- **Voice conversation** (Claude AI + Fish Audio TTS)
- **Four-layer persistent memory** (MMKV + SQLite, extraction via Claude Haiku)
- **Perception** (local face tracking + object detection, passive events) and **visual moments** (photos sent to Claude Vision only when the user asks)
- **RAG system** (context-aware retrieval for richer responses)
- **VRM character animation** (emotion-responsive)
- Capabilities-based TypeScript architecture

**Current Status**: core features implemented; no automated tests; iOS builds go through EAS.
