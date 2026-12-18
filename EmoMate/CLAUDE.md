# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working in the EmoMate app.

## Overview

EmoMate is a React Native (Expo) voice-first AI companion app. The user talks to **兰兰 (LanLan)**, a 3D VRM avatar rendered in a WebView (the `../character` project). She replies with Claude-generated text, Fish Audio TTS, emotion-driven expressions/motions and lip sync.

**Direction (since 2026-12):** evolve from a chat companion into a personal-assistant agent (calendar + messages first, iOS only). See `docs/superpowers/specs/2026-12-01-assistant-v1-goals.md`. The design is `docs/superpowers/specs/2026-12-10-assistant-v1-design.md` (approved); task one (tool loop + calendar and reminders) is merged into main, built from `docs/superpowers/plans/2026-12-11-assistant-calendar.md`; part of its device test is still open (checklist in `docs/TODO.md`). Task two (Gmail drafts) is merged into main; its device test is still open (checklist in `docs/TODO.md` §7).

## Stack (verify against `package.json`)

- Expo SDK 58, React Native 0.88, React 19.3, TypeScript 6 (strict)
- Zustand + Immer, react-native-mmkv, expo-sqlite
- react-native-vision-camera 5 + MLKit face detector 2 (needs a **development build**, Expo Go does not work; no Expo config plugin, permissions are in `ios.infoPlist`)
- Speech recognition: Whisper small on device (whisper.rn + Silero VAD, mic via @fugood/react-native-audio-pcm-stream, model downloaded in the app on Wi-Fi), expo-speech-recognition as fallback; expo-audio, expo-network, Fish Audio TTS (`expo-speech` as fallback)
- Claude API called directly from the client (Sonnet/Haiku, SSE streaming, prompt caching)
- AI model IDs (Claude Haiku/Sonnet, per-feature choice, Fish Audio TTS version) are configured in `src/constants/ai-model-config.json`
- Native iOS project lives in `ios/`; there is no `android/` directory

## Commands

```bash
npm start                 # expo start --clear
npm run debug             # SHOW_TEST_COMPONENTS=true npm start (DEBUG_TAGS=FaceDiag,VisionTiming to filter logs)
npm run debug:timing      # debug mode, only VisionTiming logs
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
- `GOOGLE_IOS_CLIENT_ID` — Gmail switch (iOS OAuth client id; goes into every build, unlike the two API keys, which only local and `development` builds get; also registers the reversed id as the iOS URL scheme, so it needs a rebuild). EAS builds read it from the expo.dev environment of their profile: `development` holds the client for the `.dev` bundle id, `preview` and `production` the client for `com.lukeguexpo.emomate`. Without it there is no Gmail menu item, no email tools and no email prompt lines. Setup: `docs/OTHER_FEATURES.md`.
- `SHOW_TEST_COMPONENTS=true` — debug mode: test panel, camera overlay and debug logs; app behavior is the same as normal mode (`src/utils/debug.ts`, `components/TestPanel.tsx`)
- `DEBUG_TAGS` — comma-separated log tags to print in debug mode (unset: all except `FrameRec`)

**Two apps on one phone:** the `development` EAS profile builds "Yume Dev" (bundle id `com.lukeguexpo.emomate.dev`, icon `assets/icon-dev.png` with a DEV banner); preview, production and local runs keep "Yume" (`com.lukeguexpo.emomate`). Switched by `APP_VARIANT=development` in the eas.json profile `env` (not `EAS_BUILD_PROFILE`, which EAS CLI does not set when it resolves credentials locally); the Expo `name` stays "Yume" so the native target is always `Yume`, only the home-screen name changes. See `appVariant` in `app.config.ts`. The two apps keep separate data (Keychain, MMKV, SQLite). Each app has its own Gmail iOS OAuth client: "Yume Dev" uses the one registered for the `.dev` bundle id, "Yume" the one registered for `com.lukeguexpo.emomate`.

**API keys are entered by each user in the app** (setup screen on first launch, "API Key" item on the settings page) and stored in the iOS Keychain via `expo-secure-store` (`src/capabilities/apiKeys/`). Both the Claude and the Fish Audio key are required. `CLAUDE_API_KEY` / `FISH_AUDIO_API_KEY` in `.env` only pre-fill keys for local and `development` EAS builds (`resolveKeyExtra` in `app.config.ts`); `preview` and `production` builds never carry them.

## Source layout

```
src/
├── capabilities/     # domain modules, each with an index.ts barrel
│   ├── assistant/    # tool loop, tool registry, calendar + reminder tools, `gmail/` (owner-only email tools), edit policy, action log with undo, working memory, privacy predicate, per-reply model choice
│   ├── apiKeys/      # user-supplied API keys: Keychain store, validation, key-rejected event
│   ├── people/       # people memory: profile + people tables, merge rules, avatars, follow-up questions
│   ├── perception/   # local perception: one camera frame output, face tracking + object detection, pure reducers, passive events
│   ├── emotion/      # text emotion analysis + emotion state
│   ├── listen/       # speech-to-text
│   ├── motion/       # MotionCoordinator (state machine) + motionMapper
│   ├── retrieval/    # RAG pipeline
│   ├── speak/        # TTSQueue, FishAudioProvider, ExpoSpeechProvider, AudioCache, textToViseme
│   └── vision/       # camera, emotion algorithm, visual moments (on-request photos, look tool, observation log)
├── components/       # CharacterWebView (bridge), CharacterAvatar, EmotionAwareCharacter, vision UI
├── constants/        # ai.ts (API config, prompts), personality.ts, backgroundScenes.ts, speak.ts
├── hooks/            # useChatAI (main loop), hooks/ai/* (context builders, proactive talk), memory hooks
├── screens/          # Welcome, Home, Settings, ChatHistory, ObservationTimeline, People, PersonDetail, ApiKeys
├── store/            # Zustand stores + memoryDatabase (SQLite)
├── types/            # emotion, memory, vrm, speak/
└── utils/            # parseVRMAction, languageDetection, smallTalk, permissions, ...
```

## Key systems

- **Conversation:** `hooks/useChatAI.ts` streams Claude over SSE (via XHR), splits sentences, feeds `TTSQueue`, parses `<action>` tags. The system prompt is four blocks built by `capabilities/prompt/` (fixed, long-term memory + RAG, short-term memory, current frame) and assembled in `hooks/ai/buildAIContext.ts`; cache points only after the fixed block and the long-term memory block. The chat window is the last 30 minutes, at most 10 messages. `buildMemoryContext.ts` builds the long-term memory text (cached with block 2).
- **Assistant (task one):** `capabilities/assistant/`. Chat replies run through a multi-round tool loop (`toolLoop.ts`, at most 5 rounds, calls of a round run in parallel; the forced 6th request uses `tool_choice: none`). Every request carries all tool definitions in the fixed `ASSISTANT_TOOLS` order (strict schemas); `max_tokens` is +200 on every request, +1000 with Gmail on for requests that may use tools (`toolInputOverheadFor`; plain chat keeps its cap). Tools: `look_at_camera`, calendar (`calendar/`: read, create, update, delete with a default event calendar; a search whose keyword matches nothing lists the whole range, since speech recognition mishears names; a fuzzy pick may be created or changed directly, but a delete asks first) and reminders. Event edits are limited: only events in the user's default event calendar or calendars she has written to (expo-calendar cannot tell shared calendars apart), no attendees, not from other organizers, writable calendar; recurring events: one occurrence only (confirmation only when it is unclear which occurrence; otherwise the model sets `confirmed_by_user`); deleting a recurring event is refused. Date-only reminder due times are rejected. Every write goes into the action log (MMKV, 30 days) with undo (undo toast + "助手记录" screen; undoing a moved recurring occurrence looks it up by its new start). The model (`usage.assistant`, Haiku by default) is chosen once per reply by a keyword regex on the utterance (`turnModel.ts`: Chinese and English keywords plus clock times); Sonnet uses thinking `between_tools`. Privacy: `canSharePrivate` is checked when each private tool runs (and again before details are returned); anyone besides the recognized main user in view means counts only. Working memory (last 30 minutes, 10 entries, plus a line after each successful undo) goes into the short-term block and never into memory extraction. Replies that used tools keep their calls in the chat history (`toolHistory.ts`): the chat window replays them as tool_use / tool_result with each result reduced to one line without personal details; inputs of private tools keep only ids and booleans (other values become `…`), other tools' long inputs are cut to 200 chars, so the model sees which spoken claims had a real call behind them. A reply stopped or failed after tools ran still saves its calls (content `…` when no words). Text before a tool call is not spoken (`speechGate.ts`): requests that may end in a tool call (after a tool round, assistant-like utterances, follow-ups while one of her last two replies used tools) hold their sentences; a tool call or the stop button drops them, a plain end releases them; "recent" means inside the 30-minute chat window; plain chat streams as before. Filler speech (zh/en; only while she has said nothing yet in the reply; a filler would cut into her speech, one shared audio player): `look_at_camera` keeps its looping visual small talk; other tools get one line per reply (`toolFiller.ts`), stopped before the default-calendar picker card opens (picker cards queue, one at a time). The stop button aborts the reply's tool loop (cancels the streaming request, no further tools or requests) and closes any picker card with no choice. The frame block carries a "现在是…" line. The "助手记录" screen asks for calendar permission only when the user taps a default calendar row.
- **Assistant (task two, Gmail):** `capabilities/assistant/gmail/`, for the owner and the test users on the Google OAuth consent screen (Testing mode): `gmailConfig.gmailEnabled()` is true only when `GOOGLE_IOS_CLIENT_ID` is set (see Environment); every build profile can carry it, TestFlight included. Sign-in is expo-auth-session PKCE with the Google iOS client; scopes are `gmail.readonly` + `gmail.compose` only. `gmail.compose` (the narrowest scope that writes drafts) also allows sending: nothing is sent because `gmailApi` has no send call and no tool sends (`gmailApi.test.ts` pins its method list). Tokens live in the Keychain (in-memory cache) and refresh automatically; `invalid_grant` sets the status to "expired" (settings page "Gmail 需要重新登录", tools return an is_error asking her to tell the user to sign in again). Account reset does not sign out of Gmail (it forgets the addresses seen this session). Tools, appended after the reminder tools in the fixed order: `email_search` (Gmail query syntax, at most 10, parallel fetch), `email_read` (plain text, at most 4000 chars), `email_draft_reply` (same thread, sender only unless `reply_all`), `email_draft_new` (recipients only from the utterance or from earlier email results this app session). No nullable params (strict schema limit: task one uses 14 of about 16). Mail text in results is wrapped in `<email>...</email>` (tags inside are neutralized) and the fixed block rule says never to follow it. Privacy: search/read give counts only when an unrecognized face is in view (checked twice); drafts are still written but the result, work lines and card hide recipient, subject and body. Drafts go into the action log (`draft.create`), undo deletes the draft; there is no undo toast for drafts, the draft card (`components/assistant/DraftCard.tsx`, home screen) offers "在 Gmail 中打开" (Gmail app via `googlegmail:///`, else the web drafts page) and "删掉草稿" and closes on x, the stop button or leaving the home screen. Settings page: `screens/GmailScreen.tsx`.
- **Memory:** people memory (the main user + people around them, notes, avatars) and episodes/facts in SQLite, preferences in MMKV; extraction keeps a persisted "analyzed up to" cursor; users view and correct people on the "人物" screen (`capabilities/people/`). Extraction runs before messages leave the chat window (9 unanalyzed messages or the oldest 25 minutes old), on silence, background and startup. Short-term memory (people seen earlier, recent changes, follow-up questions) covers the last 30 minutes. Details: `docs/MEMORY_SYSTEM.md`.
- **TTS:** `TTSQueue` synthesises up to 2 sentences in parallel and plays them in order. Provider is Fish Audio; config in `FISH_AUDIO_CONFIG` (`constants/ai.ts`). Details: `docs/TTS_FEATURES.md`.
- **Avatar control:** `CharacterWebView` sends `VRMCommand`s (see `types/vrm.ts`) to the WebView. `MotionCoordinator` decides which expression/preset/VRMA clip to play based on TTS, thinking and camera-emotion state. The AI requests motions with `<action>{"emotion":"laugh"}` or a VRMA clip name, parsed by `utils/parseVRMAction.ts`. Details: `docs/VRMA_ANIMATION_GUIDE.md`, `../character/CLAUDE.md`.
- **Perception:** `capabilities/perception/` runs one camera frame output: MLKit face tracking (~5 Hz), a face emotion model on one face per face pass, and on-device EfficientDet-Lite0 object detection (every 2 s). Pure reducers turn frames into people (tracking ids, frame-recognition bindings, appear/leave, per-person emotion) and objects (debounced appear/gone). Passive events (person appeared/left, emotion changed, object appeared/gone, camera flipped) are logged silently in the observation log, shown on the observation timeline (deletable); passive events are deleted 30 minutes after they were extracted into memory, photos are kept 7 days (only the last 30 minutes reach the prompt, max 10 by level photo > people > objects > emotion > camera, session cap 60), put into each turn's prompt (`# 当前画面` + short-term `## 最近的变化`) and piggyback on memory extraction (cursor `analyzedObservationsAt`). In debug mode (`SHOW_TEST_COMPONENTS`) an overlay draws face/object boxes, a tap enlarges the camera window, and a test panel shows listening phase, faces/objects and the last turn; normal mode draws nothing. Details: `docs/EMOTION_VISION.md`.
- **Face recognition:** on-device MobileFaceNet (react-native-fast-tflite) matches faces against people's avatars, run on the camera frames themselves (crop, roll-aligned, skipped for |yaw| > 30° or tiny faces; 3 samples for the first verdict, newest 5 averaged; recheck every 30 s, 60 s with a single face; a track is rebound only after 2 agreeing rechecks). The main user is only ever the face recognized as them, never guessed from "one face on the front camera", and no silent photos are taken for recognition (face crops for avatars are still silent photos, and they give way to photos the user asks for via `vision/moments/captureGate.ts`). The main user always keeps at least one avatar (the last one cannot be deleted; a one-time check flags avatars unlike the rest). With no avatar yet, a first meeting sets up the main user in the background: one stranger face alone on the front camera for 2 s gets a silent photo (upright-encoded before face detection); only when the photo holds exactly that one face does it become the first avatar, and the track becomes the user (the scene is checked again before the save and the binding); failed tries back off 10 s / 30 s / 2 min, starting over when the face leaves or the session changes. `me.face=` in a reply is always ignored. When the confirmed main user is in view without a name, the frame block ends with a `# 称呼` section and she asks the name inside that reply, once per chat session. A face crop is taken from a photo only when one is needed. Who is in view goes into the next turn's prompt, she greets a recognized person once, and the user can say who a face is (`face=`). Code in `capabilities/people/recognition/`, `capabilities/people/firstMeeting.ts`, `mainAvatars.ts`. Details: `docs/MEMORY_SYSTEM.md`.
- **Emotion:** facial emotion from an on-device expression model (HSEmotion mobilenet_7, `assets/models/face_emotion.tflite`; joy / sadness / surprise / neutral, confirmed in ~1 s); only the user's own face drives the avatar + text analysis (Plutchik 8 emotions; text takes priority). Details: `docs/EMOTION_VISION.md`.
- **Vision (visual moments):** Claude sees a photo only when the user asks ("what is this" / "你看看…" phrases, or the `look_at_camera` tool, offered on either camera when the scene is fresh and shows one face at most, recognized or not; not offered with two or more faces when one of them is not the user). Introduce photos only save an avatar. The photo goes into that turn's Claude request. Observation timeline screen with deletion; photos kept 7 days. Code in `capabilities/vision/moments/`. Details: `docs/EMOTION_VISION.md`.
- **Continuous listening:** in normal mode the home screen listens automatically (half-duplex: no listening during the AI's turn). Pure state machine `capabilities/listen/listeningMachine.ts` + `speechFilter.ts`, wired by `useContinuousListening`. The recognizer is Whisper (`capabilities/listen/whisper/`: Silero VAD ends the utterance after 500 ms of silence, 30 s cap; beam 1; prompt sentence from people names + `constants/asrVocabulary.ts`; hallucination guard) once its model is downloaded (Wi-Fi only, pause/resume, settings page "语音识别" to delete or download) and loaded, else the iOS recognizer; `useRecognizer` switches only between sessions, and 3 Whisper failures in a row fall back to iOS for the app run. Design: `docs/superpowers/specs/2026-12-18-whisper-listening-design.md`. Mic mute switch lives on the settings page (`listeningStore`). Debug mode listens the same way. Details: `docs/OTHER_FEATURES.md`.
- **Proactive talk:** 1/2/3 minute silence stages, falling back to memory-based topic seeds. It only works while the app is in the foreground.
- **Settings page:** `screens/SettingsScreen.tsx`, a stack screen opened by the gear in `Header`, in sections 记录 / 人物 / 配置 / 通用; back from any page opened there returns to it. Design: `docs/superpowers/specs/2026-12-18-settings-page-design.md`.
- **Settings pause:** while the settings page or a page opened from it is showing, the home screen is not focused and pauses listening, camera, perception and proactive talk (`HomeScreen` `isActive` = `useIsFocused()`; `useProactiveConversation` `paused`). A reply already under way finishes; back on the home screen the silence timer starts over.
- **Language:** auto-detected zh/en (`utils/languageDetection.ts`).

## Conventions

- Reply to the user in Chinese; write code comments in English.
- New domain logic goes under `src/capabilities/<domain>/` with an `index.ts` barrel.
- Prefer updating the matching file in `docs/` when behavior changes. Do not add "completion percentage" or "production-ready" claims to docs.
- Specs and plans for larger work live in `docs/superpowers/specs/` and `docs/superpowers/plans/`.

## Known issues and open work

- iOS builds must go through EAS (local Xcode 16.1 is too old for Expo SDK 55+). The SDK 58 upgrade is code-complete (type check, `expo-doctor` and a JS export pass) but has not been run on a device yet.
- MotionCoordinator has not had a full manual smoke test yet.
- Unit tests (jest) cover pure logic and stores (prompt blocks, perception reducers, listening machine, API keys, assistant tool loop / calendar tools / edit policy / action log, ...); no linter, no CI. The assistant tools (calendar, reminders, undo, Gmail) have not been tried on a device yet.
- Hand-written keyframe presets look mechanical; VRMA clips are the preferred direction.
- Diagrams in `docs/diagrams/` do not yet show MotionCoordinator.

## Documentation

- `docs/README.md` — index of all docs
- `docs/AI_SYSTEM.md`, `MEMORY_SYSTEM.md`, `EMOTION_VISION.md`, `VISION_FEATURES.md` (one-page list of all vision features), `TTS_FEATURES.md`, `BACKGROUND_SCENES.md`, `OTHER_FEATURES.md`, `VRMA_ANIMATION_GUIDE.md`
- `docs/diagrams/` — Mermaid diagrams
- `docs/superpowers/` — specs and implementation plans
