# Assistant v1, Task One: Tool Loop + Calendar and Reminders — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 兰兰 can note things down by voice into the iOS Calendar and Reminders apps (and search, change, delete, complete them), with undo and an action log; `look_at_camera` keeps working as one tool of a general multi-round tool loop.

**Architecture:** A new domain module `src/capabilities/assistant/` holds the tool registry, a pure multi-round tool loop (request and execute are injected), the SSE turn parser that rebuilds the assistant content blocks, the privacy predicate, the short-term "working memory" and the action log logic. Calendar access is a thin wrapper over `expo-calendar` (new object API) under `assistant/calendar/`; everything that decides something (edit policy, undo plan, result formatting) is a pure function with tests. `useChatAI` replaces its hard-coded look tool flow with the loop; `useAIConversationFlow` builds the per-turn `ToolContext` (look capture, privacy getter, calendar picker).

**Tech Stack:** Expo SDK 58, React Native 0.88, TypeScript 6, Zustand + MMKV, `expo-calendar` ~58.0.8 (default import = the new `ExpoCalendar` object API), jest-expo. All commands run in `EmoMate/`.

**Spec:** `docs/superpowers/specs/2026-12-10-assistant-v1-design.md` (sections 1–6 and 8; section 7 Gmail is task two, not this plan).

## Global Constraints

- Branch `feat/assistant-calendar` (already checked out; packages and Info.plist strings are committed in `bb687b2`).
- Code comments in English; user-facing strings and prompt text in Chinese, like the existing code.
- New domain logic lives under `src/capabilities/assistant/` with an `index.ts` barrel.
- Every user turn sends **all** tool definitions, in the fixed order of `ASSISTANT_TOOLS` (stable cache prefix). `tool_choice: none` is never used to gate look; it is used only on the forced last round.
- At most **5** tool rounds per reply (`MAX_TOOL_ROUNDS = 5`); tool calls within one round run in parallel and their results go back in one user message.
- Tool schemas use `strict: true`: every property is listed in `required`, optional values are nullable (`"type": ["string", "null"]`), `additionalProperties: false`.
- One reply uses one model for all its requests; the model is picked once, before the first request.
- Private reads (calendar contents, reminder contents) return **counts only** when `canSharePrivate()` is false; this is enforced in code, never only in the prompt, and cannot be overridden by voice.
- Events with attendees, from other organizers, or in calendars that do not allow modifications are never changed or deleted. Recurring events: only one occurrence is changed, only with `confirmed_by_user: true`; deleting a recurring event (series or occurrence) is refused.
- Working memory: last 30 minutes, at most 10 entries, in memory only; never passed to memory extraction.
- Action log: MMKV, kept 30 days.
- `npx tsc --noEmit` stays clean; `npm test` stays green after every task.

## Review Focus

1. **Someone walks into view between the question and the tool call** (privacy decided at turn start, people change mid-reply) — expected: the check runs when each private tool executes, not once per turn. Test in Task 9 (`calendar_search returns counts when canSharePrivate turns false`).
2. **The model writes times without a timezone offset or with a bad date** (`"2026-12-16 15:00"`, `"下周三"`) — expected: the tool returns an `is_error` result asking for ISO 8601 with offset; nothing is written. Test in Task 7 (`parseToolTime rejects strings without an offset`).
3. **Undo after the event was already changed or deleted in the Calendar app** — expected: the undo marks the record `undo-failed`, the toast says so, nothing throws. Test in Task 8 (`undo of a deleted target marks undo-failed`).
4. **The model calls look while it is not offered** (e.g. two people in view) — expected: `is_error` result "现在看不了画面", no photo taken, the reply continues. Test in Task 4 (`look tool returns an error when not offered`).
5. **The 5th round still asks for tools** — expected: the 6th request is sent with `tool_choice: none` and she answers with what she has; no infinite loop. Test in Task 4 (`forces the last round without tools`).

---

## File Structure

```
src/capabilities/assistant/
├── index.ts                 # barrel
├── types.ts                 # AssistantTool, ToolContext, ToolCall, ToolRunResult, ContentBlock
├── registry.ts              # ASSISTANT_TOOLS (fixed order), toolDefinitions(), runToolCall()
├── toolLoop.ts              # runToolLoop() — pure, request/execute injected
├── streamTurn.ts            # parseToolTurn(): stop reason + rebuilt assistant content blocks
├── turnModel.ts             # isAssistantUtterance(), pickTurnModel()
├── nowLine.ts               # formatNowLine()
├── privacy.ts               # canSharePrivate()
├── workingMemory.ts         # addWorkEntry(), selectWorkEntries(), formatWorkSection()
├── workStore.ts             # in-memory zustand store for working memory
├── assistantPrompt.ts       # capability line + ASSISTANT_RULES (fixed block)
├── lookAssistantTool.ts     # look_at_camera as an AssistantTool
├── actionLog.ts             # ActionRecord, pruneActions(), undoPlan()
├── actionLogStore.ts        # MMKV store: records, add, undo, lastAction
├── settingsStore.ts         # MMKV: default event calendar id, default reminder list id
└── calendar/
    ├── calendarApi.ts       # thin wrapper over expo-calendar (permissions, list, CRUD, snapshot)
    ├── times.ts             # parseToolTime(), formatEventTime()
    ├── editPolicy.ts        # checkEditable()
    ├── calendarTools.ts     # calendar_search/create/update/delete
    ├── reminderTools.ts     # reminder_list/create/complete/delete
    └── undoExecutor.ts      # executeUndo(step) via calendarApi
src/components/assistant/
├── CalendarPickerCard.tsx   # first-write default calendar / list chooser
└── UndoToast.tsx            # "已建好 … [撤销]"
src/screens/AssistantLogScreen.tsx   # "助手记录"
```

Modified: `src/hooks/useChatAI.ts`, `src/hooks/useAIConversationFlow.ts`, `src/screens/HomeScreen.tsx`, `src/components/Header.tsx`, `App.tsx`, `src/types/navigation.ts`, `src/capabilities/prompt/{frameBlock,turnFrame,shortTermBlock,fixedBlock}.ts`, `src/constants/ai-model-config.json`, `src/constants/ai.test.ts`, `src/capabilities/account/resetAllData.ts`, `src/capabilities/vision/moments/lookTool.ts`, docs.

---

### Task 1: Current date and time in the frame block

**Files:**
- Create: `src/capabilities/assistant/nowLine.ts`, `src/capabilities/assistant/nowLine.test.ts`, `src/capabilities/assistant/index.ts`
- Modify: `src/capabilities/prompt/frameBlock.ts` (FrameInput + buildFrameBlock), `src/capabilities/prompt/turnFrame.ts`, `src/hooks/useAIConversationFlow.ts` (pass `now`), `src/hooks/ai/buildAIContext.ts` (`NO_FRAME`)
- Test: `src/capabilities/prompt/frameBlock.test.ts`, `src/capabilities/prompt/turnFrame.test.ts`

**Interfaces:**
- Produces: `formatNowLine(now: Date, timeZone: string): string`; `FrameInput.nowLine?: string`; `buildTurnFrame({..., nowLine?: string})`.

- [ ] **Step 1: Write the failing tests**

```ts
// nowLine.test.ts
test('formats date, weekday, time and zone', () => {
  // 2026-12-16 07:05 UTC = 15:05 in Shanghai, a Wednesday
  expect(formatNowLine(new Date('2026-12-16T07:05:00Z'), 'Asia/Shanghai'))
    .toBe('现在是 2026年12月16日 星期三 15:05(时区 Asia/Shanghai)。换算"明天""下周三"这类说法以这里为准。');
});
test('pads minutes and handles Sunday', () => {
  expect(formatNowLine(new Date('2026-12-20T01:00:00Z'), 'UTC')).toContain('2026年12月20日 星期日 01:00');
});

// frameBlock.test.ts
test('puts the now line right after the heading, also without a camera', () => {
  const text = buildFrameBlock({ ...NO_CAMERA_FRAME, nowLine: '现在是 X。' }, 'neutral', '短');
  expect(text.split('\n')[2]).toBe('现在是 X。');
});
```

- [ ] **Step 2: Run to verify they fail** — `npx jest src/capabilities/assistant/nowLine.test.ts src/capabilities/prompt/frameBlock.test.ts` → FAIL (module not found / line missing).

- [ ] **Step 3: Implement** `formatNowLine` with `Intl.DateTimeFormat('en-US', { timeZone, year, month, day, weekday, hour, minute, hourCycle: 'h23' }).formatToParts` (Hermes supports `timeZone`) and a weekday map to 星期一…星期日. In `buildFrameBlock`, push `frame.nowLine` right after the two heading lines, before the camera branch. `buildTurnFrame` passes `nowLine` through. `useAIConversationFlow` passes `nowLine: formatNowLine(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone)`. Create the `assistant/index.ts` barrel exporting it.

- [ ] **Step 4: Run** `npx jest src/capabilities/assistant src/capabilities/prompt` → PASS; `npx tsc --noEmit` → clean.

- [ ] **Step 5: Commit** — `git commit -m "feat(EmoMate): current date and time in the frame block"`

---

### Task 2: Turn model config

**Files:**
- Create: `src/capabilities/assistant/turnModel.ts`, `turnModel.test.ts`
- Modify: `src/constants/ai-model-config.json` (add `"assistant": "haiku"` to `claude.usage`), `src/constants/ai.test.ts` (add `'assistant'` to the usage list), `src/hooks/useChatAI.ts` (model choice, see step 3)

**Interfaces:**
- Produces: `isAssistantUtterance(text: string): boolean`; `pickTurnModel(text: string): string` (model id).

Decision recorded (my call, spec §8 says "config item, start with the current chat setup, one model per reply"): every turn now carries tools, so the switch cannot be "turns that end up using tools". A reply whose user utterance looks like an assistant request uses `usage.assistant`; everything else uses `usage.chat`. With both set to `haiku` nothing changes today; switching `assistant` to `sonnet` (thinking `between_tools` from the models table) affects only those replies.

- [ ] **Step 1: Write the failing tests**

```ts
test.each(['下周三下午和老王吃饭,帮我记一下', '明天有什么安排', '提醒我买牛奶', '把三点的会改到四点', '取消周五的约'])(
  'assistant: %s', (t) => expect(isAssistantUtterance(t)).toBe(true));
test.each(['今天好累啊', '你看我这件衣服怎么样', '哈哈哈'])(
  'chat: %s', (t) => expect(isAssistantUtterance(t)).toBe(false));
test('pickTurnModel uses usage.assistant for assistant utterances', () => {
  expect(pickTurnModel('明天有什么安排')).toBe(getClaudeModelFor('assistant'));
  expect(pickTurnModel('今天好累')).toBe(getClaudeModelFor('chat'));
});
```

- [ ] **Step 2: Run to verify they fail.**

- [ ] **Step 3: Implement** with one regex: `/日程|日历|提醒|待办|安排|会议|开会|约了?|记一下|帮我记|取消|改到|推到|挪到|几点|明天|后天|大后天|下周|下个?星期|周[一二三四五六日天]|星期[一二三四五六日天]/`. In `useChatAI.callClaudeAPIStreaming`, the model is `config.modelType ? apiConfig.model : pickTurnModel(lastUserText)`; `thinking: getThinkingOff(model)` uses the same id for every request of the reply.

- [ ] **Step 4: Run** `npx jest src/capabilities/assistant src/constants` → PASS; `npx tsc --noEmit` → clean.

- [ ] **Step 5: Commit** — `feat(EmoMate): configurable model for assistant turns`

---

### Task 3: Rebuild the assistant turn from the SSE stream

**Files:**
- Create: `src/capabilities/assistant/streamTurn.ts`, `streamTurn.test.ts`, `src/capabilities/assistant/types.ts`

**Interfaces:**
- Produces (in `types.ts`):
  ```ts
  type ContentBlock =
    | { type: 'text'; text: string }
    | { type: 'thinking'; thinking: string; signature: string }
    | { type: 'redacted_thinking'; data: string }
    | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };
  interface ToolCall { id: string; name: string; input: Record<string, unknown> }
  interface ParsedTurn { stopReason: string | null; content: ContentBlock[]; toolCalls: ToolCall[] }
  ```
- `parseToolTurn(responseText: string): ParsedTurn`

Why: the look flow rebuilt the assistant turn from text only. With several tools the `tool_use` inputs are needed, and with Sonnet `between_tools` the thinking blocks (with signatures) must be sent back unchanged.

- [ ] **Step 1: Write the failing tests** (fixtures are SSE strings built with a small `sse(events)` helper in the test file)

```ts
test('rebuilds text and a tool_use with streamed JSON input', () => {
  const t = parseToolTurn(sse([
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '我查一下' } },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu1', name: 'calendar_search', input: {} } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"start":"2026-' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '12-16T00:00:00+08:00"}' } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
  ]));
  expect(t.stopReason).toBe('tool_use');
  expect(t.content).toEqual([
    { type: 'text', text: '我查一下' },
    { type: 'tool_use', id: 'tu1', name: 'calendar_search', input: { start: '2026-12-16T00:00:00+08:00' } },
  ]);
  expect(t.toolCalls).toHaveLength(1);
});
test('keeps thinking with its signature', /* thinking_delta + signature_delta → one thinking block */);
test('two tool calls in one turn, empty input "" becomes {}');
test('drops empty text blocks');
test('a tool_use whose JSON does not parse gets input {} and is still returned'); // the executor reports the bad input
```

- [ ] **Step 2: Run to verify they fail.**

- [ ] **Step 3: Implement** by walking `data: ` lines, keeping blocks by `index`: `content_block_start` opens a block, `text_delta` / `thinking_delta` / `signature_delta` / `input_json_delta` append, `content_block_stop` finalizes (JSON.parse the accumulated input; empty → `{}`). `message_delta.delta.stop_reason` sets `stopReason`. Output blocks in index order.

- [ ] **Step 4: Run** `npx jest src/capabilities/assistant/streamTurn.test.ts` → PASS.

- [ ] **Step 5: Commit** — `feat(EmoMate): parse tool turns from the SSE stream`

---

### Task 4: Tool registry, tool loop, look migrated

**Files:**
- Create: `src/capabilities/assistant/registry.ts`, `toolLoop.ts`, `lookAssistantTool.ts`, tests `registry.test.ts`, `toolLoop.test.ts`, `lookAssistantTool.test.ts`
- Modify: `src/capabilities/assistant/types.ts`, `src/capabilities/vision/moments/lookTool.ts` (keep `LOOK_TOOL_NAME`, `shouldOfferLookTool`, `lookPeopleNote`; delete `LOOK_TOOL` and `buildLookFollowUpMessages` in Task 6, once the chat no longer uses them), `lookTool.test.ts`

**Interfaces:**
- Consumes: `ContentBlock`, `ToolCall`, `ParsedTurn` (Task 3).
- Produces (in `types.ts`):
  ```ts
  type ToolCategory = 'read' | 'write' | 'draft';
  interface ToolDefinition { name: string; description: string; strict: true; input_schema: object }
  interface ToolRunResult {
    content: Array<{ type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg'; data: string } }>;
    isError?: boolean;
    /** One line for working memory (Task 5), e.g. "建了日程 E123「和老王吃饭」12/16 15:00" */
    work?: { line: string; privateLine: string };
  }
  interface ToolContext {
    now: () => Date;
    canSharePrivate: () => boolean;
    look: { offered: boolean; capture: () => Promise<AttachedMoment | null>; peopleNote?: string };
    /** Set by the look tool when it took a photo */
    onLookedMoment: (momentId: string) => void;
    /** Shows the default calendar / reminder list card; null = the user dismissed it */
    pickCalendar: (entity: 'event' | 'reminder') => Promise<string | null>;
  }
  interface AssistantTool {
    definition: ToolDefinition;
    category: ToolCategory;
    private: boolean;
    run: (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolRunResult>;
  }
  ```
- `ASSISTANT_TOOLS: AssistantTool[]` (order: look, calendar_search, calendar_create, calendar_update, calendar_delete, reminder_list, reminder_create, reminder_complete, reminder_delete — calendar/reminder entries are added in Tasks 8 and 10; this task has look only); `toolDefinitions(): ToolDefinition[]`; `runToolCall(call: ToolCall, ctx: ToolContext): Promise<ToolRunResult>` (unknown name or a throwing `run` → `{ isError: true, content: [{type:'text', text:'工具出错了:…'}] }`).
- `MAX_TOOL_ROUNDS = 5`;
  ```ts
  runToolLoop(args: {
    messages: ApiMessage[];
    /** Streams one request; lastRound = send tool_choice none */
    request: (messages: ApiMessage[], lastRound: boolean) => Promise<ParsedTurn>;
    execute: (call: ToolCall) => Promise<ToolRunResult>;
    /** Before a round's tools run; hadPreText = the round spoke before calling */
    onToolsStart?: (names: string[], hadPreText: boolean) => void;
    /** Whether the request that just ended spoke a sentence */
    spokeInRound: () => boolean;
  }): Promise<{ rounds: number }>
  ```
- `buildToolResultMessage(calls: ToolCall[], results: ToolRunResult[]): ApiMessage` (one user message, `tool_result` per call in call order, `is_error` when set).

- [ ] **Step 1: Write the failing tests**

```ts
// toolLoop.test.ts — request is a jest.fn returning queued ParsedTurns
test('no tool call: one request', /* rounds 0, request called once with lastRound false */);
test('one tool round: assistant content and tool results appended in order', () => {
  // 2nd request messages = [...first, {role:'assistant', content: turn1.content}, {role:'user', content:[{type:'tool_result', tool_use_id:'tu1', content:[...]}]}]
});
test('runs the calls of one round in parallel and returns results in call order');
test('forces the last round without tools', () => {
  // request always returns a tool_use turn → 6 requests; the 6th has lastRound true; rounds === 5
});
test('onToolsStart gets the names and hadPreText');

// lookAssistantTool.test.ts
test('look tool returns an error when not offered', async () => {
  const capture = jest.fn();
  const r = await LOOK_ASSISTANT_TOOL.run({}, ctx({ look: { offered: false, capture } }));
  expect(r.isError).toBe(true);
  expect(r.content[0]).toEqual({ type: 'text', text: '现在看不了画面' });
  expect(capture).not.toHaveBeenCalled();
});
test('look tool returns the photo, people note and IMAGE_RULES, and reports the moment id');
test('look tool returns "这次没拍到画面" as an error when capture fails or throws');

// registry.test.ts
test('definitions keep the fixed order and are strict', () => {
  expect(toolDefinitions().map((d) => d.name)[0]).toBe('look_at_camera');
  for (const d of toolDefinitions()) expect(d.strict).toBe(true);
});
test('unknown tool name → is_error result');
```

- [ ] **Step 2: Run to verify they fail.**

- [ ] **Step 3: Implement.** Look definition: name `look_at_camera`, the existing description, `strict: true`, `input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false }`, category `read`, `private: false`. The photo result text is the existing one from `buildLookFollowUpMessages` (`这是你现在从摄像头看到的画面。` + people note + `IMAGE_RULES`). `runToolLoop`: loop `for round = 0..MAX`: `turn = await request(messages, round === MAX)`; stop when `turn.stopReason !== 'tool_use'` or no calls or last round; else `onToolsStart`, `Promise.all(calls.map(execute))`, append assistant `{content: turn.content}` and `buildToolResultMessage`.

- [ ] **Step 4: Run** `npx jest src/capabilities/assistant` → PASS.

- [ ] **Step 5: Commit** — `feat(EmoMate): tool registry and multi-round tool loop with look_at_camera`

---

### Task 5: Privacy predicate and working memory

**Files:**
- Create: `src/capabilities/assistant/privacy.ts`, `workingMemory.ts`, `workStore.ts`, tests `privacy.test.ts`, `workingMemory.test.ts`
- Modify: `src/capabilities/prompt/shortTermBlock.ts` (+ test), `src/hooks/useAIConversationFlow.ts` (short-term section), `src/capabilities/assistant/registry.ts` (`runToolCall` records `work` lines)

**Interfaces:**
- Produces:
  - `canSharePrivate(faces: { isMe: boolean }[] | null): boolean` — `null` (no fresh frame, camera off) → true; every face `isMe` → true; any other face (stranger, other recognized person, the user not yet bound) → false.
  - `WorkEntry { at: number; line: string; privateLine: string }`; `WORK_MS = 30 * 60_000`, `WORK_MAX = 10`; `addWorkEntry(entries: WorkEntry[], e: WorkEntry, now: number): WorkEntry[]`; `selectWorkEntries(entries, now): WorkEntry[]`; `formatWorkSection(entries: WorkEntry[], canShare: boolean): string | undefined` → `## 刚才帮用户做过的事\n- 15:02 建了日程 E123「…」…` (uses `privateLine` when `!canShare`).
  - `useWorkStore` (zustand, not persisted): `entries`, `add(e)`, `reset()`.
  - `buildShortTermBlock({..., assistantWork?: string})` — appended last.

- [ ] **Step 1: Write the failing tests**

```ts
test.each([
  [null, true], [[], true], [[{ isMe: true }], true],
  [[{ isMe: false }], false], [[{ isMe: true }, { isMe: false }], false],
])('canSharePrivate(%j) = %s', (faces, ok) => expect(canSharePrivate(faces)).toBe(ok));

test('keeps the newest 10 within 30 minutes');
test('formatWorkSection uses privateLine when others are present', () => {
  const e = { at: T, line: '建了日程 E1「和老王吃饭」12/16 15:00', privateLine: '建了 1 个日程 E1' };
  expect(formatWorkSection([e], false)).toContain('建了 1 个日程 E1');
  expect(formatWorkSection([e], false)).not.toContain('老王');
});
test('short-term block appends the assistant work section');
```

- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** `runToolCall` adds the result's `work` line to `useWorkStore` (Task 6 wires `ctx.canSharePrivate` to this predicate, evaluated at each call). The short-term block uses `formatWorkSection(selectWorkEntries(...), canSharePrivate(...))` at turn start. Working memory never goes into `useMemoryExtraction` (no change there; add a comment in `workStore.ts`). `resetAllData` gets `['assistant work', () => useWorkStore.getState().reset()]`.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit** — `feat(EmoMate): privacy predicate and assistant working memory`

---

### Task 6: Wire the loop into the chat (look regression)

**Files:**
- Modify: `src/hooks/useChatAI.ts:64-96` (config), `:220-480` (`callClaudeAPIStreaming`), `src/hooks/useAIConversationFlow.ts:225-285`, `src/capabilities/prompt/fixedBlock.ts` (capability line), `src/capabilities/vision/moments/lookTool.ts` + its test (remove `LOOK_TOOL`, `buildLookFollowUpMessages`), `src/capabilities/vision/moments/streamOutcome.ts` (delete if unused, with its test)
- Create: `src/capabilities/assistant/assistantPrompt.ts`, `assistantPrompt.test.ts`
- Test: `src/capabilities/prompt/fixedBlock.test.ts`

**Interfaces:**
- Consumes: `runToolLoop`, `toolDefinitions`, `runToolCall`, `parseToolTurn`, `ToolContext` (Tasks 3–4); `pickTurnModel` (Task 2); `canSharePrivate`, `formatWorkSection` (Task 5).
- Produces: `ChatAIConfig.tools?: { ctx: ToolContext; onToolsStart?: (names: string[], hadPreText: boolean) => void }` replacing `ChatAIConfig.look`; `SendMessageResult.lookedMomentId` unchanged; `ASSISTANT_RULES: string`, `assistantCapabilityLine: string`.
- `CLAUDE_API_CONFIG.toolInputOverhead = 200` (my call for the spec's "raise max_tokens on tool requests"; calendar inputs are short, task two raises it for drafts), added to every request's `max_tokens` when tools are sent.

- [ ] **Step 1: Write the failing tests**

```ts
// fixedBlock.test.ts
test('fixed block contains the assistant rules once', () => {
  const t = buildFixedBlock({ personality: 'P', canSpeak: true });
  expect(t).toContain('# 助手');
  expect(t.match(/# 助手/g)).toHaveLength(1);
});
// assistantPrompt.test.ts
test('rules cover confirming inferred details, privacy wording and refusals', () => {
  expect(ASSISTANT_RULES).toContain('先问');          // inferred time → ask first
  expect(ASSISTANT_RULES).toContain('等只有你的时候'); // private result withheld
  expect(ASSISTANT_RULES).toContain('自己在日历里改'); // refused edits
});
```

- [ ] **Step 2: Run to verify they fail.**

- [ ] **Step 3: Implement.**
  - `ASSISTANT_RULES` (Chinese, in the fixed block after the capability list; cached): she can use the calendar/reminder tools; a request with time and thing complete → create directly, then say it in one short sentence; anything inferred (no hour, ambiguous "下周", conflict found by `calendar_search`) → ask first, act after the user says 好; recurring occurrence change → ask "只改这一次?" first, then call with `confirmed_by_user: true`; a tool result that says details are withheld → only the count, say "等只有你的时候跟你说", never guess; a refused edit → tell the user to change it in the Calendar app themselves; times in tool inputs are ISO 8601 with offset, computed from the "现在是" line; speak results like 兰兰, never read IDs aloud.
  - `formatCapabilities` gets one line: `- 你能帮用户查、记、改日历和提醒事项(见"助手"规则)。`
  - `useChatAI`: request bodies carry `tools: toolDefinitions()` always; `tool_choice: { type: 'none' }` only when `lastRound`; `streamRequest` resolves with `parseToolTurn(responseText)`; `runToolLoop` drives it; `execute = (call) => runToolCall(call, config.tools.ctx)`; `flushPartial()` after every request; `sentInRequest` resets per request; `lookedMomentId` comes from `ctx.onLookedMoment`. The first request keeps the photo attachment (`attachImageToLastUserMessage`) as today.
  - `useAIConversationFlow`: build `ctx` with `look: { offered: lookOffered, capture, peopleNote }`, `canSharePrivate: () => canSharePrivate(perception.trackedFaces()?.faces ?? null)` (Task 5), `pickCalendar` (Task 11 wires the card; until then reject with "还没选默认日历"), `onToolsStart(names, hadPreText)`: if names include `look_at_camera` → the existing `onLookStart` body (timing, `markLook`, `setLooking(true)`, small talk when `!hadPreText`); otherwise `startSmallTalk()` when `!hadPreText`.
  - The frame block keeps telling her when look is not allowed this turn (existing `photoParagraph`), so the `is_error` path is the backstop.

- [ ] **Step 4: Run** `npm test` → PASS; `npx tsc --noEmit` → clean.

- [ ] **Step 5: Commit** — `feat(EmoMate): chat replies run through the tool loop`

---

### Task 7: Calendar API wrapper, time parsing, edit policy

**Files:**
- Create: `src/capabilities/assistant/calendar/calendarApi.ts`, `times.ts`, `editPolicy.ts`, tests `times.test.ts`, `editPolicy.test.ts`
- Create: `__mocks__/expo-calendar.ts` (jest manual mock: in-memory calendars/events/reminders, used by Tasks 8–10)

**Interfaces:**
- Produces:
  - `parseToolTime(s: unknown): Date | null` — accepts only ISO 8601 with a `Z` or `±hh:mm` offset (date-only `YYYY-MM-DD` allowed for all-day); else null.
  - `formatEventTime(start: Date, end: Date, allDay: boolean, timeZone: string): string` → `12月16日 周三 15:00–16:00` / `12月16日 周三 全天`.
  - `EventFacts { hasAttendees: boolean; organizerIsMe: boolean | null; calendarWritable: boolean; isRecurring: boolean }`
  - `checkEditable(f: EventFacts, op: 'update' | 'delete', confirmed: boolean): { ok: true } | { ok: false; reason: 'read-only' | 'attendees' | 'from-others' | 'recurring-delete' | 'needs-confirm' }`
  - `calendarApi`: `ensureAccess(entity: 'event' | 'reminder'): Promise<boolean>`; `writableCalendars(entity): Promise<{ id: string; title: string; color?: string }[]>`; `findEvents(start: Date, end: Date): Promise<EventSnapshot[]>`; `getEvent(id: string, occurrenceStart: Date | null): Promise<{ snapshot: EventSnapshot; facts: EventFacts } | null>`; `createEvent(calendarId, fields: EventFields): Promise<string>`; `updateEvent(id, occurrenceStart: Date | null, fields: Partial<EventFields>): Promise<void>`; `deleteEvent(id): Promise<void>`; reminder equivalents `listReminders(includeCompleted: boolean, dueBefore: Date | null)`, `createReminder(listId, fields)`, `setReminderCompleted(id, completed: boolean)`, `deleteReminder(id)`, `getReminder(id)`.
  - `EventFields { title: string; start: Date; end: Date; allDay: boolean; location: string | null; notes: string | null; alarms: { relativeOffset: number }[] }`; `EventSnapshot = EventFields & { id: string; calendarId: string; calendarTitle: string; isRecurring: boolean }`; `ReminderFields { title: string; due: Date | null; notes: string | null; completed: boolean }`; `ReminderSnapshot = ReminderFields & { id: string; listId: string; listTitle: string }`.

Mapping notes for `calendarApi` (expo-calendar default import, `ExpoCalendar` classes): `requestCalendarPermissions()` / `requestRemindersPermissions()`; `getCalendars(EntityTypes.EVENT | REMINDER)`; `calendarWritable = calendar.allowsModifications && type !== 'subscribed' && type !== 'birthdays'`; `hasAttendees = (await event.getAttendees()).length > 0`; `organizerIsMe = event.organizer ? event.organizer.isCurrentUser : null`; `isRecurring = !!event.recurrenceRule`; one occurrence = `event.getOccurrenceSync({ instanceStartDate, futureEvents: false })`. Shared iCloud calendars where the user is not the owner usually report `allowsModifications` true; the attendee/organizer checks are what protect invitations. Note this limit in the code comment.

- [ ] **Step 1: Write the failing tests**

```ts
test('parseToolTime rejects strings without an offset', () => {
  expect(parseToolTime('2026-12-16 15:00')).toBeNull();
  expect(parseToolTime('2026-12-16T15:00:00')).toBeNull();
  expect(parseToolTime('下周三')).toBeNull();
  expect(parseToolTime('2026-12-16T15:00:00+08:00')?.toISOString()).toBe('2026-12-16T07:00:00.000Z');
});
test.each([
  [{ hasAttendees: false, organizerIsMe: null, calendarWritable: true, isRecurring: false }, 'delete', false, { ok: true }],
  [{ hasAttendees: true,  organizerIsMe: true, calendarWritable: true, isRecurring: false }, 'update', true, { ok: false, reason: 'attendees' }],
  [{ hasAttendees: false, organizerIsMe: false, calendarWritable: true, isRecurring: false }, 'update', true, { ok: false, reason: 'from-others' }],
  [{ hasAttendees: false, organizerIsMe: null, calendarWritable: false, isRecurring: false }, 'update', true, { ok: false, reason: 'read-only' }],
  [{ hasAttendees: false, organizerIsMe: null, calendarWritable: true, isRecurring: true }, 'delete', true, { ok: false, reason: 'recurring-delete' }],
  [{ hasAttendees: false, organizerIsMe: null, calendarWritable: true, isRecurring: true }, 'update', false, { ok: false, reason: 'needs-confirm' }],
  [{ hasAttendees: false, organizerIsMe: null, calendarWritable: true, isRecurring: true }, 'update', true, { ok: true }],
])('checkEditable %#', (f, op, confirmed, expected) => expect(checkEditable(f, op, confirmed)).toEqual(expected));
test('formatEventTime all-day and timed');
```

- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement** (check order in `checkEditable`: read-only → attendees → from-others → recurring-delete → needs-confirm).
- [ ] **Step 4: Run** `npx jest src/capabilities/assistant/calendar` → PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** — `feat(EmoMate): calendar access wrapper, tool times and edit policy`

---

### Task 8: Action log and undo

**Files:**
- Create: `src/capabilities/assistant/actionLog.ts`, `actionLogStore.ts`, `calendar/undoExecutor.ts`, tests `actionLog.test.ts`, `actionLogStore.test.ts`
- Modify: `resetAllData.ts`

**Interfaces:**
- Produces:
  ```ts
  type ActionKind = 'event.create' | 'event.update' | 'event.delete' | 'reminder.create' | 'reminder.complete' | 'reminder.delete';
  type UndoStep =
    | { op: 'deleteEvent'; id: string }
    | { op: 'restoreEvent'; id: string; occurrenceStart: string | null; fields: SerializedEventFields }
    | { op: 'recreateEvent'; calendarId: string; fields: SerializedEventFields }
    | { op: 'deleteReminder'; id: string }
    | { op: 'uncompleteReminder'; id: string }
    | { op: 'recreateReminder'; listId: string; fields: SerializedReminderFields };
  interface ActionRecord { id: string; at: number; kind: ActionKind; summary: string; targetId: string; undo: UndoStep; status: 'done' | 'undone' | 'undo-failed' }
  ```
  (`Serialized*` = the Task 7 field types with ISO strings instead of `Date`.)
  - `ACTION_KEEP_MS = 30 * 24 * 3600_000`; `pruneActions(records, now): ActionRecord[]`; `canUndo(r): boolean` (status `done`).
  - `executeUndo(step: UndoStep): Promise<void>` (throws when the target is gone).
  - `useActionLogStore` (MMKV id `assistant-actions`, key `records`): `records`, `lastAction: ActionRecord | null` (set by `recordAction`, cleared by `clearLast()`), `recordAction(r: Omit<ActionRecord,'id'|'status'>)`, `undo(id): Promise<'undone' | 'undo-failed'>`, `prune(now)`, `reset()`. Exported helper `recordAction` = `useActionLogStore.getState().recordAction`.

- [ ] **Step 1: Write the failing tests**

```ts
test('pruneActions drops records older than 30 days');
test('undo runs the step and marks the record undone');
test('undo of a deleted target marks undo-failed', async () => {
  mockExecuteUndo.mockRejectedValueOnce(new Error('not found'));
  expect(await useActionLogStore.getState().undo(id)).toBe('undo-failed');
  expect(find(id).status).toBe('undo-failed');
});
test('an undone record cannot be undone twice');
test('records persist to MMKV and reload');
```

- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** `recreateEvent` makes a new event (new id); the record's `targetId` is updated to it. `prune(Date.now())` runs on store load. `resetAllData` gets `['assistant actions', …reset()]` and `['assistant settings', …reset()]`.
- [ ] **Step 4: Run** `npx jest src/capabilities/assistant` → PASS.
- [ ] **Step 5: Commit** — `feat(EmoMate): assistant action log with undo`

---

### Task 9: Default calendar settings and calendar tools

**Files:**
- Create: `src/capabilities/assistant/settingsStore.ts` (+ test), `calendar/calendarTools.ts`, `calendarTools.test.ts`
- Modify: `registry.ts` (append the four calendar tools in order), `resetAllData.ts`

**Interfaces:**
- Consumes: `calendarApi`, `parseToolTime`, `formatEventTime`, `checkEditable` (Task 7); `ToolContext`, `AssistantTool` (Task 4); `recordAction` (Task 8).
- Produces: `useAssistantSettings` (MMKV id `assistant-settings`): `eventCalendarId: string | null`, `reminderListId: string | null`, `setEventCalendar(id)`, `setReminderList(id)`, `reset()`; `resolveWriteCalendar(entity, requestedName: string | null, ctx): Promise<{ id: string } | { error: string }>` — a named calendar matches a writable calendar title (case-insensitive, contains); no name → the stored default, else `ctx.pickCalendar(entity)` and store the choice.
- Tools (all `strict: true`, nullable optionals):
  - `calendar_search {start: string, end: string, query: string|null}` — private; returns up to 20 events `[{id, title, time, location, calendar, recurring, editable}]` as JSON text; `!ctx.canSharePrivate()` → `{"count": n, "details": "有别人在场,具体内容不给你,只能说数量"}`. `work`: `查了 12/16 的日程(3 个)`.
  - `calendar_create {title, start, end, all_day: boolean, location: string|null, notes: string|null, calendar_name: string|null}` — write; validates times (`end > start`), creates, records action `event.create` with `undo: { op: 'deleteEvent', id }`, `work` line with id/title/time, private line `建了 1 个日程 E…`.
  - `calendar_update {event_id, occurrence_start: string|null, title: string|null, start: string|null, end: string|null, location: string|null, notes: string|null, confirmed_by_user: boolean}` — `getEvent` → `checkEditable(facts,'update',confirmed)`; refused reasons map to Chinese texts returned as `is_error` (e.g. `attendees` → `这个日程有别人参加,不能改。请用户自己在日历里改。`, `needs-confirm` → `这是重复日程,只能改这一次。先问用户"只改这一次可以吗",用户说好再带 confirmed_by_user: true 调用。`); success records `event.update` with `undo: { op: 'restoreEvent', id, occurrenceStart, fields: <before snapshot fields> }`.
  - `calendar_delete {event_id}` — `checkEditable(facts,'delete',false)`; success records `event.delete` with `undo: { op: 'recreateEvent', calendarId, fields: <snapshot> }`.
  - Write tools when `!ctx.canSharePrivate()` still write (spec §4), but their result text says `已经建好/改好/删好了。有别人在场,只说办好了,不要念标题、时间和地点。` instead of the details.
  - Every calendar tool first `ensureAccess('event')`; denied → `is_error` `用户没有给日历权限。请用户到 设置 > Yume > 日历 打开"完全访问"。`

- [ ] **Step 1: Write the failing tests** (jest manual mock of expo-calendar from Task 7; ctx built by a `testCtx()` helper with `pickCalendar` resolving `'cal-personal'`)

```ts
test('calendar_create writes to the default calendar and logs an undoable action');
test('first write without a default asks pickCalendar and stores the choice');
test('calendar_name "工作" picks the writable calendar titled 工作');
test('calendar_create with a time without offset is an error and writes nothing');
test('calendar_search returns counts when canSharePrivate turns false', async () => {
  let share = true;
  const ctx = testCtx({ canSharePrivate: () => share });
  share = false;
  const r = await run('calendar_search', { start: D0, end: D1, query: null }, ctx);
  expect(JSON.parse(text(r))).toEqual({ count: 2, details: expect.any(String) });
  expect(text(r)).not.toContain('和老王吃饭');
});
test('calendar_create with others present writes but returns no title or time');
test('calendar_update refuses an event with attendees and changes nothing');
test('calendar_update of a recurring event needs confirmed_by_user and changes one occurrence');
test('calendar_delete refuses a recurring event');
test('permission denied → is_error with the settings hint');
```

- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx jest src/capabilities/assistant` → PASS.
- [ ] **Step 5: Commit** — `feat(EmoMate): calendar tools with default calendar and edit limits`

---

### Task 10: Reminder tools

**Files:**
- Create: `src/capabilities/assistant/calendar/reminderTools.ts`, `reminderTools.test.ts`
- Modify: `registry.ts` (append the four reminder tools)

**Interfaces:**
- Consumes: Task 7 (`calendarApi` reminders, `parseToolTime`), Task 9 (`resolveWriteCalendar('reminder', …)`), Task 8 (`recordAction`).
- Tools:
  - `reminder_list {include_completed: boolean, due_before: string|null}` — private (counts only when not shareable); up to 20 `[{id, title, due, list, completed}]`.
  - `reminder_create {title, due: string|null, notes: string|null, list_name: string|null}` → `reminder.create`, undo `deleteReminder`.
  - `reminder_complete {reminder_id}` → `reminder.complete`, undo `uncompleteReminder`.
  - `reminder_delete {reminder_id}` → `reminder.delete`, undo `recreateReminder` with the snapshot. No edit-policy check (reminders have no attendees).
  - `ensureAccess('reminder')` first; denied → `用户没有给提醒事项权限。请用户到 设置 > Yume > 提醒事项 打开"完全访问"。`

- [ ] **Step 1: Write the failing tests**: create with and without due, list counts-only when private, complete + undo restores `completed: false`, delete + undo recreates with the same title/due/notes in the same list, permission denied.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx jest src/capabilities/assistant` → PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** — `feat(EmoMate): reminder tools`

---

### Task 11: Calendar picker card and undo toast on the home screen

**Files:**
- Create: `src/components/assistant/CalendarPickerCard.tsx`, `UndoToast.tsx`, `UndoToast.test.tsx`
- Modify: `src/screens/HomeScreen.tsx`, `src/hooks/useAIConversationFlow.ts` (`AIConversationFlowConfig.pickCalendar`, passed into `ctx`)

**Interfaces:**
- Consumes: `calendarApi.writableCalendars` (Task 7), `useActionLogStore` `lastAction` / `clearLast` / `undo` (Task 8).
- Produces: `CalendarPickerCard` props `{ entity: 'event' | 'reminder'; calendars: {id,title,color?}[]; onPick: (id: string) => void; onCancel: () => void }` — title `兰兰要把它记在哪个日历?` / `…哪个提醒列表?`, one row per calendar, `取消`. HomeScreen holds the pending picker as `{ entity, resolve }` state and exposes `pickCalendar(entity): Promise<string|null>` to the flow. `UndoToast` props `{ action: ActionRecord | null; onUndo: (id) => void; onDismiss: () => void }` — shows `action.summary` + `撤销` for 6 s; after undo shows `已撤销` or `撤销失败,可能已经在日历里改过了` (2 s).

- [ ] **Step 1: Write the failing tests** (`UndoToast.test.tsx`, React Native Testing Library, fake timers): shows the summary and 撤销; pressing 撤销 calls `onUndo(id)`; disappears after 6 s and calls `onDismiss`.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.** The card sits above the character like the existing overlays; while it is open the flow is still inside `sendMessage` (`busy`), so listening stays paused. Styles follow `Toast.tsx` / existing NativeWind classes.
- [ ] **Step 4: Run** `npm test` → PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** — `feat(EmoMate): default calendar card and undo toast`

---

### Task 12: "助手记录" screen

**Files:**
- Create: `src/screens/AssistantLogScreen.tsx`, `AssistantLogScreen.test.tsx`
- Modify: `src/types/navigation.ts` (`AssistantLog: undefined` + prop type), `App.tsx` (`Stack.Screen`), `src/components/Header.tsx` (menu item `助手记录` 📋 after 观察记录)

**Interfaces:**
- Consumes: `useActionLogStore` (Task 8), `useAssistantSettings` (Task 9) + `calendarApi.writableCalendars` (Task 7), `CalendarPickerCard` (Task 11).
- Produces: a screen modeled on `ObservationTimelineScreen`: a "默认日历 / 默认提醒列表" section at the top (current titles, tap → `CalendarPickerCard`), then records newest first grouped by day (`12月16日`), each row `time · summary · status`, `撤销` button when `canUndo`, confirm via `Alert` (`撤销这条?` / `取消` / `撤销`).

- [ ] **Step 1: Write the failing tests**: lists records newest first; 撤销 hidden for undone records; confirming 撤销 calls `undo(id)`.
- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` → PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** — `feat(EmoMate): assistant log screen`

---

### Task 13: Docs, then device test

**Files:**
- Modify: `docs/superpowers/specs/2026-12-01-assistant-v1-goals.md` (roadmap, non-goals, answers to its open questions — point to the design doc), `docs/superpowers/specs/2026-12-10-assistant-v1-design.md` (status → 已批准,任务一实施中), `CLAUDE.md` (EmoMate: direction paragraph, a "Assistant" bullet in Key systems, `capabilities/assistant/` in the source layout), `../CLAUDE.md` (status line), `docs/AI_SYSTEM.md` (tool loop, model choice, privacy), `docs/TODO.md` (device test items)

- [ ] **Step 1: Update the docs** (no "completion percentage" claims).
- [ ] **Step 2: Run** `npx tsc --noEmit` and `npm test` → clean / PASS.
- [ ] **Step 3: Commit** — `docs(EmoMate): assistant v1 task one`
- [ ] **Step 4: Device test** (the user builds `npm run build:dev`; checklist goes into `docs/TODO.md` and the result is recorded there):
  1. First calendar request → iOS permission prompt (full access), listening pauses and resumes.
  2. "明天下午三点和老王吃饭" → created directly in the default calendar after the picker card on first use; she says it in one sentence; undo toast works.
  3. "下周找个时间和小李喝咖啡" → she asks first; "好" → created.
  4. "明天有什么安排" alone → titles and times; with a second face in view → only the count and "等只有你的时候".
  5. "把刚才那个改到四点" → updated (working memory finds it); undo restores 3 点.
  6. An invitation with attendees → refused, told to change it in the Calendar app.
  7. A recurring event → asks "只改这一次?"; delete is refused.
  8. Reminders: create with/without due, complete, delete, undo each.
  9. 助手记录 screen: records, undo, change default calendar.
  10. Regression: look_at_camera ("你看我这件衣服怎么样") on front and back camera; not offered with two people (she says she cannot look).
  11. Regression after the package upgrades: continuous listening, TTS, face recognition, photo capture.
  12. Latency: a calendar question has speech (her pre-tool sentence or filler) within ~2 s.
- [ ] **Step 5:** Fix what the device test finds (each fix its own commit), then the branch is ready for review and merge.
