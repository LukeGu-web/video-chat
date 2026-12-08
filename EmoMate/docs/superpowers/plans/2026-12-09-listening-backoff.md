# Listening Backoff Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restart listening ~300ms after a healthy empty session; keep the growing backoff only for sessions that fail fast or report an error.

**Architecture:** `useSpeechToText` adds `durationMs` and `errorCode` to each published `SpeechSession`. A pure classifier decides "healthy end" vs "failure". The pure `listeningReducer` uses it on `SESSION_ENDED`: healthy → short restart and streak reset; failure → existing growing backoff.

**Tech Stack:** TypeScript 6, React Native 0.88 / Expo SDK 58, expo-speech-recognition, jest-expo.

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-09-listening-backoff-design.md`

## Global Constraints

- `MIN_HEALTHY_SESSION_MS = 1000`, `QUICK_RESTART_MS = 300`, in `listeningConfig.ts`.
- `BACKOFF_STEPS_MS` stays `[500, 1000, 2000, 4000, 8000, 10000]`.
- Healthy end codes: `no-speech`, `speech-timeout`, `aborted`, and `null` (no error).
- Fatal errors and accepted utterances behave exactly as today.
- Code comments in English. All commands run from `EmoMate/`.
- Branch `fix/listening-backoff`; do not merge before the on-device check (Task 4).

## Review Focus

1. A long session that ends with a non-fatal, non-silence error (`audio-capture`, `busy`, `interrupted`) must still back off — test in Task 1 and Task 2.
2. Fail, fail, healthy, fail must restart the growth at 500ms, not continue at 2000ms — test in Task 2.
3. Exactly 1000ms counts as healthy, 999ms as failure — test in Task 1.
4. A session whose `start` event never fired reports `durationMs: 0` and backs off — covered by Task 1 (duration 0) plus the Task 3 wiring rule.
5. An error code from one session must not leak into the next — Task 3 resets both refs per session (reviewer checks; hook has no unit test).

---

### Task 1: Session classifier + config

**Files:**
- Modify: `src/capabilities/listen/listeningConfig.ts`
- Modify: `src/capabilities/listen/speechErrors.ts`
- Test: `src/capabilities/listen/speechErrors.test.ts`

**Interfaces:**
- Produces: `MIN_HEALTHY_SESSION_MS: number`, `QUICK_RESTART_MS: number` (config); `isHealthyEmptySession(durationMs: number, errorCode: string | null): boolean` (speechErrors.ts, exported through the barrel already).

- [ ] **Step 1: Write the failing tests** in `speechErrors.test.ts`:

```ts
describe('isHealthyEmptySession', () => {
  it('treats a long session without an error as healthy', () => {
    expect(isHealthyEmptySession(5000, null)).toBe(true);
  });
  it.each(['no-speech', 'speech-timeout', 'aborted'])('treats a long session ending with %s as healthy', (code) => {
    expect(isHealthyEmptySession(5000, code)).toBe(true);
  });
  it('treats exactly 1000ms as healthy and 999ms as a failure', () => {
    expect(isHealthyEmptySession(1000, null)).toBe(true);
    expect(isHealthyEmptySession(999, null)).toBe(false);
  });
  it('treats a session that never started (0ms) as a failure', () => {
    expect(isHealthyEmptySession(0, null)).toBe(false);
  });
  it.each(['audio-capture', 'busy', 'interrupted', 'network', 'unknown'])('treats a long session ending with %s as a failure', (code) => {
    expect(isHealthyEmptySession(5000, code)).toBe(false);
  });
});
```

- [ ] **Step 2:** `npx jest src/capabilities/listen/speechErrors.test.ts` → FAIL (`isHealthyEmptySession` is not a function).
- [ ] **Step 3:** Add the two constants to `listeningConfig.ts` with doc comments; add `isHealthyEmptySession` to `speechErrors.ts` (healthy = `durationMs >= MIN_HEALTHY_SESSION_MS` and code is `null` or in a `HEALTHY_END_CODES` list).
- [ ] **Step 4:** Same jest command → PASS.
- [ ] **Step 5:** Commit `feat(EmoMate): classify empty listening sessions as healthy or failed`.

### Task 2: Reducer uses the classifier

**Files:**
- Modify: `src/capabilities/listen/listeningMachine.ts` (`ListeningEvent` `SESSION_ENDED`, the non-accepted branch)
- Test: `src/capabilities/listen/listeningMachine.test.ts`

**Interfaces:**
- Consumes: `isHealthyEmptySession`, `QUICK_RESTART_MS` (Task 1).
- Produces: `SESSION_ENDED` event shape `{ type: 'SESSION_ENDED'; transcript: string; fatalError: boolean; durationMs: number; errorCode: string | null; now: number }`.

- [ ] **Step 1: Update the test helper and write failing tests.** Change `ended` to take an options object so existing calls keep working:

```ts
const ended = (
  transcript: string,
  opts: { now?: number; fatalError?: boolean; durationMs?: number; errorCode?: string | null } = {}
): ListeningEvent => ({
  type: 'SESSION_ENDED',
  transcript,
  fatalError: opts.fatalError ?? false,
  durationMs: opts.durationMs ?? 5000,
  errorCode: opts.errorCode ?? null,
  now: opts.now ?? 0,
});
const failed = (errorCode: string | null = null, durationMs = 0) => ended('', { durationMs, errorCode });
```

Update existing call sites that passed positional `now` / `fatalError` to the options form. Rewrite the two existing backoff tests to use `failed()` (they test the failure path). New tests:

- `'restarts quickly after a healthy empty session'`: `run([open, ended('')])` → phase `backoff`, `restartDelay === 300`, `emptyStreak === 0`; then `timer('restart')` → phase `listening`, `startStt` emitted.
- `'restarts quickly after a long session whose text was filtered out'`: `ended('嗯', { now: 60000 })` (outside the short-reply window) → `restartDelay === 300`.
- `'keeps 300ms for many healthy empty sessions in a row'`: 7 rounds of `ended('')` + `timer('restart')` → every delay `300`.
- `'backs off on a long session that ended with audio-capture'`: `ended('', { errorCode: 'audio-capture' })` → `restartDelay === 500`, `emptyStreak === 1`.
- `'resets the failure streak after a healthy empty session'`: `failed(), failed(), ended(''), failed()` (each followed by `timer('restart')`) → delays `[500, 1000, 300, 500]`.

- [ ] **Step 2:** `npx jest src/capabilities/listen/listeningMachine.test.ts` → new tests FAIL (delay 500 instead of 300), plus type errors on the new fields until Step 3.
- [ ] **Step 3:** Add `durationMs` and `errorCode` to the `SESSION_ENDED` event type; in the non-accepted branch, if `isHealthyEmptySession(event.durationMs, event.errorCode)` go to `backoff` with `emptyStreak: 0` and restart delay `QUICK_RESTART_MS`, else keep the current growing backoff. Update the phase-list comment for `backoff` ("waiting before restarting: short after a healthy end, growing after failures").
- [ ] **Step 4:** `npx jest src/capabilities/listen` → all PASS.
- [ ] **Step 5:** Commit `fix(EmoMate): back off only on failed listening sessions`.

### Task 3: Wire session duration and error code; logs; docs

**Files:**
- Modify: `src/capabilities/listen/useSpeechToText.ts`
- Modify: `src/capabilities/listen/useContinuousListening.ts`
- Modify: `docs/OTHER_FEATURES.md:79`

**Interfaces:**
- Consumes: `SESSION_ENDED` shape (Task 2).
- Produces: `SpeechSession` gains `durationMs: number` and `errorCode: string | null`.

- [ ] **Step 1:** In `useSpeechToText`: add `sessionStartedAtRef: number | null` and `sessionErrorRef: string | null`. `start` handler sets `sessionStartedAtRef = Date.now()`. `error` handler sets `sessionErrorRef = event.error` (alongside the existing fatal flag). `end` handler publishes `durationMs = startedAt === null ? 0 : Date.now() - startedAt` and `errorCode = sessionErrorRef`, then resets both refs to `null`. `startListening()` resets both refs before calling the module (an `error` can arrive before `start`, so do not reset the error in the `start` handler). `publishFailedSession` publishes `durationMs: 0, errorCode: null`.
- [ ] **Step 2:** In `useContinuousListening`, pass `durationMs` and `errorCode` into `SESSION_ENDED`. In `dispatch`, when the new phase is `backoff`, append the restart delay and kind to the existing `Listening` log line, e.g. `listening -> backoff (SESSION_ENDED) wait=300ms quick dur=5230 err=no-speech @…` (`quick` when `emptyStreak === 0`, else `fail#<streak>`; `dur`/`err` from the event).
- [ ] **Step 3:** Update `docs/OTHER_FEATURES.md` line 79: a session that ran at least 1 s and ended without an error (silence, filtered text) restarts after 300 ms; sessions shorter than 1 s or ending with an error back off 0.5→1→2→4→8→10 s; a healthy end or a valid utterance resets it.
- [ ] **Step 4:** `npx tsc --noEmit` → no errors; `npm test` → all PASS.
- [ ] **Step 5:** Commit `fix(EmoMate): report session duration and error code to the listening machine`.

### Task 4: On-device check, then close the TODO

**Files:**
- Modify: `docs/TODO.md:54`

- [ ] **Step 1:** User runs `DEBUG_TAGS=Listening npm run debug`, fully kills and reopens the app, and watches Metro. Check:
  1. Silent for over a minute: every `-> backoff` line shows `wait=300ms quick`, no growth.
  2. Talk after a long silence: the first sentence is recognized whole.
  3. Normal turn (speak → 兰兰 replies → speak again) works as before.
- [ ] **Step 2:** If any check fails, stop and debug (superpowers:systematic-debugging) before continuing.
- [ ] **Step 3:** Tick the "不间断监听的 backoff 漏话" item in `docs/TODO.md`; commit `docs(EmoMate): listening backoff verified on device`.
