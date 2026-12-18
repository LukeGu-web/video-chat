# Settings Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the settings modal on the home screen with a sectioned `Settings` stack screen, so back from any page opened in it returns to Settings.

**Architecture:** New `SettingsScreen` registered in the root native stack; the gear in `Header` navigates to it. The home screen's pause relies only on `useIsFocused` (Home stays mounted in the stack, so the camera stays mounted as before); the modal-only `menuOpen` / `onMenuOpenChange` wiring is removed.

**Tech Stack:** React Native 0.88, React Navigation v7 native stack, NativeWind classes, Zustand (`listeningStore`), jest-expo + React Native Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-18-settings-page-design.md`

## Global Constraints

- Sections and order, copy verbatim: 记录（💬 聊天记录 / 📸 观察记录 / 📋 助手记录）· 人物（👥 人物）· 配置（✉️ Gmail / 🔑 API Key）· 通用（🔇 麦克风静音 / 🎙️ 语音识别 / 🗑️ 重置账户）.
- Gmail row only when `gmailEnabled()` is true.
- 重置账户 is the last row, red text; confirmation dialog copy and behavior unchanged from `Header.tsx` (title `重置账户`, same message, buttons `取消` / `重置`, then `resetAllData()` and `navigation.reset({ index: 0, routes: [{ name: 'Welcome' }] })`).
- Mic mute is a `Switch` on the Settings page bound to `listeningStore` `isMicMuted` / `toggleMicMuted`; toggling does not leave the page.
- Header bar copies the other sub-pages: `← 返回` (`navigation.goBack()`), title `设置`.
- Page scrolls (`ScrollView`).
- Code comments in English.

## Review Focus

1. Reset from Settings → Welcome screen, with no stale Settings/Home underneath (`navigation.reset`) — test in Task 1.
2. Cancel on the reset dialog keeps the user on Settings and calls nothing — test in Task 1.
3. Toggling mute on Settings must not navigate — test in Task 1.
4. Home pause: with the modal gone, `isActive` must equal `isFocused`; nothing else may still read `menuOpen` — enforced by `npx tsc --noEmit` in Task 2.
5. Gear pressed on Home navigates to `Settings` exactly once and renders no modal — test in Task 2.

---

### Task 1: SettingsScreen and route

**Files:**
- Create: `src/screens/SettingsScreen.tsx`
- Create: `src/screens/SettingsScreen.test.tsx`
- Modify: `src/types/navigation.ts` (add `Settings: undefined` to `RootStackParamList`, add `SettingsScreenNavigationProp`)
- Modify: `src/screens/index.ts` (export `SettingsScreen`)
- Modify: `App.tsx:175-184` (add `<Stack.Screen name='Settings' component={SettingsScreen} />` after `Home`)

**Interfaces:**
- Produces: route name `'Settings'` (no params); `SettingsScreen: React.FC<{ navigation: SettingsScreenNavigationProp }>` (default export), same prop style as `GmailScreen`.

- [ ] **Step 1: Write the failing tests** in `src/screens/SettingsScreen.test.tsx`

Mock like `Header.test.tsx` does: `../store/listeningStore` (selector over `{ isMicMuted, toggleMicMuted: mockToggle }`), `../capabilities/account` (`resetAllData: mockReset` resolving), `../capabilities/assistant/gmail/gmailConfig` (`gmailEnabled: () => mockGmailEnabled()`); spy `Alert.alert`. Pass `navigation = { navigate, goBack, reset }` mocks as a prop.

```tsx
it('shows the four section titles', ...)            // getByText('记录'|'人物'|'配置'|'通用')
it.each([
  ['聊天记录', 'ChatHistory', undefined],
  ['观察记录', 'ObservationTimeline', undefined],
  ['助手记录', 'AssistantLog', undefined],
  ['人物', 'People', undefined],     // the row, not the section title: use getAllByText(...).at(-1)
  ['API Key', 'ApiKeys', { mode: 'edit' }],
  ['语音识别', 'SpeechRecognition', undefined],
])('row %s navigates to %s', ...)                    // expect(navigate).toHaveBeenCalledWith(route, params) — params omitted when undefined
it('hides Gmail when not configured', ...)           // queryByText('Gmail') === null
it('shows Gmail when configured and navigates', ...) // navigate('Gmail')
it('mute switch toggles without navigating', ...)    // fireEvent(getByRole('switch'), 'valueChange', true); mockToggle called once; navigate not called
it('back goes back', ...)                            // press '← 返回' → goBack called
it('reset asks first; 重置 resets data then goes to Welcome', ...)
  // press '重置账户' → Alert.alert called with title '重置账户'; invoke the '重置' button's onPress;
  // await → mockReset called; reset called with { index: 0, routes: [{ name: 'Welcome' }] }
it('reset cancel does nothing', ...)                 // invoke '取消' onPress (may be undefined) → mockReset and reset not called
```

- [ ] **Step 2: Run tests, verify they fail**

Run: `npx jest src/screens/SettingsScreen.test.tsx`
Expected: FAIL, cannot find module `./SettingsScreen`.

- [ ] **Step 3: Implement `SettingsScreen`**

`SafeAreaView` + header bar copied from `SpeechRecognitionScreen.tsx:69-76` (title `设置`), then a `ScrollView` of sections. Data-driven: an array of `{ title: string; rows: Row[] }` where `Row = { id; label; icon; onPress; value?: boolean; danger?: boolean }`; a row with `value` renders a `Switch` (`onValueChange={toggleMicMuted}`), else a `›` chevron; `danger` renders the label in red and no chevron. Section title: small gray text above a white rounded card; row style follows the old modal rows (icon tile, label, divider between rows). Move `confirmReset` from `Header.tsx` here unchanged except no `setIsModalVisible` / `onMenuOpenChange`. Register route, type and barrel export as listed in Files.

- [ ] **Step 4: Run tests, verify they pass**

Run: `npx jest src/screens/SettingsScreen.test.tsx && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/screens/SettingsScreen.tsx src/screens/SettingsScreen.test.tsx src/types/navigation.ts src/screens/index.ts App.tsx
git commit -m "feat(settings): sectioned settings screen"
```

### Task 2: Gear opens Settings; drop the modal and menuOpen; docs

**Files:**
- Modify: `src/components/Header.tsx` (remove modal, menu options, `confirmReset`, `HeaderProps.onMenuOpenChange`, now-unused imports; gear `onPress={() => navigation.navigate('Settings')}`)
- Modify: `src/components/Header.test.tsx` (replace all four tests)
- Modify: `src/screens/HomeScreen.tsx:47-55,300` (delete `menuOpen` state and its effect; `const isActive = isFocused;` keep the comment that everything pauses while the user is in settings; `<Header />` without props)
- Modify docs: `../CLAUDE.md` (root: "Paused while the user is in settings (menu open or a page opened from it)" → "in the settings page or a page opened from it"), `CLAUDE.md` ("Settings pause" bullet: drop `Header onMenuOpenChange`, say settings page; "settings menu" → "settings page" in the API key and mic mute lines), `docs/OTHER_FEATURES.md:81,83`, `docs/EMOTION_VISION.md:87,180`, `docs/MEMORY_SYSTEM.md:98`, `docs/VISION_FEATURES.md:37` ("设置菜单" → "设置页"; OTHER_FEATURES:81 "设置菜单打开,或从菜单进了别的页面" → "在设置页或从设置页进了别的页面")
- Modify: `docs/TODO.md:80` (item 18: reword for the settings page — 进设置页 / 从设置页进其他页面 / 回主页后恢复 — and add a note that it needs a device re-test after this change)

**Interfaces:**
- Consumes: route `'Settings'` from Task 1.
- Produces: `Header: React.FC` with no props.

- [ ] **Step 1: Rewrite `Header.test.tsx`**

Keep the `useNavigation` mock; drop the store/account/gmail mocks.

```tsx
it('gear opens the Settings page', ...)  // press '⚙️' → mockNavigate called once with 'Settings'
it('renders no settings modal', ...)     // queryByText('设置') === null && queryByText('关闭') === null after pressing the gear
```

- [ ] **Step 2: Run, verify fail**

Run: `npx jest src/components/Header.test.tsx`
Expected: FAIL (navigate not called with 'Settings'; modal text present).

- [ ] **Step 3: Simplify `Header.tsx`, remove `menuOpen` from `HomeScreen.tsx`, update docs** as listed in Files.

- [ ] **Step 4: Verify**

Run: `npx tsc --noEmit && npm test`
Expected: no type errors; whole suite passes. Also `grep -rn "onMenuOpenChange\|menuOpen" src` returns nothing.

- [ ] **Step 5: Commit**

```bash
git add src/components/Header.tsx src/components/Header.test.tsx src/screens/HomeScreen.tsx ../CLAUDE.md CLAUDE.md docs/
git commit -m "feat(settings): gear opens the settings page; pause follows focus only"
```

### Device check (after both tasks, with the user)

Dev build on the phone: gear → Settings; each row opens its page and `← 返回` comes back to Settings; Settings `← 返回` → Home. While on Settings or any sub-page: no listening, camera inactive, no proactive line; back on Home everything resumes. Mute switch works in place. Reset goes to Welcome. Then tick TODO item 18.
