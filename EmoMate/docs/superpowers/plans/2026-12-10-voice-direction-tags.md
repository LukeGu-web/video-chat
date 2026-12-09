# Voice Direction Tags Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 兰兰 writes `[小声]` / `[laughing]` / `[break]` tags in her replies; Fish Audio receives them, subtitles / lip sync / chat history never show them, at most 2 per reply.

**Architecture:** A new pure module `src/capabilities/speak/ttsText.ts` holds all text cleaning (the three existing functions move there from `fishAudioAPI.ts`, plus voice-tag helpers and a per-reply tag limiter). `useChatAI` splits each sentence into a speech text (tags kept) and a display text (tags stripped); the TTS queue item carries both. The prompt tells her when and how to use tags.

**Tech Stack:** TypeScript, jest-expo. All commands run in `EmoMate/`.

**Spec:** `docs/superpowers/specs/2026-12-10-voice-direction-tags-design.md`

## Global Constraints

- Branch `feat/voice-tags` (already checked out, built on `feat/fish-s3-pro`).
- Code comments in English.
- Square brackets `[...]` are voice tags: kept for Fish Audio, removed everywhere the user reads or the avatar mouths. Round brackets `( )` / `（ ）` and `【 】` are still removed entirely (spoken and shown).
- At most `VOICE_TAGS_PER_REPLY = 2` tags per reply reach Fish Audio; extra tags are dropped, their words still spoken. `<action>` and other hidden tags do not count.
- The emotion `textPrefix` (`[excited]` / `[sad]`) is added only to a sentence that has no tag of her own.
- `npx tsc --noEmit` stays clean; `npm test` stays green.

## Review Focus

1. A tag in a sentence with no words (`[laughing]~`) — expected: the tag moves to the start of the next sentence, nothing is spoken alone. Test in Task 2 (`carries a tag-only sentence into the next one`).
2. A sentence-ending character inside a tag (`[笑着呀]`, since `呀` ends a sentence) — expected: no split inside an open `[`. Test in Task 1 (`hasOpenBracket`) and used by the splitter in Task 3.
3. A reply that ends with an unclosed `[` (`好的[小`) — expected: the fragment is neither spoken nor shown. Test in Task 1 (`drops an unclosed bracket at the end`).
4. A tag-only sentence at the very end of the reply — expected: dropped, nothing spoken. Test in Task 2 (`flush drops leftover tags`).
5. Proactive lines / greetings (fixed text, no tags, no `displayText`) — expected: subtitles still show them. Covered in Task 3 by `item.displayText ?? item.text`.

---

### Task 1: `ttsText.ts` — text cleaning with voice tags

**Files:**
- Create: `src/capabilities/speak/ttsText.ts`
- Create: `src/capabilities/speak/ttsText.test.ts`
- Modify: `src/capabilities/speak/fishAudioAPI.ts:9-80` (move the three functions out; re-export them so existing imports keep working)

**Interfaces:**
- Produces (all exported from `ttsText.ts`):
  - `stripActionDescriptions(text: string): string` — moved; now removes `( )`, `（ ）`, `【 】` only, **keeps** `[ ]`.
  - `sanitizeTextForTTS(text: string): string` — moved, otherwise unchanged; tags survive it.
  - `hasMeaningfulContent(text: string): boolean` — moved; judges the text with voice tags removed.
  - `stripVoiceTags(text: string): string` — removes every `[...]` and a trailing unclosed `[...` fragment, collapses spaces, trims.
  - `hasVoiceTag(text: string): boolean`
  - `hasOpenBracket(text: string): boolean` — true when the last `[` has no `]` after it.
  - `applyEmotionPrefix(text: string, prefix: string): string` — returns `text` unchanged when `prefix` is empty or `hasVoiceTag(text)`, else `` `${prefix} ${text}` ``.

- [ ] **Step 1: Write the failing tests** in `ttsText.test.ts`

```ts
import { stripActionDescriptions, sanitizeTextForTTS, hasMeaningfulContent,
  stripVoiceTags, hasVoiceTag, hasOpenBracket, applyEmotionPrefix } from './ttsText';

describe('stripActionDescriptions', () => {
  it('removes round and 【】 brackets but keeps square ones', () => {
    expect(stripActionDescriptions('[小声]好的(微笑)呀【挥手】')).toBe('[小声]好的呀');
    expect(stripActionDescriptions('（轻声）嗯')).toBe('嗯');
  });
});
describe('sanitizeTextForTTS', () => {
  it('keeps voice tags', () => {
    expect(sanitizeTextForTTS('[laughing] 好呀~')).toBe('[laughing] 好呀——');
  });
});
describe('hasMeaningfulContent', () => {
  it('ignores tags', () => {
    expect(hasMeaningfulContent('[laughing]~')).toBe(false);
    expect(hasMeaningfulContent('[break]好')).toBe(true);
  });
});
describe('stripVoiceTags', () => {
  it('removes all tags', () => {
    expect(stripVoiceTags('[小声] 其实[break]我也想你')).toBe('其实我也想你');
  });
  it('drops an unclosed bracket at the end', () => {
    expect(stripVoiceTags('好的[小')).toBe('好的');
  });
});
describe('hasVoiceTag / hasOpenBracket', () => {
  it('detects tags and open brackets', () => {
    expect(hasVoiceTag('[break]好')).toBe(true);
    expect(hasVoiceTag('好')).toBe(false);
    expect(hasOpenBracket('[笑着')).toBe(true);
    expect(hasOpenBracket('[笑着]呀')).toBe(false);
  });
});
describe('applyEmotionPrefix', () => {
  it('adds the prefix only without her own tag', () => {
    expect(applyEmotionPrefix('好呀', '[excited]')).toBe('[excited] 好呀');
    expect(applyEmotionPrefix('[小声]好呀', '[excited]')).toBe('[小声]好呀');
    expect(applyEmotionPrefix('好呀', '')).toBe('好呀');
  });
});
```

- [ ] **Step 2: Run** `npx jest src/capabilities/speak/ttsText.test.ts` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `ttsText.ts`: move the three functions verbatim from `fishAudioAPI.ts`, delete the `[ ... ]` rule from `stripActionDescriptions` (update its doc comment: square brackets are Fish Audio voice tags), make `hasMeaningfulContent` test `stripVoiceTags(sanitizeTextForTTS(text))`, add the four new functions. In `fishAudioAPI.ts` replace the moved code with `export { stripActionDescriptions, sanitizeTextForTTS, hasMeaningfulContent } from './ttsText';` and import what it uses.

- [ ] **Step 4: Run** `npx jest src/capabilities/speak && npx tsc --noEmit` — Expected: PASS, no type errors.

- [ ] **Step 5: Commit** `git add src/capabilities/speak && git commit -m "feat(EmoMate): ttsText module keeps square-bracket voice tags"`

---

### Task 2: Per-reply tag limiter

**Files:**
- Modify: `src/capabilities/speak/ttsText.ts`
- Modify: `src/capabilities/speak/ttsText.test.ts`

**Interfaces:**
- Consumes: `stripVoiceTags`, `hasVoiceTag`, `hasMeaningfulContent` (Task 1).
- Produces:
  - `export const VOICE_TAGS_PER_REPLY = 2;`
  - `export interface VoicedSentence { speech: string; display: string }`
  - `export function createReplyVoiceTags(limit?: number): { prepare(sentence: string): VoicedSentence | null; flush(): void }` — one instance per reply. `prepare`: prepends tags carried from an earlier tag-only sentence; keeps the first tags until `limit` is used up across the reply and removes later ones (words kept); if the sentence has no meaningful words after stripping, stores its kept tags to carry and returns `null`; otherwise returns `{ speech, display: stripVoiceTags(speech) }`. `flush` drops carried tags.

- [ ] **Step 1: Write the failing tests**

```ts
describe('createReplyVoiceTags', () => {
  it('keeps at most 2 tags per reply, words still spoken', () => {
    const v = createReplyVoiceTags();
    expect(v.prepare('[小声]一[笑着]二。')).toEqual({ speech: '[小声]一[笑着]二。', display: '一二。' });
    expect(v.prepare('[叹气]三。')).toEqual({ speech: '三。', display: '三。' });
  });
  it('carries a tag-only sentence into the next one', () => {
    const v = createReplyVoiceTags();
    expect(v.prepare('[laughing]~')).toBeNull();
    expect(v.prepare('太好笑了！')).toEqual({ speech: '[laughing] 太好笑了！', display: '太好笑了！' });
  });
  it('flush drops leftover tags', () => {
    const v = createReplyVoiceTags();
    v.prepare('[break]');
    v.flush();
    expect(v.prepare('好。')).toEqual({ speech: '好。', display: '好。' });
  });
  it('passes plain sentences through', () => {
    expect(createReplyVoiceTags().prepare('你好呀')).toEqual({ speech: '你好呀', display: '你好呀' });
  });
});
```

- [ ] **Step 2: Run** `npx jest src/capabilities/speak/ttsText.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `createReplyVoiceTags` as specified (a carried tag counts against the limit once, when it is first seen).
- [ ] **Step 4: Run** `npx jest src/capabilities/speak` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "feat(EmoMate): limit voice tags to 2 per reply"`

---

### Task 3: Wire two texts through the reply and TTS

**Files:**
- Modify: `src/types/speak/common.ts` (`TTSQueueItem`, `TTSSynthesisOptions`)
- Modify: `src/capabilities/speak/queue/TTSQueue.ts:55-70`
- Modify: `src/capabilities/speak/fishAudioAPI.ts:99-105` (prefix)
- Modify: `src/capabilities/speak/providers/ExpoSpeechProvider.ts:24-30`
- Modify: `src/hooks/useChatAI.ts` (sentence loop ~`:283-365`, `onItemStart` ~`:542-552`, enqueue ~`:585`)

**Interfaces:**
- Consumes: `createReplyVoiceTags`, `VoicedSentence`, `hasOpenBracket`, `applyEmotionPrefix`, `stripVoiceTags` (Tasks 1–2).
- Produces: `TTSSynthesisOptions.displayText?: string`; `TTSQueueItem.displayText?: string` (set from `options.displayText` in `enqueue`).

- [ ] **Step 1: Types and queue** — add `displayText?: string` to both interfaces; in `TTSQueue.enqueue` set `displayText: options?.displayText`.
- [ ] **Step 2: Providers** — in `synthesizeWithFishAudio` replace the prefix ternary with `applyEmotionPrefix(sanitizedText, emotionSettings.textPrefix)`; in `ExpoSpeechProvider.synthesize` encode `stripVoiceTags(text)` (system TTS would read tags aloud).
- [ ] **Step 3: `useChatAI` sentence loop** — create one `createReplyVoiceTags()` next to `fullText` (shared by both requests of a reply). In the splitter, do not end a sentence while `hasOpenBracket(currentSentence)`. For each stripped sentence call `prepare`; skip on `null`; call `emitSentence(voiced.speech, { ...hintOptions, displayText: voiced.display })`; add `voiced.display` (not the speech text) to `fullText`; keep the `LAUGH_PATTERN` test on `voiced.display`. In `flushPartial` pass the final sentence through `prepare` the same way, then call `flush()`. The `onSentence` → `ttsQueue.enqueue(sentence, {..., ...sentenceOptions})` path then carries `displayText` unchanged.
- [ ] **Step 4: `onItemStart`** — subtitles and visemes use `item.displayText ?? item.text` (proactive lines have no `displayText`).
- [ ] **Step 5: Verify** `npx tsc --noEmit && npm test` — Expected: clean, all green.
- [ ] **Step 6: Commit** `git commit -am "feat(EmoMate): voice tags reach Fish Audio, not subtitles or history"`

---

### Task 4: Prompt and docs

**Files:**
- Modify: `src/constants/ai.ts:278-289` (the `# 🎭 动作表达格式` section; shared by Chinese and English mode)
- Modify: `docs/TTS_FEATURES.md`, `docs/AI_SYSTEM.md`

- [ ] **Step 1: Prompt** — replace the line `- **严禁**使用括号格式描述动作（如 (打招呼)、(举手)），只用 <action> 标签` with `- 动作和表情用 <action>，语气和停顿用下面的方括号；不要用圆括号写动作或语气`, and add after the section:

```
# 🎙️ 语气标签（方括号）

语音会读出你的语气。情绪明显时，可以在句首用方括号写语气，中文或英文都行，写短：
[小声]其实我也有点想你。
[laughing]哈哈，你太逗了！
需要停顿时在停的地方写 [break]（长一点用 [long-break]）。

规则：
- 大多数回复不用；一次回复最多 2 个
- 只写语气或声音（[小声]、[笑着]、[叹气]、[whispering]），不写动作
- 方括号不会显示给用户，也不会被念出来
```

- [ ] **Step 2: Docs** — `TTS_FEATURES.md`: a "语气标签" paragraph (two texts, limit 2, prefix skipped when she wrote a tag, round brackets still removed, `ttsText.ts`). `AI_SYSTEM.md`: one line under the reply-format notes pointing to the new prompt section.
- [ ] **Step 3: Verify** `npx tsc --noEmit && npm test` — Expected: clean, green.
- [ ] **Step 4: Commit** `git commit -am "feat(EmoMate): prompt her to use voice tags sparingly; docs"`

---

### Task 5: Device check (with the user)

- [ ] Ask for a secret, a joke, something sad: tags heard as tone, never read aloud; subtitles and chat history have no `[...]`; ordinary small talk mostly without tags; debug log `Enqueued sentence` shows at most 2 tags per reply.
