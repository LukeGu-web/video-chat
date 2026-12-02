# User-Supplied API Keys and Test Framework Design

**Date**: 2026-12-02
**Status**: Approved
**Scope**: EmoMate (iOS). Two independent pieces, built in this order: (1) test framework, (2) bring-your-own API keys.

## Intent and why

EmoMate will ship through TestFlight and the App Store. Today the Claude and Fish Audio keys are read from `.env` by `app.config.ts` and bundled into the app through `expo.extra`, where anyone holding the installed package can read them. The owner's keys are for development only.

Decision: every user enters their own Claude key and Fish Audio key in the app. Keys never leave the phone except to the provider they belong to. No proxy server is built.

The test framework comes first because the key logic (storage, validation, gating) is exactly the kind of code that should be written test-first, and the project currently has no tests at all.

## Goals

- Production builds contain no API key of the owner's.
- First launch without keys leads the user to a setup screen; both keys are required before the main screen opens.
- The existing settings menu (gear icon in `Header.tsx`) gets an "API Key" entry that opens the same screen in edit mode, so keys can be changed or cleared later.
- Keys are validated with one cheap request before they are saved.
- Keys are stored in the iOS Keychain through `expo-secure-store`.
- Existing call sites keep reading keys synchronously through `getClaudeApiKey()` / `getFishAudioApiKey()`.
- A working Jest setup with first tests for the pure logic that changed recently or is about to change.

## Non-goals

- A backend or proxy for the keys (assistant v1 will probably need a backend anyway; revisit then).
- CI, coverage thresholds, snapshot or end-to-end tests.
- Android.
- Privacy policy and App Store review text. These are product work; listed under "Before App Store submission" only.
- Showing spend or usage, key rotation, supporting providers other than Claude and Fish Audio.

## Anti-goals (failure even if it technically works)

- A key appears in logs, crash output, `FunctionMonitor`, or the debug panels.
- The owner's key ends up in a TestFlight or App Store binary.
- The app opens the main screen in a state where every request fails because a key is missing.

## Constraints

- Both keys are required. Fish Audio is not optional (user decision), so the `ExpoSpeechProvider` fallback stays as a runtime failure fallback only, not as a no-key mode.
- Settings today is a modal menu in `Header.tsx` with `menuOptions` that navigate to other stack screens; navigation is a native stack in `App.tsx` with types in `src/types/navigation.ts`.
- Stack is Expo SDK 58, RN 0.88, React 19.3, TypeScript 6 strict. Test packages must match the SDK (`npx expo install`).
- Keys currently flow through `Constants.expoConfig.extra` read at `src/constants/ai.ts:55` and `:60`, and are used at 6 call sites: `useChatAI.ts`, `claudeVision.ts` (2), `emotionAnalysis.ts`, `useMemoryExtraction.ts`, `fishAudioAPI.ts`.

## Approaches considered

**Where the keys come from**

| Option | Trade-off |
|---|---|
| Ship the owner's key, add a proxy that holds it | Safe for the owner and no user setup, but needs a server, auth, rate limiting and costs the owner money per user. Rejected: user wants users to pay for themselves. |
| **User enters own keys (chosen)** | No server, no cost to the owner. Cost is setup friction (two accounts). |

**Where the keys are stored**

| Option | Trade-off |
|---|---|
| Plain MMKV | Written to disk in the clear. Rejected. |
| Encrypted MMKV | The encryption key must itself live in the Keychain, otherwise it is extractable from the app, so it needs a Keychain library anyway plus handling for a lost key. Rejected as more moving parts for two short strings. |
| **`expo-secure-store` (chosen)** | Keychain-backed. It has a synchronous `getItem`, so existing sync getters survive. |

**Test runner**

| Option | Trade-off |
|---|---|
| **`jest-expo` + React Native Testing Library (chosen)** | Official Expo pairing, handles Babel and native mocks. |
| Vitest | Faster, but React Native and Expo module mocking is not supported out of the box. |

## Design

### 1. Test framework

- Add dev dependencies with `npx expo install`: `jest-expo`, `jest`, `@types/jest`, `@testing-library/react-native`. Add `"test": "jest"` and `"test:watch": "jest --watch"`.
- `jest` config in `package.json` (or `jest.config.js`) with `preset: 'jest-expo'`. Tests live next to the code as `*.test.ts(x)`.
- First tests, pure logic only:
  - `parseVRMAction`: complete tags, tags split at every character position (including the `findPartialTagStart` cases), unclosed tag, no tag.
  - `ai.ts` helpers: `getThinkingOff` (known models and the default), `getClaudeModelFor` for each usage, `CLAUDE_API_CONFIG.defaultModel`.
  - The key logic from section 2.
  - One render test with Testing Library (the key setup screen) to prove the setup works for components.
- `CLAUDE.md` files and `docs/` get updated: "No test runner" becomes the new commands.

### 2. User-supplied API keys

New module `src/capabilities/apiKeys/` with an `index.ts` barrel:

- `keyStore.ts`
  - `hydrateApiKeys()`: reads both keys from the Keychain into an in-memory cache. Called once at startup.
  - `getClaudeApiKey()`, `getFishAudioApiKey()`: sync, read the cache.
  - `setApiKeys({ claude?, fish? })`, `clearApiKeys()`: write the Keychain, then update the cache.
  - `hasRequiredKeys()`: true only when both are present and non-empty.
  - Keychain items use `keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, so they are not carried to other devices through backups. After a restore or a new phone the keys are simply missing and the setup screen appears.
  - In development only, if the Keychain has no key and `extra.claudeApiKey` / `extra.fishAudioApiKey` exist, they pre-fill the cache so the owner's dev builds work without typing keys. This path is guarded by `__DEV__`.
- `validateKeys.ts`
  - Claude: `POST https://api.anthropic.com/v1/messages` with the Haiku 5.5 model from `ai-model-config.json`, `max_tokens: 1`, thinking disabled through `getThinkingOff`. HTTP 401 means invalid key; other 4xx/5xx and network errors mean "could not verify, try again" and do not save.
  - Fish Audio: `GET https://api.fish.audio/wallet/self/api-credit` with `Authorization: Bearer <key>`. Per the Fish Audio API reference the path accepts `self`, 401 means invalid key. A 200 with `has_credit: false` is accepted with a warning that speech will fail until credit is added.
- `ApiKeysScreen` (new route `ApiKeys` in `RootStackParamList`, param `{ mode: 'setup' | 'edit' }`)
  - Two secure text fields (Claude, Fish Audio), a short hint under each saying where to get the key, a Save button that validates then stores.
  - `setup` mode: no back navigation; after a successful save it replaces itself with `Home`.
  - `edit` mode: fields show a masked value (last 4 characters only), changing a field is optional, there is a "clear keys" action with a confirmation.
- Wiring
  - `App.tsx`: `hydrateApiKeys()` runs before the navigator renders (a short blank/splash state while it reads).
  - `WelcomeScreen`: where it currently navigates to `Home`, navigate to `ApiKeys` with `mode: 'setup'` when `hasRequiredKeys()` is false.
  - `Header.tsx`: add an "API Key" item to `menuOptions` that navigates to `ApiKeys` with `mode: 'edit'`.
  - `ai.ts`: `getClaudeApiKey` / `getFishAudioApiKey` delegate to the key store; `getAICapabilities()` keeps working through them.
  - A request that returns 401 from Claude or Fish shows a toast "API Key invalid, update it in Settings" instead of failing silently (small, uses the existing `Toast`).
- `app.config.ts`: `claudeApiKey` and `fishAudioApiKey` are put in `extra` only when `process.env.EAS_BUILD_PROFILE` is unset (local `expo start`) or equals `development`. In `preview` and `production` they are always omitted, even if the variables exist in the EAS environment.
- Logging: no log line may include a key; the `x-api-key`/`Authorization` header construction sites are reviewed once and `debug.ts` output is checked for `extra` dumps (`debug.ts:116` currently logs part of `extra`).

### Order of work

1. Test framework and the first tests for existing logic (no behavior change).
2. Key store and validation, test-first.
3. Screen, navigation wiring, `app.config.ts` guard, 401 toast.
4. Docs: both `CLAUDE.md` files, `.env.example`, `docs/`.

## Left to the builder

- Exact copy and styling of the screen (match the existing NativeWind look in `Header.tsx`).
- Whether hydration shows a splash or a blank view.
- How `__DEV__` pre-fill is mocked in tests.
- If the Fish Audio credit endpoint turns out not to accept `self` with a real key, fall back to a minimal TTS request of one character and say so in the PR.

## Before App Store submission (outside this work)

- Privacy policy stating that keys stay on the device and go only to Anthropic and Fish Audio.
- Review notes explaining the app requires the user's own API keys, with how to get them.
- A sentence in the first-run screen telling users that API usage is billed to their own accounts.
