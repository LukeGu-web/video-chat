# User-Supplied API Keys and Test Framework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Jest test setup, then let each user enter their own Claude and Fish Audio keys in the app (stored in the iOS Keychain) so production builds carry no key of the owner's.

**Architecture:** A new `src/capabilities/apiKeys/` module owns storage (`expo-secure-store`, read once into an in-memory cache so existing sync getters keep working), validation (one cheap request per provider) and a small "key rejected" event. A new `ApiKeysScreen` is reused for first-run setup and for editing from the existing settings menu. `app.config.ts` stops writing keys into `extra` for `preview`/`production` builds.

**Tech Stack:** Expo SDK 58, React Native 0.88, React 19.3, TypeScript 6 strict, `jest-expo`, `@testing-library/react-native`, `expo-secure-store`, React Navigation native stack, NativeWind.

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-02-byok-api-keys-and-test-framework-design.md` (Approved). All paths below are relative to `EmoMate/`; run all commands from `EmoMate/` on branch `feat/byok-api-keys`.

## Global Constraints

- Expo SDK 58, RN 0.88, React 19.3, TypeScript 6 strict. Install packages with `npx expo install` so versions match the SDK.
- Both keys (Claude, Fish Audio) are required; `hasRequiredKeys()` is true only when both are non-empty after trimming.
- Keychain items use `keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`.
- `getClaudeApiKey()` and `getFishAudioApiKey()` stay synchronous and keep their signatures `(): string | undefined`.
- Claude validation: `POST https://api.anthropic.com/v1/messages`, `max_tokens: 1`, thinking turned off via `getThinkingOff(model)`. Fish validation: `GET https://api.fish.audio/wallet/self/api-credit` with `Authorization: Bearer <key>`; 401 = invalid; 200 with `has_credit: false` is accepted with a warning.
- `extra.claudeApiKey` / `extra.fishAudioApiKey` are written only when `EAS_BUILD_PROFILE` is unset or `development`.
- No log line may contain a key. UI shows a saved key masked to its last 4 characters.
- Code comments in English; user-facing copy in Chinese, matching the existing screens.
- End every commit message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Out of scope: proxy/backend, CI, Android, privacy policy text, usage display.

## Review Focus

1. Keychain read throws or returns nothing (first launch, restored backup): app must not crash; cache stays empty; `hasRequiredKeys()` is false. (Task 3)
2. Key pasted with surrounding whitespace or a trailing newline: trimmed before validation and storage. (Tasks 3, 6)
3. Save pressed twice while a validation request is in flight: exactly one request, button disabled. (Task 6)
4. Network failure must be reported differently from an invalid key, and neither saves anything. (Tasks 4, 6)
5. Edit mode where only one field is changed: the untouched key is not overwritten or cleared; an empty field means "keep". Clearing all keys sends the user back to the setup screen. (Task 6)

## File Structure

| File | Responsibility |
|---|---|
| `jest.config.js`, `package.json` scripts | Test runner config |
| `__mocks__/expo-secure-store.ts` | In-memory SecureStore mock for tests |
| `src/capabilities/apiKeys/keyStore.ts` | Keychain persistence, in-memory cache, sync getters |
| `src/capabilities/apiKeys/validateKeys.ts` | Per-provider validation requests |
| `src/capabilities/apiKeys/keyRejection.ts` | Tiny pub/sub for "provider returned 401" |
| `src/capabilities/apiKeys/index.ts` | Barrel |
| `src/screens/ApiKeysScreen.tsx` | Setup and edit UI |
| `config/keyExtra.ts` | Pure function deciding which keys go into `extra` |
| `src/constants/ai.ts`, `app.config.ts`, `App.tsx`, `Header.tsx`, `WelcomeScreen.tsx`, `HomeScreen.tsx`, `src/types/navigation.ts`, `src/screens/index.ts` | Wiring |

---

### Task 1: Jest setup and `parseVRMAction` tests

**Files:**
- Modify: `package.json` (scripts, devDependencies)
- Create: `jest.config.js`
- Test: `src/utils/parseVRMAction.test.ts`

**Interfaces:**
- Produces: `npm test` runs Jest with preset `jest-expo`, picks up `src/**/*.test.ts(x)` and `config/**/*.test.ts`, ignores `dist/` and `ios/`.

- [ ] **Step 1:** Install: `npx expo install --dev jest-expo jest @types/jest @testing-library/react-native`. Add scripts `"test": "jest"` and `"test:watch": "jest --watch"`.
- [ ] **Step 2:** Create `jest.config.js` with `preset: 'jest-expo'`, `testMatch` for `<rootDir>/src/**/*.test.[jt]s?(x)` and `<rootDir>/config/**/*.test.[jt]s`, and `testPathIgnorePatterns` for `/dist/` and `/ios/`.
- [ ] **Step 3: Write the tests** in `src/utils/parseVRMAction.test.ts`:
  - `parses an emotion tag`: `parseVRMAction('hi<action>{"emotion":"laugh"}</action>')` → `intent` `{type:'emotion', emotion:'laugh'}`, `cleanText` `'hi'`, `hasPartialTag` false.
  - `parses a motion tag`: `{"motion":"greeting"}` → `{type:'motion', motion:'greeting'}`.
  - `ignores unknown emotion and malformed JSON`: intent null, tag still stripped from `cleanText`.
  - `hides a tag at every split position`: for the string `'好的<action>{"emotion":"joy"}</action>'`, for every index `i` from 1 to length, `parseVRMAction(s.slice(0, i)).cleanText` contains no `<` and no `action`, and `cleanText` is `'好的'` once `i` ≥ 2 (the model's text is never truncated).
  - `findPartialTagStart` returns `-1` for plain text, the index of an unclosed `<action>`, and `length - 4` for text ending in `<act`.
- [ ] **Step 4:** Run `npx jest src/utils/parseVRMAction.test.ts`. Expected: all pass. If a case fails, that is a real bug in `parseVRMAction.ts`: stop and report it rather than editing the test.
- [ ] **Step 5:** Run `npm test` (expect pass) and `npx tsc --noEmit` (expect clean). Commit: `test(EmoMate): set up jest-expo and cover parseVRMAction`.

---

### Task 2: `ai.ts` helper tests

**Files:**
- Test: `src/constants/ai.test.ts`

**Interfaces:**
- Consumes: `getThinkingOff(model: string)`, `getClaudeModelFor(usage)`, `CLAUDE_API_CONFIG` from `src/constants/ai.ts`; `src/constants/ai-model-config.json`.

- [ ] **Step 1: Write the tests:**
  - `getThinkingOff returns disabled for haiku 5.5`: `getThinkingOff('claude-haiku-5-5')` equals `{type:'disabled'}`.
  - `getThinkingOff returns between_tools for sonnet 5.5`: `getThinkingOff('claude-sonnet-5-5')` equals `{type:'between_tools'}`.
  - `getThinkingOff defaults to disabled for unknown ids`.
  - `getClaudeModelFor resolves every usage to a configured model id`: for `chat`, `memoryExtraction`, `emotionAnalysis`, `vision`, result is one of `Object.values(CLAUDE_API_CONFIG.models)`.
  - `defaultModel is a key of models`.
- [ ] **Step 2:** Run `npx jest src/constants/ai.test.ts`. Expected: pass. If importing `ai.ts` fails under Jest because of a native module, mock only that module in the test file (`jest.mock('<module>')`) and note which one.
- [ ] **Step 3:** Commit: `test(EmoMate): cover model config helpers in ai.ts`.

---

### Task 3: Key store

**Files:**
- Create: `__mocks__/expo-secure-store.ts`, `src/capabilities/apiKeys/keyStore.ts`, `src/capabilities/apiKeys/index.ts`
- Test: `src/capabilities/apiKeys/keyStore.test.ts`
- Modify: `package.json` (via `npx expo install expo-secure-store`)

**Interfaces:**
- Produces (all exported from `src/capabilities/apiKeys/index.ts`):
  - `hydrateApiKeys(devFallback?: { claude?: string; fish?: string }): void`: reads both keys from the Keychain (sync `SecureStore.getItem`) into the cache; any thrown error leaves the cache empty. If a key is absent from the Keychain and `devFallback` provides it, the cache uses the fallback (never written to the Keychain).
  - `getClaudeApiKey(): string | undefined`, `getFishAudioApiKey(): string | undefined`: read the cache.
  - `setApiKeys(keys: { claude?: string; fish?: string }): Promise<void>`: trims each provided value, writes it with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, updates the cache; omitted fields are untouched; an empty string after trimming is ignored.
  - `clearApiKeys(): Promise<void>`: deletes both Keychain items and empties the cache.
  - `hasRequiredKeys(): boolean`.
  - `maskKey(key: string | undefined): string`: `'••••' + last 4 chars`, or `''` when undefined/empty.
  - Keychain item names: `emomate.claudeApiKey`, `emomate.fishAudioApiKey`.

- [ ] **Step 1:** `npx expo install expo-secure-store`. Create `__mocks__/expo-secure-store.ts`: an in-memory map implementing `getItem`, `setItemAsync`, `deleteItemAsync`, the `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` constant, and a test helper `__reset()`; a `__failNextGet()` helper makes the next `getItem` throw.
- [ ] **Step 2: Write the failing tests** (`keyStore.test.ts`, call `__reset()` and re-import the module via `jest.isolateModules` or an exported `__resetCacheForTests()` between tests):
  - `hasRequiredKeys is false before hydrate`.
  - `setApiKeys stores trimmed values and both getters return them`: `setApiKeys({claude:'  sk-ant-abc \n', fish:'fish123'})` → getters return `'sk-ant-abc'` and `'fish123'`; `hasRequiredKeys()` true.
  - `hydrate restores keys written earlier`: after `setApiKeys`, reset only the cache, `hydrateApiKeys()`, getters return the values.
  - `hydrate survives a Keychain read error`: `__failNextGet()`; `hydrateApiKeys()` does not throw; `hasRequiredKeys()` false.
  - `devFallback fills missing keys without writing them`: `hydrateApiKeys({claude:'dev-c', fish:'dev-f'})` → getters return them; the mock map is empty.
  - `Keychain value wins over devFallback`.
  - `setApiKeys with only claude leaves fish untouched`; `setApiKeys({fish:'   '})` changes nothing.
  - `clearApiKeys empties cache and Keychain`.
  - `maskKey` returns `'••••wxyz'` for `'abcdwxyz'`, `''` for `undefined`.
  - `setApiKeys passes keychainAccessible AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (assert on the mock's recorded options).
- [ ] **Step 3:** Run `npx jest src/capabilities/apiKeys/keyStore.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 4:** Implement `keyStore.ts` per the Interfaces block; the cache is a module-level object. Export a `__resetCacheForTests()` guarded by a comment that it exists for tests only. Create the barrel `index.ts` exporting everything above (later tasks add their exports).
- [ ] **Step 5:** Run the tests again. Expected: all pass. `npx tsc --noEmit` clean.
- [ ] **Step 6:** Commit: `feat(EmoMate): add Keychain-backed API key store`.

---

### Task 4: Key validation

**Files:**
- Create: `src/capabilities/apiKeys/validateKeys.ts`
- Modify: `src/capabilities/apiKeys/index.ts`
- Test: `src/capabilities/apiKeys/validateKeys.test.ts`

**Interfaces:**
- Consumes: `CLAUDE_API_CONFIG` (`baseURL`, `version`), `getClaudeModelFor`, `getThinkingOff` from `src/constants/ai.ts`.
- Produces:
  - `type KeyValidationResult = { status: 'valid'; warning?: string } | { status: 'invalid' } | { status: 'unverified'; message: string }`
  - `validateClaudeKey(key: string, fetchImpl?: typeof fetch): Promise<KeyValidationResult>`
  - `validateFishKey(key: string, fetchImpl?: typeof fetch): Promise<KeyValidationResult>`
  - Both trim the key first and default `fetchImpl` to global `fetch`.

- [ ] **Step 1: Write the failing tests** with a fake `fetchImpl`:
  - Claude: 200 → `valid`; 401 → `invalid`; 429 → `unverified`; 500 → `unverified`; rejected fetch (`TypeError('Network request failed')`) → `unverified`.
  - Claude request shape: URL is `CLAUDE_API_CONFIG.baseURL`, method POST, header `x-api-key` equals the trimmed key, body JSON has `max_tokens: 1`, `model` equal to `getClaudeModelFor('emotionAnalysis')`, and `thinking` equal to `getThinkingOff(model)`.
  - Fish: 200 with `{has_credit:true}` → `valid` without warning; 200 with `{has_credit:false}` → `valid` with a non-empty `warning`; 401 → `invalid`; 503 → `unverified`; network error → `unverified`. URL is `https://api.fish.audio/wallet/self/api-credit`, header `Authorization` is `Bearer <trimmed key>`.
- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3:** Implement both functions. Messages in `unverified` are Chinese user-facing text ("暂时无法验证,请检查网络后重试"). Never include the key in any returned message.
- [ ] **Step 4:** Run; expected pass. Commit: `feat(EmoMate): validate Claude and Fish Audio keys before saving`.

---

### Task 5: Key-rejected event and 401 reporting

**Files:**
- Create: `src/capabilities/apiKeys/keyRejection.ts`
- Modify: `src/capabilities/apiKeys/index.ts`, `src/hooks/useChatAI.ts` (error branch near line 358), `src/capabilities/vision/claudeVision.ts` (both fetch sites), `src/capabilities/emotion/emotionAnalysis.ts`, `src/hooks/useMemoryExtraction.ts`, `src/capabilities/speak/fishAudioAPI.ts` (status handling near line 175)
- Test: `src/capabilities/apiKeys/keyRejection.test.ts`

**Interfaces:**
- Produces:
  - `type KeyProvider = 'claude' | 'fish'`
  - `reportKeyRejected(provider: KeyProvider): void`
  - `subscribeKeyRejected(listener: (provider: KeyProvider) => void): () => void` (returns an unsubscribe function)

- [ ] **Step 1: Write the failing tests:** `listener receives the provider`; `unsubscribe stops delivery`; `a throwing listener does not block others`.
- [ ] **Step 2:** Run; expected FAIL. Implement `keyRejection.ts`; run; expected pass.
- [ ] **Step 3:** At each request site above, where the HTTP status is already inspected, call `reportKeyRejected('claude' | 'fish')` when the status is exactly 401, before the existing error handling (behavior otherwise unchanged).
- [ ] **Step 4:** `npx tsc --noEmit` clean; `npm test` passes. Commit: `feat(EmoMate): report rejected API keys from request sites`.

---

### Task 6: `ApiKeysScreen`

**Files:**
- Create: `src/screens/ApiKeysScreen.tsx`
- Modify: `src/screens/index.ts`, `src/types/navigation.ts`
- Test: `src/screens/ApiKeysScreen.test.tsx`

**Interfaces:**
- Consumes: Task 3 (`getClaudeApiKey`, `getFishAudioApiKey`, `setApiKeys`, `clearApiKeys`, `maskKey`), Task 4 (`validateClaudeKey`, `validateFishKey`, `KeyValidationResult`).
- Produces:
  - `RootStackParamList.ApiKeys: { mode: 'setup' | 'edit' }`, and `ApiKeysScreenNavigationProp`.
  - Default export `ApiKeysScreen: React.FC<NativeStackScreenProps<RootStackParamList, 'ApiKeys'>>`.
  - Behavior: two `secureTextEntry` fields (labels "Claude API Key", "Fish Audio API Key"), each with a one-line hint of where to get it (`console.anthropic.com`, `fish.audio`), and a Save button. A note in the setup mode states usage is billed to the user's own accounts.
  - Setup mode: Save disabled until both fields are non-empty (after trim). On success `navigation.replace('Home')`. No back button.
  - Edit mode: fields start empty with the masked saved value as placeholder; an empty field means "keep". Save needs at least one non-empty field. On success `navigation.goBack()`. A "清除所有 Key" action asks for confirmation (`Alert.alert`), calls `clearApiKeys()`, then `navigation.reset({ index: 0, routes: [{ name: 'ApiKeys', params: { mode: 'setup' } }] })`.
  - Save flow: trim → validate each provided key → if any result is `invalid` show which one is invalid and save nothing → if any is `unverified` show its message and save nothing → otherwise `setApiKeys` with the provided keys (a Fish `warning` is shown but does not block). While validating, the button is disabled and shows a spinner.

- [ ] **Step 1: Write the failing tests** (mock `../capabilities/apiKeys` and a navigation object with `replace`, `goBack`, `reset`; use Testing Library `render`, `fireEvent`, `waitFor`):
  - `setup: Save is disabled until both fields are filled`.
  - `setup: valid keys are trimmed, validated, saved, then navigates to Home`: input `'  c-key \n'` / `' f-key '` → `validateClaudeKey` called with `'c-key'`, `setApiKeys` called with `{claude:'c-key', fish:'f-key'}`, `navigation.replace` called with `'Home'`.
  - `setup: an invalid Claude key shows an error and saves nothing`.
  - `setup: an unverified (network) result shows the retry message, differs from the invalid message, and saves nothing`.
  - `double press while validating sends one request` (validate mock returns a pending promise; press twice; expect one call).
  - `edit: changing only the Claude field saves only claude`: `setApiKeys` called with `{claude:'new'}` (no `fish` property), Fish not validated.
  - `edit: shows the masked saved key as placeholder`.
  - `edit: clearing keys confirms, clears, and resets to setup`: mock `Alert.alert` to invoke the confirm button; expect `clearApiKeys` called and `navigation.reset` called with the setup route.
- [ ] **Step 2:** Run; expected FAIL.
- [ ] **Step 3:** Implement the screen with NativeWind classes matching `WelcomeScreen`/`Header` styling; add the route type; export from `src/screens/index.ts`.
- [ ] **Step 4:** Run; expected pass. `npx tsc --noEmit` clean. Commit: `feat(EmoMate): add API key setup and edit screen`.

---

### Task 7: Wire the screen into the app

**Files:**
- Modify: `App.tsx`, `src/screens/WelcomeScreen.tsx` (`handleGetStarted`, around line 47), `src/components/Header.tsx` (`menuOptions`), `src/screens/HomeScreen.tsx` (toast subscription), `src/constants/ai.ts` (lines 54-62), `src/utils/debug.ts` (verify only)
- Test: `src/constants/ai.test.ts` (extend)

**Interfaces:**
- Consumes: Task 3 barrel exports, Task 5 `subscribeKeyRejected`, Task 6 route `ApiKeys`.

- [ ] **Step 1: Write the failing test** in `ai.test.ts`: after `setApiKeys({claude:'c', fish:'f'})` from the key store, `getClaudeApiKey()` and `getFishAudioApiKey()` imported from `src/constants/ai` return `'c'` and `'f'`; `getAICapabilities()` marks `text_conversation` and `voice_synthesis` available. Run; expected FAIL.
- [ ] **Step 2:** In `ai.ts`, make the two getters delegate to the key store (re-export, no duplicate definitions); remove the `Constants.expoConfig?.extra` key reads. Run the test; expected pass.
- [ ] **Step 3:** `App.tsx`: before rendering the navigator, call `hydrateApiKeys(__DEV__ ? { claude: Constants.expoConfig?.extra?.claudeApiKey, fish: Constants.expoConfig?.extra?.fishAudioApiKey } : undefined)` once (a `useState` flag set after it runs; render `null` until then). Register `<Stack.Screen name='ApiKeys' component={ApiKeysScreen} />`.
- [ ] **Step 4:** `WelcomeScreen.handleGetStarted`: when permissions are granted, navigate to `ApiKeys` with `{ mode: 'setup' }` if `!hasRequiredKeys()`, else `Home` as before.
- [ ] **Step 5:** `Header.tsx`: add a `menuOptions` item `{ id: 'api-keys', label: 'API Key', icon: '🔑', onPress }` that closes the modal and navigates to `ApiKeys` with `{ mode: 'edit' }`.
- [ ] **Step 6:** `HomeScreen.tsx`: in an effect, `subscribeKeyRejected` and call the existing `showError` with "API Key 无效或已过期,请在设置中更新"; return the unsubscribe function. Avoid repeating the toast more than once per 10 seconds.
- [ ] **Step 7:** Verify no key is logged: `grep -rn "apiKey\|ApiKey" src --include=*.ts --include=*.tsx | grep -i "console\.\|debugLog\|debugError"` must show no line that prints a key value; fix any that do. `npx tsc --noEmit` clean; `npm test` passes.
- [ ] **Step 8:** Commit: `feat(EmoMate): gate the app on API keys and add settings entry`.

---

### Task 8: Keep the owner's keys out of release builds

**Files:**
- Create: `config/keyExtra.ts`
- Modify: `app.config.ts` (lines 69-76, the `extra` block)
- Test: `config/keyExtra.test.ts`

**Interfaces:**
- Produces: `resolveKeyExtra(env: { EAS_BUILD_PROFILE?: string; CLAUDE_API_KEY?: string; FISH_AUDIO_API_KEY?: string }): { claudeApiKey?: string; fishAudioApiKey?: string }`: returns the keys only when `EAS_BUILD_PROFILE` is `undefined` or `'development'`; otherwise `{}`.

- [ ] **Step 1: Write the failing tests:** unset profile → both keys returned; `'development'` → both returned; `'preview'` → `{}`; `'production'` → `{}` even when both env vars are set; unset profile with no env vars → both `undefined`.
- [ ] **Step 2:** Run; expected FAIL. Implement; run; expected pass.
- [ ] **Step 3:** In `app.config.ts`, spread `...resolveKeyExtra(process.env)` into `extra` in place of the two key lines.
- [ ] **Step 4:** Verify config loading: `npx expo config --type public` prints a config with `extra.claudeApiKey` present when run locally with `.env`; and `EAS_BUILD_PROFILE=production npx expo config --type public` prints `extra` without either key. If Expo cannot import `config/keyExtra.ts` from `app.config.ts`, define the function inside `app.config.ts`, export it, and point the test at that file instead.
- [ ] **Step 5:** Commit: `fix(EmoMate): never bundle the owner's API keys in preview or production builds`.

---

### Task 9: Docs

**Files:**
- Modify: `CLAUDE.md` (EmoMate), `../CLAUDE.md`, `.env.example`, `docs/AI_SYSTEM.md` (if it describes key handling)

- [ ] **Step 1:** In both `CLAUDE.md` files: replace "No test runner" with the `npm test` / `npm run test:watch` commands; replace the "API keys are bundled" known risk with a description of the Keychain store and the `EAS_BUILD_PROFILE` rule; add the new module to the layout lists; remove "Testing framework" from the planned list in the root file.
- [ ] **Step 2:** `.env.example`: note that these keys are for local development builds only and that release builds ignore them.
- [ ] **Step 3:** Run `npm test` and `npx tsc --noEmit` one last time; expected pass and clean. Commit: `docs(EmoMate): document test setup and user-supplied API keys`.

---

## Self-review notes

- Spec coverage: test framework → Tasks 1-2; storage + sync getters + dev prefill → 3; validation → 4; 401 toast → 5, 7; screen modes + masking + clear → 6; gating, settings entry, hydrate → 7; `extra` guard → 8; docs → 9. Pre-submission items stay out of scope as the spec says.
- Name consistency: `hydrateApiKeys`, `setApiKeys`, `clearApiKeys`, `hasRequiredKeys`, `maskKey`, `validateClaudeKey`, `validateFishKey`, `reportKeyRejected`, `subscribeKeyRejected`, `resolveKeyExtra` are used with identical signatures wherever referenced.
- My calls beyond the spec: Claude validation uses `getClaudeModelFor('emotionAnalysis')` (the cheapest-call usage, currently Haiku 5.5); the dev fallback is passed into `hydrateApiKeys` from `App.tsx` so it stays testable; toast rate limit of 10 seconds.
