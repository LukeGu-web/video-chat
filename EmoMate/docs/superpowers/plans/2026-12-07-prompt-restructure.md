# 提示词重排 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 每轮系统提示固定为四块(固定内容 / 长期记忆 / 短期记忆 / 当前画面),"画面里有谁"只出现在当前画面,短期的东西(含聊天记录)统一 30 分钟时效。

**Architecture:** 新建 `src/capabilities/prompt/`,四块各由一个纯函数生成,输入是结构化数据;`buildAIContext` 用它拼系统提示并打两个缓存点。感知和认人模块不再输出整段提示文字,改为提供数据或"行";观察记录加级别和 30 分钟时效;会话人脸表记录最后在画面里的时间和重新计时;聊天记录按 30 分钟 + 10 条取窗口,记忆提取在消息掉出窗口前触发。

**Tech Stack:** React Native 0.88 / Expo SDK 58、TypeScript 6 strict、Jest(jest-expo)、Zustand、MMKV。

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-07-prompt-restructure-design.md`

## Global Constraints

- 代码注释用英文;提示词文案是中文,按本计划给出的原文写(计划没给原文的地方按设计文档内容、由实现者措辞)。
- 新逻辑是纯函数并有单元测试,测试放在代码旁(`*.test.ts`);新领域代码放 `src/capabilities/prompt/`,带 `index.ts` barrel。
- 每个任务结束时 `cd EmoMate && npx tsc --noEmit` 无错误,`npx jest` 全部通过。
- 工作分支:从 `docs/prompt-restructure-spec` 拉出 `feat/prompt-restructure`。
- 短期时效统一 30 分钟:`SHORT_TERM_MS = 30 * 60_000`(放 `capabilities/prompt/promptConfig.ts`,各处引用它)。
- 聊天记录窗口:30 分钟内、最多 10 条(`CHAT_WINDOW_MAX = 10`)。
- 提取兜底:未提取消息满 25 分钟(`EXTRACT_BEFORE_EXPIRY_MS = 25 * 60_000`),或它后面已有 8 条消息(未提取条数 ≥ 9,`EXTRACT_BEFORE_WINDOW = 9`)。
- 缓存点只在第 1 块(固定内容)和第 2 块(长期记忆,不含 RAG)末尾;聊天记录上不打缓存点。
- 合并前必须真机验证(Task 7)。

## Review Focus

1. **聊天窗口以兰兰的话开头**(主动开口、打招呼之后用户才说话,或 30 分钟窗口刚好截在兰兰的话上):Claude 要求第一条是用户消息,窗口开头的 assistant 消息要丢掉——Task 4 的测试。
2. **相机没开 / 画面不新鲜**:当前画面块只写"现在看不到画面"、话里的情绪和回答长度,不出现"画面里的人"和物体——Task 3 的测试。
3. **一个人一直在画面里超过 30 分钟**:他一直算"现在在画面里",离开后的 30 分钟从离开那一刻算,不会在画面里时就过期——Task 2 的测试。
4. **会话日志满了、全是照片和认人事件**:新来的表情事件不进日志,不会挤掉高级别的条目——Task 1 的测试。
5. **短期记忆什么都没有**(新会话刚开始):短期记忆块整块不出现,不留空标题——Task 3 的测试。

---

### Task 1: 观察记录分级和 30 分钟时效

**Files:**
- Modify: `EmoMate/src/capabilities/vision/moments/observationLog.ts`、`EmoMate/src/store/observationStore.ts`、`EmoMate/src/capabilities/vision/moments/momentsConfig.ts`
- Create: `EmoMate/src/capabilities/prompt/promptConfig.ts`(`SHORT_TERM_MS` 等常量)
- Test: `EmoMate/src/capabilities/vision/moments/observationLog.test.ts`
- Docs: `EmoMate/docs/EMOTION_VISION.md`(观察记录一节)、原设计 `2026-12-06-vision-priority-and-main-user-design.md` 2.2 节后加一行"已并入 2026-12-07-prompt-restructure-design.md"

**Interfaces:**
- Produces:
  - `type ObservationLevel = 5 | 4 | 3 | 2 | 1`;`levelOf(e: ObservationEntry): ObservationLevel`——照片(`kind !== 'event'`)5;`person-appeared`/`person-left` 4;`object-appeared`/`object-gone` 3;`emotion-changed` 2;`camera-flipped` 1
  - `addEventDecision(entries: ObservationEntry[], sessionId: string, input: EventInput, analyzedAt: number): { add: boolean; evictId: string | null }`(取代 `shouldAddEvent`)
  - `formatObservationsForPrompt(entries: ObservationEntry[], sessionId: string, now: number): string`(新增 `now` 参数)
  - `selectExpired(entries: ObservationEntry[], now: number): ObservationEntry[]`——事件超过 `SHORT_TERM_MS`、照片超过 `RETENTION_MS`

- [ ] **Step 1: 写失败的测试**

```ts
describe('observation levels', () => {
  it('ranks photo > people > objects > emotion > camera', () => {
    expect([photo('p'), ev('person-left'), ev('object-gone'), ev('emotion-changed'), ev('camera-flipped')].map(levelOf)).toEqual([5, 4, 3, 2, 1]);
  });
});

describe('addEventDecision at the session cap', () => {
  // full = 60 entries of this session; helpers build them with createdAt 1..60
  it('evicts the earliest analyzed entry of the lowest level below the new one', () => {
    const entries = [...nOf(58, 'person-appeared'), ev('camera-flipped', { id: 'c1', createdAt: 5 }), ev('emotion-changed', { id: 'm1', createdAt: 3 })];
    expect(addEventDecision(entries, 's1', input('object-appeared'), 100)).toEqual({ add: true, evictId: 'c1' });
  });
  it('drops the new event when nothing lower is analyzed', () => {
    const entries = [...nOf(59, 'person-appeared'), ev('camera-flipped', { id: 'c1', createdAt: 500 })];
    expect(addEventDecision(entries, 's1', input('object-appeared'), 100)).toEqual({ add: false, evictId: null });
  });
  it('never evicts photos or people for a lower event', () => {
    const entries = [...nOf(30, 'person-appeared'), ...nOfPhotos(30)];
    expect(addEventDecision(entries, 's1', input('emotion-changed'), 10_000)).toEqual({ add: false, evictId: null });
  });
  it('keeps the existing duplicate-emotion rule', () => {
    const entries = [ev('emotion-changed', { subjectKey: 'f1', text: 'Tracy看起来开心' })];
    expect(addEventDecision(entries, 's1', { ...input('emotion-changed'), subjectKey: 'f1', text: 'Tracy看起来开心' }, 0).add).toBe(false);
  });
});

describe('formatObservationsForPrompt', () => {
  it('leaves out entries older than 30 minutes', () => {
    const now = 40 * 60_000;
    const text = formatObservationsForPrompt([ev('person-appeared', { label: 'e1', createdAt: 5 * 60_000 }), ev('person-left', { label: 'e2', createdAt: 20 * 60_000 })], 's1', now);
    expect(text).not.toContain('[e1]');
    expect(text).toContain('[e2]');
  });
  it('picks 10 by level then newest, shown oldest first', () => {
    // 12 emotion events (newer) + 3 people events (older): the 3 people events are always kept
    const text = formatObservationsForPrompt(mixed(), 's1', NOW);
    expect(text.split('\n')).toHaveLength(10);
    expect(text).toContain('[e1]'); // oldest people event kept for its level
    const times = text.split('\n').map((l) => l.split(' ')[1]);
    expect([...times].sort()).toEqual(times);
  });
});

describe('selectExpired', () => {
  it('expires events after 30 minutes and photos after 7 days', () => {
    const now = 31 * 60_000;
    const out = selectExpired([ev('person-left', { id: 'a', createdAt: 0 }), photo('b', { createdAt: 0 })], now).map((e) => e.id);
    expect(out).toEqual(['a']);
  });
});
```

(测试辅助函数 `ev`、`photo`、`nOf`、`nOfPhotos`、`input`、`mixed` 写在测试文件里;`mixed()` 按上面注释构造,`NOW` 在所有条目 30 分钟之内。)

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/vision/moments/observationLog.test.ts`
Expected: FAIL(`levelOf` / `addEventDecision` 未导出,`selectExpired` 仍按 7 天)

- [ ] **Step 3: 实现**

- `observationLog.ts`:`levelOf`、`addEventDecision`(上限仍是 `MAX_EVENTS_PER_SESSION = 60`,按本会话全部条目计数;候选只在**级别低于新事件**的、`createdAt < analyzedAt` 的条目里找,取最低级别里最早的一条;重复表情规则照旧)、`formatObservationsForPrompt` 加 `now`(先滤本会话 + 30 分钟内,再按级别降序、时间降序取 `MAX_PROMPT_OBSERVATIONS`,最后按时间升序输出,行格式不变)、`selectExpired` 分两种时效。删除 `shouldAddEvent`。
- `observationStore.ts`:`addEvent` 用 `addEventDecision(entries, sessionId, input, useMemoryStore.getState().analyzedObservationsAt)`,有 `evictId` 时先删那条;`pruneExpired` 不变(用新的 `selectExpired`);在 store 模块里每 60 秒调用一次 `pruneExpired(Date.now())`(注释:passive events expire after 30 minutes)。
- `formatObservationsForPrompt` 的调用方此时只有 `useAIConversationFlow`,传 `Date.now()`。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest src/capabilities/vision src/store && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 更新文档并提交**

```bash
git add EmoMate/src/capabilities/vision/moments EmoMate/src/capabilities/prompt EmoMate/src/store/observationStore.ts EmoMate/docs
git commit -m "feat(EmoMate): observation levels, passive events expire after 30 minutes"
```

---

### Task 2: 刚才见过的人:30 分钟、真实时间、重新计时

**Files:**
- Modify: `EmoMate/src/capabilities/people/recognition/sessionFaces.ts`、`recognitionConfig.ts`、`recognitionPrompt.ts`、`useFaceRecognition.ts`
- Create: `EmoMate/src/capabilities/people/mentions.ts`
- Test: `sessionFaces.test.ts`、`recognitionPrompt.test.ts`、`EmoMate/src/capabilities/people/mentions.test.ts`

**Interfaces:**
- Produces:
  - `SessionFace` 新增 `lastInViewAt: number`(最后一次在画面里)、`refreshedAt: number`(30 分钟从这里算);`mergeRecognitionWithLabels` 新建 / 更新时两者都设为 `now`
  - `touchInView(state: SessionState, presentLabels: string[], now: number): SessionState`——在画面里的脸 `lastInViewAt = refreshedAt = now`
  - `refreshMentioned(state: SessionState, personIds: string[], now: number): SessionState`——这些人的脸 `refreshedAt = now`(`lastInViewAt` 不动)
  - `facesInView` 的保留条件改成 `presentLabels.includes(label) || now - refreshedAt <= SHORT_TERM_MS`(删掉 `FACE_IN_VIEW_MS`)
  - `mentionedPeopleIn(text: string, people: Person[]): string[]`(`mentions.ts`)——`displayName(p)` 和 `p.aliases` 里长度 ≥ 2 的名字出现在文本里的人;不含 `isMe`
  - `formatPresentPeople(faces: BlockFace[], describe: Describe): string | undefined`——只有 `presentNow` 的行,行文同现在的 `presentLine`;没有就 `undefined`
  - `formatRecentPeople(faces: BlockFace[], describe: Describe, now: number): string | undefined`——只有非 `presentNow` 的行;没有就 `undefined`
  - 删除 `formatRecognitionBlock`;`<seen>` / `.face=` 规则不再在这里(移到 Task 3 的回复格式)
  - `UseFaceRecognitionReturn.peopleLines(present): { presentLines?: string; recentLines?: string }` 取代 `contextBlock`(`offeredRef` 记账照旧)
  - `afterReply` 参数新增 `texts: string[]`(本轮用户的话和兰兰的回复)

"刚才"一行的原文(`when` = 离 `lastInViewAt` 不到 1 分钟写"刚才",否则"N 分钟前";`talked` = `refreshedAt > lastInViewAt` 时加",你们刚才还聊到过"):

```
- [fN] {text}:{when}在画面里{talked},已经提过了,不要再主动提;用户问到这个人时照常回答,可以叫称呼。      ← mentioned(who 规则同现在)
- [fN] 一个你不认识的人,{when}在画面里:这不是之前聊过的任何人,不要用聊天记录里出现过的名字叫他;用户问起时可以问一句这是谁、和用户什么关系。   ← stranger
- [fN] {text}:{when}在画面里{talked},认出来了。可以自然地提起这个人。      ← sure
- [fN] {when}有一个人看着像{text},但不确定:用户问起时可以试探地问一句"是{name}吗?",不确定就别叫名字。   ← maybe
```

- [ ] **Step 1: 写失败的测试**

```ts
// sessionFaces.test.ts
describe('short-term people', () => {
  const s = mergeRecognition(newSession('s1'), 's1', [face()], 0);
  it('keeps a person seen in the last 30 minutes, drops one after', () => {
    expect(facesInView(s, 29 * 60_000).map((f) => f.label)).toEqual(['f1']);
    expect(facesInView(s, 31 * 60_000)).toEqual([]);
  });
  it('a person still in view never expires and leaves the clock at the moment they leave', () => {
    const stayed = touchInView(s, ['f1'], 40 * 60_000);
    expect(facesInView(stayed, 65 * 60_000).map((f) => f.lastInViewAt)).toEqual([40 * 60_000]);
  });
  it('a mention restarts the 30 minutes but keeps the last time in view', () => {
    const talked = refreshMentioned(s, ['p1'], 20 * 60_000);
    const [f] = facesInView(talked, 45 * 60_000);
    expect(f.lastInViewAt).toBe(0);
    expect(f.refreshedAt).toBe(20 * 60_000);
  });
});

// mentions.test.ts
it('finds people by name or alias, not the user, not one-letter names', () => {
  const people = [person('p1', 'Tracy', ['老婆']), person('p2', '王', []), { ...person('me', 'Luke', []), isMe: true }];
  expect(mentionedPeopleIn('老婆今天加班,Luke 在家,王说……', people)).toEqual(['p1']);
});

// recognitionPrompt.test.ts
it('present lines carry no section heading and no tag rules', () => {
  const lines = formatPresentPeople([{ ...f('f1', 'sure', 'p1'), presentNow: true }], describePerson)!;
  expect(lines).toBe('- [f1] 小雨(妹妹):现在就在画面里,认出来了。用称呼回应用户这句话。');
});
it('recent lines say how long ago and whether they were talked about', () => {
  const now = 20 * 60_000;
  const face = { ...f('f1', 'sure', 'p1'), lastInViewAt: 0, refreshedAt: 15 * 60_000 };
  expect(formatRecentPeople([face], describePerson, now)).toBe('- [f1] 小雨(妹妹):20 分钟前在画面里,你们刚才还聊到过,认出来了。可以自然地提起这个人。');
  const fresh = { ...f('f2', 'stranger', null), lastInViewAt: now - 30_000, refreshedAt: now - 30_000 };
  expect(formatRecentPeople([fresh], describePerson, now)).toContain('一个你不认识的人,刚才在画面里:这不是之前聊过的任何人');
});
```

(`f()` 夹具补上 `lastInViewAt: 0, refreshedAt: 0`;现有用例按新函数名迁移:原 `formatRecognitionBlock` 的"现在"断言改测 `formatPresentPeople`,"刚才"断言改测 `formatRecentPeople`,标题和规则行的断言删除。)

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people`
Expected: FAIL

- [ ] **Step 3: 实现**

- `sessionFaces.ts` / `recognitionConfig.ts`:按 Interfaces;`SHORT_TERM_MS` 从 `capabilities/prompt/promptConfig.ts` 引入。
- `recognitionPrompt.ts`:拆成两个函数,行文按上面原文;现在一段的行文(`presentLine`)不变。
- `mentions.ts`:按 Interfaces;从 `capabilities/people/index.ts` 导出。
- `useFaceRecognition.ts`:问候定时器(每 `GREETING_CHECK_MS`)里先 `updateSessionState((s) => touchInView(s, paramsRef.current.getPresentLabels(), now))`;`contextBlock` 改名 `peopleLines`,返回两段行;`afterReply` 里 `refreshMentioned(s, mentionedPeopleIn(args.texts.join('\n'), usePeopleStore.getState().people), Date.now())`。
- 调用方 `useAIConversationFlow` 此时先最小改动以通过类型检查:把两段行按原样式拼回一段(标题 + 行),`afterReply` 传 `texts: [inputText, result.replyText]`;Task 5 再接入新结构。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest src/capabilities/people && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add EmoMate/src/capabilities/people EmoMate/src/hooks/useAIConversationFlow.ts
git commit -m "feat(EmoMate): people seen earlier stay 30 minutes, with real time and mention refresh"
```

---

### Task 3: 四块的文案函数

**Files:**
- Create: `EmoMate/src/capabilities/prompt/fixedBlock.ts`、`frameBlock.ts`、`shortTermBlock.ts`、`longTermBlock.ts`、`index.ts`,各自 `*.test.ts`
- Modify: `EmoMate/src/hooks/ai/buildMemoryContext.ts`(中文标题、按天的时间)、`EmoMate/src/capabilities/vision/moments/lookTool.test.ts`(工具结果里不再含 `<observation>`,断言改成含'这是你现在从摄像头看到的画面')、`EmoMate/src/capabilities/people/peoplePrompt.ts`(小标题改 `##`;`buildProfileTagRules` 去掉 `# 记下资料` 标题,只留规则)、`EmoMate/src/capabilities/people/followUp.ts`(`<asked>` 规则句移到回复格式)、`EmoMate/src/capabilities/retrieval/contextBuilder.ts`(标题和结尾句)、`EmoMate/src/capabilities/vision/moments/visionPrompt.ts`(`IMAGE_RULES` 去掉 `<observation>` 那一行;`PHOTO_ON_PHONE_NOTE`、`LOOK_RULES` 导出给 `frameBlock` 用;`buildVisionContext` 本任务不删,Task 5 删)

**Interfaces:**
- Produces(`capabilities/prompt`):
  - `formatCapabilities(args: { canSpeak: boolean }): string`
  - `REPLY_FORMAT: string`
  - `buildFixedBlock(args: { personality: string; canSpeak: boolean; backgroundStory?: string }): string`——人设、能力、背景故事、回复格式,`\n\n` 分隔
  - `buildLongTermBlock(memory: string): string | undefined`——空则 `undefined`
  - `formatRagSection(rag: string): string | undefined`
  - `interface FrameInput { camera: CameraPosition | null; presentLines?: string; unrecognizedOthers: number; faceEmotion: EmotionType | null; objects: string[]; photo: 'sent' | 'kept-on-phone' | null; lookOffered: boolean }`
  - `buildFrameBlock(frame: FrameInput, textEmotion: string, replyLength: string): string`
  - `buildShortTermBlock(args: { recentLines?: string; observations: string; followUp?: string }): string | undefined`
- Consumes: Task 2 的行格式(作为字符串传入)。

原文(实现者按这些写;`{}` 是变量):

固定内容里的能力说明:

```
# 你能做什么
- 你说的话会被读出来,用户也是说话和你聊天(手机把语音转成文字给你)。不要说自己不能发声。      ← canSpeak 为 false 时去掉这一行
- 你平时看不到画面。手机在本地看摄像头,把现在画面里有谁、什么表情、有什么东西写在"当前画面"里给你,那是事实。
- 画面里的人是手机按用户存好的头像认出来的,认出来就是已知事实,你不需要也不要从长相判断是谁。
- 想知道画面现在是什么样子(穿什么、拿着什么、好不好看),调用 look_at_camera 看一眼;用户说"这是什么""你看看"时,手机会自动拍一张照片给你。
- 你记得用户和他身边的人(见"长期记忆"),也记得这次聊天刚才发生的事(见"短期记忆")。
- 你可以用 <action> 让自己的形象做表情和动作(见上面的动作规则)。
```

回复格式(`REPLY_FORMAT`,其中 `{profileRules}` 是 `buildProfileTagRules()` 的规则正文):

```
# 回复里的隐藏标签
这些标签写在回复最后、各占一行,不会被读出来;用不到就不写。
- <observation>:这一轮附了照片(用户的照片或你用 look_at_camera 看到的)时,写 <observation>用第二人称一句话写下你看到了什么,20字以内</observation>。
- <mentioned>:回复提到了"最近的变化"里某条还没提过的记录时,写 <mentioned>编号,用逗号分隔</mentioned>。
- <seen>:提到或问了"当前画面"或"刚才见过的人"里某个编号的人时,写 <seen>编号</seen>。每个人这次聊天只主动提一次。
- <asked>:问了"你还不知道的事"里的某一项时,写 <asked>编号</asked>。
- .face=:用户告诉你某个编号的人是谁时(确认、纠正或介绍),在 <profile> 里给那个人加 .face=编号,例如 [p3].face=f2 或 new.face=f3。
- <profile>:{profileRules}
```

当前画面:

```
# 当前画面
这是手机现在在本地看到的,是事实;和聊天记录、长期记忆、短期记忆不一致时,以这里为准。
用户用的是{前置|后置}摄像头。                                  ← camera 为 null 时整行换成"现在看不到画面。"
画面里的人(用户本人不在其中):                                 ← 有 presentLines 时
{presentLines}
画面里还有{n}个没认出来的人。                                   ← n > 0
用户的情绪:{脸上看起来{x};}话里听起来{y}。语气跟着情绪走,两边不一致时以话里的为准;表情只是大概的判断,不要报告或追问。   ← 看不到脸时没有"脸上"那半句;中性的脸不写
画面里有:{objects}。只在相关时顺带提,不要逐个描述。            ← 有物体时
{照片 / look 一段}
这次回答:{replyLength}。
```

`y` 由 `detectUserEmotionFromText` 的结果映射:happy→开心、sad→难过、confused→困惑、nervous→紧张、neutral→平静。`x` 用 `moodPhrase`。

照片 / look 一段按顺序取第一个成立的:
1. `photo === 'sent'`:`IMAGE_RULES`(去掉 `<observation>` 行后的原文)。
2. `photo === 'kept-on-phone'`:`PHOTO_ON_PHONE_NOTE` 原文,"见'镜头里现在的人'"改成"见上面'画面里的人'"。
3. `lookOffered`:`这一回合没有新的照片。` + 换行 + `LOOK_RULES` 原文。
4. 否则:`这一回合没有新的照片。问到画面里的人是谁,按上面的认人结果回答;问到画面现在什么样,就说你这次没看清,请对方再给你看一下。`

短期记忆(空的小节不出现;三节都空返回 `undefined`):

```
# 短期记忆
这是这次聊天最近 30 分钟里发生的事,不是现在的画面。
## 刚才见过的人
{recentLines}
## 最近的变化
{observations}
和当前话题相关、或者看到类似的东西时,可以自然地提起;标了(已提过)的不要再主动提;不相关就不提。
## 你还不知道的事
只有当前话题刚好相关时,才像朋友一样顺口问一句,不相关就别问,一次最多问一个,不要像填表。
{followUp 条目}
```

(`buildFollowUpPrompt` 改成只返回条目行,标题和说明由这里写。)

长期记忆:

```
# 长期记忆
这是以前的事;和当前画面不一致时,以当前画面为准。
{memory}            ← buildMemoryContext 的输出,小标题全部用 ##,中文:## 关于用户 / ## 用户身边的人 / ## 不要问 / ## 习惯 / ## 用户偏好 / ## 以前的对话 / ## 重要事实
```

`formatEpisode` 的时间改成"今天 / 昨天 / N 天前"(按本地日历日)。RAG(`contextBuilder` 输出改成):`## 以前聊过的相关内容\n{条目}`,删掉"根据上述记忆信息回答用户的问题"和 `---`;`formatRagSection` 原样包一层,空则 `undefined`。

- [ ] **Step 1: 写失败的测试**

```ts
// fixedBlock.test.ts
it('describes real abilities only', () => {
  const text = formatCapabilities({ canSpeak: true });
  expect(text).toContain('你平时看不到画面');
  expect(text).not.toMatch(/语调|生气|Claude Vision/);
  expect(formatCapabilities({ canSpeak: false })).not.toContain('你说的话会被读出来');
});
it('fixed block: personality, abilities, story, reply format in order', () => {
  const t = buildFixedBlock({ personality: 'P', canSpeak: true, backgroundStory: 'S' });
  expect(t.indexOf('P')).toBeLessThan(t.indexOf('# 你能做什么'));
  expect(t.indexOf('# 你能做什么')).toBeLessThan(t.indexOf('S'));
  expect(t.indexOf('S')).toBeLessThan(t.indexOf('# 回复里的隐藏标签'));
});
it('reply format holds every hidden tag once', () => {
  for (const tag of ['<observation>', '<mentioned>', '<seen>', '<asked>', '.face=', '<profile>']) expect(REPLY_FORMAT).toContain(tag);
});

// frameBlock.test.ts
const base: FrameInput = { camera: 'back', unrecognizedOthers: 0, faceEmotion: null, objects: [], photo: null, lookOffered: false };
it('without a picture says so and keeps text emotion and length', () => {
  const t = buildFrameBlock({ ...base, camera: null }, 'happy', '1-2句话');
  expect(t).toContain('现在看不到画面。');
  expect(t).not.toContain('画面里的人');
  expect(t).toContain('话里听起来开心');
  expect(t).toContain('这次回答:1-2句话。');
});
it('lists people, face and text emotion, objects', () => {
  const t = buildFrameBlock({ ...base, presentLines: '- [f1] X', unrecognizedOthers: 2, faceEmotion: 'joy', objects: ['杯子'] }, 'neutral', '1句话');
  expect(t).toContain('画面里的人(用户本人不在其中):\n- [f1] X');
  expect(t).toContain('画面里还有2个没认出来的人。');
  expect(t).toContain('用户的情绪:脸上看起来开心;话里听起来平静。');
  expect(t).toContain('画面里有:杯子。');
});
it('look rules only when offered; photo rules win over look', () => {
  expect(buildFrameBlock({ ...base, lookOffered: true }, 'neutral', 'x')).toContain('一定先调用看一眼');
  expect(buildFrameBlock({ ...base, lookOffered: true, photo: 'sent' }, 'neutral', 'x')).not.toContain('look_at_camera 看一眼用户摄像头');
  expect(buildFrameBlock(base, 'neutral', 'x')).toContain('就说你这次没看清');
});

// shortTermBlock.test.ts
it('is left out when there is nothing short-term', () => {
  expect(buildShortTermBlock({ observations: '' })).toBeUndefined();
});
it('shows only the sections that have content', () => {
  const t = buildShortTermBlock({ observations: '[e1] 14:02 Tracy出现了(已提过)' })!;
  expect(t).toContain('## 最近的变化');
  expect(t).not.toContain('## 刚才见过的人');
  expect(t).not.toContain('## 你还不知道的事');
});

// longTermBlock.test.ts
it('wraps memory with the precedence line; empty memory is no block', () => {
  expect(buildLongTermBlock('## 关于用户\n名字: Luke')).toContain('和当前画面不一致时,以当前画面为准');
  expect(buildLongTermBlock('')).toBeUndefined();
});
it('rag is a section without an answer-from-memory instruction', () => {
  const t = formatRagSection('用户: 我养了猫')!;
  expect(t.startsWith('## 以前聊过的相关内容')).toBe(true);
  expect(t).not.toContain('根据上述记忆');
});
```

另外:`buildMemoryContext` 的测试(新建 `buildMemoryContext.test.ts`,mock `memoryDatabase`)断言标题 `## 以前的对话`、时间"昨天";`peoplePrompt.test.ts` 的标题断言改成 `##`。

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/prompt src/hooks/ai src/capabilities/people`
Expected: FAIL

- [ ] **Step 3: 实现**:按 Interfaces 和上面原文。本任务只新增和改文案函数,不删仍被调用的函数(`buildVisionContext`、`formatSceneBlock` 留到 Task 5)。到 Task 5 接线之前,分支上的提示会暂时缺几条规则(例如 `<asked>` 说明句),这是预期的中间状态。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add EmoMate/src/capabilities EmoMate/src/hooks/ai
git commit -m "feat(EmoMate): prompt blocks — fixed, long-term, short-term, current frame"
```

---

### Task 4: 聊天窗口 30 分钟和提取兜底

**Files:**
- Create: `EmoMate/src/capabilities/prompt/chatWindow.ts`、`chatWindow.test.ts`
- Modify: `EmoMate/src/hooks/useMemoryTriggers.ts`;`EmoMate/src/capabilities/people/`(`selectUnanalyzed` 所在文件旁新增纯函数)
- Test: 同上 + 新纯函数的测试

**Interfaces:**
- Produces:
  - `selectChatWindow(messages: ChatMessage[], now: number): ChatMessage[]`——去掉 `system`,只留 `now - timestamp <= SHORT_TERM_MS`,取最后 `CHAT_WINDOW_MAX` 条,再去掉开头的 `assistant` 消息
  - `shouldExtractBeforeExpiry(unanalyzed: ChatMessage[], now: number): boolean`——`unanalyzed.length >= EXTRACT_BEFORE_WINDOW || now - unanalyzed[0].timestamp >= EXTRACT_BEFORE_EXPIRY_MS`;空数组为 `false`

- [ ] **Step 1: 写失败的测试**

```ts
const msg = (role: 'user' | 'assistant', minutesAgo: number): ChatMessage => ({ id: `${role}${minutesAgo}`, role, content: 'x', timestamp: NOW - minutesAgo * 60_000 });

it('keeps the last 30 minutes, at most 10', () => {
  const out = selectChatWindow([msg('user', 40), ...Array.from({ length: 12 }, (_, i) => msg(i % 2 ? 'assistant' : 'user', 12 - i))], NOW);
  expect(out).toHaveLength(10);
  expect(out.every((m) => NOW - m.timestamp <= 30 * 60_000)).toBe(true);
});
it('never starts with her message', () => {
  expect(selectChatWindow([msg('assistant', 5), msg('user', 1)], NOW).map((m) => m.role)).toEqual(['user']);
});
it('extracts before a message leaves the window', () => {
  expect(shouldExtractBeforeExpiry([msg('user', 25)], NOW)).toBe(true);
  expect(shouldExtractBeforeExpiry([msg('user', 24)], NOW)).toBe(false);
  expect(shouldExtractBeforeExpiry(Array.from({ length: 9 }, () => msg('user', 1)), NOW)).toBe(true);
  expect(shouldExtractBeforeExpiry([], NOW)).toBe(false);
});
```

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/prompt/chatWindow.test.ts src/capabilities/people`
Expected: FAIL

- [ ] **Step 3: 实现**:两个纯函数;`useMemoryTriggers` 的"每 20 条"触发换成 `shouldExtractBeforeExpiry(selectUnanalyzed(...), Date.now())`,删掉 `MESSAGE_COUNT_THRESHOLD`;沉默、后台、启动触发不变。日志文案改成 `'Before-expiry trigger fired'`。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add EmoMate/src/capabilities/prompt EmoMate/src/capabilities/people EmoMate/src/hooks/useMemoryTriggers.ts
git commit -m "feat(EmoMate): chat window is the last 30 minutes; extract before messages leave it"
```

---

### Task 5: 接线:按四块拼系统提示

**Files:**
- Create: `EmoMate/src/capabilities/prompt/assemble.ts`、`assemble.test.ts`
- Modify: `EmoMate/src/hooks/ai/buildAIContext.ts`、`EmoMate/src/hooks/useChatAI.ts`、`EmoMate/src/hooks/useAIConversationFlow.ts`、`EmoMate/src/capabilities/perception/usePerception.ts`、`sceneBlock.ts`(删除)、`EmoMate/src/capabilities/vision/moments/visionPrompt.ts`、`EmoMate/src/constants/ai.ts`
- Test: `assemble.test.ts`;迁移受影响的现有测试

**Interfaces:**
- Consumes: Task 2 `peopleLines`、`afterReply({ texts })`;Task 3 全部;Task 4 `selectChatWindow`。
- Produces:
  - `buildSystemBlocks(args: { fixed: string; longTerm?: string; rag?: string; shortTerm?: string; frame: string }): CacheableSystemBlock[]`——顺序 fixed、longTerm、rag、shortTerm、frame;`cache_control: { type: 'ephemeral' }` 只在 fixed 和 longTerm 上(不论 token 多少都打,API 对太短的块自动不缓存);空的块不出现
  - `UsePerceptionReturn.sceneFacts(): { camera: CameraPosition; faceEmotion: EmotionType | null; objects: string[]; unrecognizedOthers: number } | null`(取代 `sceneBlock`;不新鲜时 `null`)
  - `ChatAIConfig`:删除 `userEmotion`、`visionContext`、`followUpContext`;新增 `turn?: { frame: FrameInput; shortTerm?: string }`;`backgroundStory` 保留(进固定内容)
  - `buildCacheableAPIRequestConfig(messages: ChatMessage[], config: ChatAIConfig, conversationType: ConversationType, personality: string, memoryBlock: string | undefined, extras: { rag?: string; textEmotion: string }): CacheableAPIRequestConfig`(删掉 `enableCache` 参数;`ConversationType` = `'simple' | 'normal' | 'detailed' | 'storytelling'`)

- [ ] **Step 1: 写失败的测试**

```ts
it('orders the blocks and caches only fixed and long-term', () => {
  const blocks = buildSystemBlocks({ fixed: 'F', longTerm: 'L', rag: 'R', shortTerm: 'S', frame: 'C' });
  expect(blocks.map((b) => b.text)).toEqual(['F', 'L', 'R', 'S', 'C']);
  expect(blocks.filter((b) => b.cache_control).map((b) => b.text)).toEqual(['F', 'L']);
});
it('leaves out empty blocks', () => {
  expect(buildSystemBlocks({ fixed: 'F', frame: 'C' }).map((b) => b.text)).toEqual(['F', 'C']);
});
it('who is in view appears only in the frame block', () => {
  const blocks = buildSystemBlocks({ fixed: buildFixedBlock({ personality: 'P', canSpeak: true }), shortTerm: buildShortTermBlock({ recentLines: '- [f2] 老王', observations: '' }), frame: buildFrameBlock({ ...base, presentLines: '- [f1] Tracy' }, 'neutral', 'x') });
  expect(blocks.filter((b) => b.text.includes('[f1]'))).toHaveLength(1);
  expect(blocks.filter((b) => b.text.includes('<seen>'))).toHaveLength(1); // reply format only
});
```

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/prompt/assemble.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

- `assemble.ts`:按 Interfaces。
- `buildAIContext.ts`:`buildCacheableAPIRequestConfig` 用 `buildSystemBlocks` 生成 `systemMessage`(固定内容用 `buildFixedBlock({ personality, canSpeak: !!getFishAudioApiKey(), backgroundStory: config.backgroundStory })`;长期记忆 `buildLongTermBlock(memoryBlock)`;RAG 由参数传入;短期和画面来自 `config.turn`,画面用 `buildFrameBlock(turn.frame, textEmotion, lengthGuidance)`,没有 `turn` 时用 `{ camera: null, …空 }`)。消息用 `selectChatWindow(messages, Date.now())` 并保留 `(相对时间)` 前缀,不打缓存点。删除 `buildAPIRequestConfig` 里的 `buildSystemPrompt` 调用、`buildCacheableSystemPrompt`、`buildCacheableMessages`、非缓存分支;`enableCache` 参数删除。
- `constants/ai.ts`:删除 `buildSystemPrompt`、`generateCapabilityPrompt`、`generateEmotionalResponsePrompt`;回答长度用 `lengthGuidance(conversationType)`(从原函数里提出来:simple→1句话、normal→1-2句话、detailed→2-3句话、storytelling→可以详细讲述)。`getAICapabilities` 若别处仍用则保留。
- `useChatAI.ts`:文字情绪 `detectUserEmotionFromText(content)` 和 RAG 结果传给 `buildCacheableAPIRequestConfig`;**RAG 不再写进 `backgroundStory`**(删掉 `backgroundStory: ragResult.context || …`);`hasVision` 改为 `!!config.image || !!config.turn`;`tagOverhead` 恒加 `profileTagOverhead`(规则现在每轮都在固定内容里)。
- `useAIConversationFlow.ts`:组 `turn`:`frame` = `sceneFacts()`(为 `null` 时 `camera: null`)+ `peopleLines(presentFaces).presentLines` + `photo`(`sendImage ? 'sent' : moment ? 'kept-on-phone' : null`)+ `lookOffered`;`shortTerm` = `buildShortTermBlock({ recentLines, observations: formatObservationsForPrompt(entries, sessionId, Date.now()), followUp })`。删掉 `buildVisionContext`、`perception.sceneBlock()`、`followUpContext` 的拼接。`recognizedInView` 只剩日志用途,保留。
- `visionPrompt.ts`:删除 `buildVisionContext` 及只被它用的常量;保留 `IMAGE_RULES`(`lookTool` 用)和 `frameBlock` 用的常量。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 加一条调试日志并提交**

在 `buildCacheableAPIRequestConfig` 里 `debugLog('Prompt', …)` 打出每块的标题行和字数(不打全文);另在调试模式下把完整系统提示写一次日志(`debugLog('PromptFull', …)`),真机验证时用。

```bash
git add EmoMate/src
git commit -m "feat(EmoMate): system prompt built from four blocks"
```

---

### Task 6: 文档

**Files:**
- Modify: `EmoMate/docs/AI_SYSTEM.md`(提示词结构:四块、缓存点、聊天窗口)、`MEMORY_SYSTEM.md`(短期记忆、提取兜底、RAG 位置、"刚才见过的人")、`EMOTION_VISION.md`(当前画面、观察记录分级和 30 分钟)、`VISION_FEATURES.md`、`EmoMate/CLAUDE.md`(Conversation / Memory / Perception 几条)、根目录 `CLAUDE.md`(对应几条)

- [ ] **Step 1: 按设计文档改写上面各处**,删掉"`# 镜头里现在`""`# 镜头里现在的人`""RAG 加到背景故事"等旧说法。
- [ ] **Step 2: 运行** `cd EmoMate && npx jest && npx tsc --noEmit`,Expected: PASS
- [ ] **Step 3: 提交**

```bash
git add EmoMate/docs EmoMate/CLAUDE.md CLAUDE.md
git commit -m "docs(EmoMate): prompt structure, short-term memory, observation levels"
```

---

### Task 7: 真机验证

执行者在后台启动 Metro(调试模式,`SHOW_TEST_COMPONENTS=true npx expo start --clear`,日志写到 scratchpad),用户在手机上操作,执行者读日志判断。

- [ ] **Step 1: 看一次完整提示**:任意说一句话,读 `PromptFull` 日志。Expected:四块顺序正确;"画面里的人"只在当前画面;标签规则只在回复格式;没有"根据上述记忆"。
- [ ] **Step 2: 旧衣服**:聊 Tracy 的衣服;30 分钟以后 Tracy 换衣服再问。Expected:`[VisionTiming] look` 出现,说的是新衣服。(Tracy 不在时可推迟。)
- [ ] **Step 3: 陌生人**:聊过 Tracy 之后,画面里只有一位陌生人,问"他这件衣服好看吗"。Expected:不叫 Tracy。
- [ ] **Step 4: RAG 和背景故事**:问一个以前聊过的话题,再问"你在干嘛"。Expected:能提旧内容但不和画面矛盾;按背景场景回答在干嘛。
- [ ] **Step 5: 刚才见过的人**:Tracy 离开后约 20 分钟提到她。Expected:`PromptFull` 里"刚才见过的人"写"20 分钟前在画面里,你们刚才还聊到过"。(可推迟。)
- [ ] **Step 6: 提取兜底**:连续聊天不停顿,9 条以上。Expected:日志出现 `Before-expiry trigger fired`,之后人物资料里有聊到的内容。
- [ ] **Step 7: 缓存**:连说三句。Expected:`CacheMetrics` 在第二、三句有命中(固定内容达到 2048 token 时);达不到就记录实际 token 数。
- [ ] **Step 8: 记录结果**:写进设计文档末尾"真机验证"一节,和代码一起提交;合并方式按 `superpowers:finishing-a-development-branch`。
