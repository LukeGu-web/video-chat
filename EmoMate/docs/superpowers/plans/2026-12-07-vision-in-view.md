# 阶段 1:统一"在画面里" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "在画面里"只有一个定义——跟踪器现在看得到的人(加上本轮用户照片里认出的人);认人块、`look_at_camera`、认人提示和打招呼都按它来。

**Architecture:** 感知模块(`usePerception`)已经有"现在在画面里的人"(`presentFaces()`,含新鲜度检查)。这次让其余几处改用它:`look` 的条件改成按画面里的脸数判断,认人块拆成"现在"和"刚才"两段,打招呼要求对方现在在画面里。认人模块的 5 分钟窗口只保留为"刚才见过"。

**Tech Stack:** React Native 0.88 / Expo SDK 58、TypeScript 6 strict、Jest(jest-expo)。

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-06-vision-priority-and-main-user-design.md`,第 3 节"统一'在画面里'"。

## Global Constraints

- 代码注释用英文;和用户交流用中文;提示词文案是中文,按本计划给出的原文写。
- 所有新逻辑是纯函数并有单元测试,测试放在代码旁(`*.test.ts`)。
- 每个任务结束时 `cd EmoMate && npx tsc --noEmit` 无错误,`npx jest` 全部通过。
- 工作分支:从 `docs/vision-priority-spec` 拉出 `feat/vision-in-view`(带上设计文档和本计划)。
- 合并前必须真机验证(Task 5)。
- 行为变了要同步更新对应文档(各任务里写明)。

## Review Focus

1. **后置只对着一位认出的朋友,用户问"他这件衣服好看吗"**:只有一张脸,look 应该提供,而且认人提示不能再叫她"说没看清"——Task 1、Task 2 的测试。
2. **大家都离开了,用户问"刚才那是谁"**:认人块只剩"刚才见过"一段,仍要带 `<seen>` 和 `.face=` 规则,好让用户还能按编号纠正——Task 3 的测试。
3. **相机停了 / App 进后台又回来**:`presentFaces()` 为空,不能打招呼、认人块里没人算"现在"——Task 4 的测试(present 为空不打招呼)。
4. **朋友离开后又回来**:重新出现在"现在"一段,但已经打过招呼的不再打——Task 4 的测试。
5. **两张脸,其中一张是还没认出的人**:look 不提供——Task 1 的测试。

---

### Task 1: look 只看现在画面里的脸

**Files:**
- Modify: `EmoMate/src/capabilities/perception/presentPeople.ts`(把 `othersInTracks` 换成 `lookBlockedByTracks`)
- Modify: `EmoMate/src/capabilities/perception/usePerception.ts`(`othersInView` → `lookBlockedByPeople`)
- Modify: `EmoMate/src/capabilities/vision/moments/lookTool.ts`(参数 `othersInView` → `peopleBlockLook`)
- Modify: `EmoMate/src/hooks/useAIConversationFlow.ts:140-170`
- Test: `EmoMate/src/capabilities/perception/presentPeople.test.ts`、`EmoMate/src/capabilities/vision/moments/lookTool.test.ts`
- Docs: `EmoMate/docs/EMOTION_VISION.md:162`、`EmoMate/docs/VISION_FEATURES.md:39`、`EmoMate/docs/MEMORY_SYSTEM.md:110`(最后一句)、`EmoMate/CLAUDE.md:78`、根目录 `CLAUDE.md:155`

**Interfaces:**
- Produces:
  - `lookBlockedByTracks(tracks: Track[]): boolean`(`presentPeople.ts`)——`tracks.length >= 2 && tracks.some((t) => !t.isMe)`
  - `UsePerceptionReturn.lookBlockedByPeople: () => boolean`——`isFresh() && lookBlockedByTracks(tracks)`;删除 `othersInView`
  - `shouldOfferLookTool(args: { hasImage: boolean; cameraReady: boolean; peopleBlockLook: boolean; sceneFresh: boolean }): boolean`

- [ ] **Step 1: 写失败的测试**

`presentPeople.test.ts`:把 `'others in view are tracks that are not the user'` 换成:

```ts
it('a lone face never blocks look, recognized or not', () => {
  expect(lookBlockedByTracks([tracks[1]])).toBe(false); // someone else, alone
  expect(lookBlockedByTracks([{ ...tracks[1], faceLabel: null }])).toBe(false); // unrecognized, alone
  expect(lookBlockedByTracks([])).toBe(false);
});
it('two or more faces block look when one of them is not the user', () => {
  expect(lookBlockedByTracks(tracks)).toBe(true); // user + someone
  expect(lookBlockedByTracks([tracks[1], { ...tracks[1], trackingId: 99, faceLabel: null }])).toBe(true);
});
```

(`tracks` 是 `describe('track selectors')` 里已有的夹具:`tracks[0]` 是 isMe,`tracks[1]` 是认出的 f1。)

`lookTool.test.ts`:把四个 `shouldOfferLookTool` 用例里的 `othersInView` 改成 `peopleBlockLook`,用例名 `'not offered with others in view'` 改成 `'not offered when the people in view block it'`。

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/perception/presentPeople.test.ts src/capabilities/vision/moments/lookTool.test.ts`
Expected: FAIL(`lookBlockedByTracks` 未导出;`peopleBlockLook` 类型错误)

- [ ] **Step 3: 实现**

- `presentPeople.ts`:删除 `othersInTracks`,新增 `lookBlockedByTracks`(注释:a lone face may be the user at an awkward angle or not recognized yet; only a second face that is not the user keeps the camera private)。
- `usePerception.ts`:`othersInView` 改为 `lookBlockedByPeople`,返回值和 `useMemo` 依赖同步改名。
- `lookTool.ts`:参数改名,doc 注释改成"offered unless the people in view block it (two or more faces, one of them not the user)"。
- `useAIConversationFlow.ts`:
  - `perception` 的 `Pick` 里 `'othersInView'` → `'lookBlockedByPeople'`。
  - `lookOffered` 去掉 `!peopleBlock &&`,改为 `shouldOfferLookTool({ hasImage: !!moment, cameraReady, peopleBlockLook: perception.lookBlockedByPeople(), sceneFresh: perception.isFresh() })`;删掉原来那行注释 "With people in view, looking at the camera would be about them…"。
  - `peopleInView` 改为 `presentFaces.length > 0`(不再要求 `!!peopleBlock`)。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest src/capabilities/perception src/capabilities/vision && npx tsc --noEmit`
Expected: PASS,无类型错误

- [ ] **Step 5: 更新文档**

把"镜头里没有用户以外的人时提供 look"改成"画面里只有一张脸(不管认没认出)时提供;两张以上且有不是用户的人时不提供"。`MEMORY_SYSTEM.md:110` 最后一句同样改。

- [ ] **Step 6: 提交**

```bash
git add EmoMate/src/capabilities/perception EmoMate/src/capabilities/vision/moments/lookTool* EmoMate/src/hooks/useAIConversationFlow.ts EmoMate/docs EmoMate/CLAUDE.md CLAUDE.md
git commit -m "feat(EmoMate): look_at_camera follows the faces in view right now"
```

---

### Task 2: 有认出的人时也能 look

画面里只有一位认出的朋友时,look 现在会提供;但 `PEOPLE_IN_VIEW_NOTE` 还在叫她"说你这次没看清",两者矛盾。

**Files:**
- Modify: `EmoMate/src/capabilities/vision/moments/visionPrompt.ts`
- Test: `EmoMate/src/capabilities/vision/moments/visionPrompt.test.ts`

**Interfaces:**
- Consumes: `buildVisionContext` 的现有参数(`peopleInView`、`lookOffered`),签名不变。

- [ ] **Step 1: 写失败的测试**

```ts
it('points people-in-view turns to the look tool when it is offered', () => {
  const text = buildVisionContext({
    hasImage: false,
    peopleInView: true,
    lookOffered: true,
    observationsText: '',
  })!;
  expect(text).toContain('问到他们时不要说没看清或看不到');
  expect(text).toContain('如果需要看现在的画面,就调用 look_at_camera 看一眼');
  expect(text).not.toContain('就说你这次没看清');
});
```

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/vision/moments/visionPrompt.test.ts`
Expected: FAIL(包含"就说你这次没看清")

- [ ] **Step 3: 实现**

新增常量 `PEOPLE_IN_VIEW_NOTE_WITH_LOOK`,原文:

```
镜头里的人已经在手机上认出来了(见"镜头里现在的人"),认人不需要看照片:问到他们时不要说没看清或看不到,直接按认人结果回应。这一回合没有新的照片,不要把上面看到过的东西当成现在的画面;如果需要看现在的画面,就调用 look_at_camera 看一眼。
```

`peopleInView && !hasImage` 时,`lookOffered` 为真用这个,否则用原来的 `PEOPLE_IN_VIEW_NOTE`。

- [ ] **Step 4: 运行测试**

Run: `cd EmoMate && npx jest src/capabilities/vision/moments`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add EmoMate/src/capabilities/vision/moments/visionPrompt*
git commit -m "feat(EmoMate): people-in-view note points to look_at_camera when offered"
```

---

### Task 3: 认人块分成"现在"和"刚才"两段

**Files:**
- Modify: `EmoMate/src/capabilities/people/recognition/recognitionPrompt.ts`
- Test: `EmoMate/src/capabilities/people/recognition/recognitionPrompt.test.ts`
- Docs: `EmoMate/docs/MEMORY_SYSTEM.md`(认人一节里描述提示词块的地方,加一句"现在不在画面里的人列在'刚才见过的人'")

**Interfaces:**
- Consumes: `formatRecognitionBlock(faces, describe)` 签名不变;`presentNow` 已由 `facesInView` 按 `presentFaces()` 标好(`useFaceRecognition.contextBlock` 不用改)。

文案(原文照写;"现在"一段的标题、引言、各行和现在完全一样,只是只放 `presentNow` 的人):

```
# 镜头里现在的人
照片或画面里的人就是下面这些(用户本人不在其中)。这是用户自己的手机按他存好的家人朋友头像比对出来的结果,是已知事实,不需要你看长相判断,也不要说不确定是谁。认出来的人,先认人:用称呼和对方打招呼或说话,不要只描述长相和画面。
<现在的各行,同现有 presentNow 分支>

# 刚才见过的人
下面这些人这次聊天里刚才在镜头里,现在不在画面里了。同样是手机比对头像的结果,是已知事实。不要说他们现在在画面里。
- [fN] {text}:刚才在,已经提过了,不要再主动提;用户问到这个人时照常回答,可以叫称呼。      ← mentioned(who 规则同现有)
- [fN] 一个你不认识的人,刚才在:用户问起时可以问一句这是谁、和用户什么关系。              ← stranger
- [fN] {text}:刚才在,认出来了。可以自然地提起这个人。                                      ← sure
- [fN] 刚才有一个人看着像{text},但不确定:用户问起时可以试探地问一句"是{name}吗?",不确定就别叫名字。  ← maybe

每个人这次聊天只提一次。提到或问了谁,在回复最后写 <seen>编号</seen>,这一行不会被读出来。
用户告诉你某个编号的人是谁时(确认、纠正或介绍),在 <profile> 里给那个人加 .face=编号,例如 [p3].face=f2 或 new.face=f3。
```

没人在"现在"就不出现那一段(连标题和引言);没人在"刚才"就不出现那一段;两段都空返回 `undefined`;两段之间空一行;最后两行规则只出现一次。

- [ ] **Step 1: 写失败的测试**

- 修改现有 `'has a line per face with what she may do'`:夹具改成 `presentNow: true`,期望改为现有 presentNow 分支的三行文案(`- [f1] 小雨(妹妹):现在就在画面里,认出来了。用称呼回应用户这句话。` 等),标题和引言断言保留。
- 修改 `'marks a face already talked about…'`:期望 `- [f1] 小雨(妹妹):刚才在,已经提过了,不要再主动提;用户问到这个人时照常回答,可以叫称呼。`
- 新增:

```ts
it('lists people no longer in view under 刚才见过的人, not as present', () => {
  const block = formatRecognitionBlock([f('f1', 'sure', 'p1'), f('f2', 'maybe', 'p2'), f('f3', 'stranger', null)], describePerson)!;
  expect(block).not.toContain('# 镜头里现在的人');
  expect(block).toContain('# 刚才见过的人');
  expect(block).toContain('- [f1] 小雨(妹妹):刚才在,认出来了。可以自然地提起这个人。');
  expect(block).toContain('- [f2] 刚才有一个人看着像老王(同事),但不确定:用户问起时可以试探地问一句"是老王吗?",不确定就别叫名字。');
  expect(block).toContain('- [f3] 一个你不认识的人,刚才在:用户问起时可以问一句这是谁、和用户什么关系。');
  // Tag rules stay so the user can still correct a face by its label
  expect(block).toContain('<seen>编号</seen>');
  expect(block).toContain('[p3].face=f2');
});

it('puts present people first and recent people in their own section', () => {
  const block = formatRecognitionBlock([f('f1', 'sure', 'p1'), { ...f('f2', 'sure', 'p2'), presentNow: true }], describePerson)!;
  const now = block.indexOf('# 镜头里现在的人');
  const recent = block.indexOf('# 刚才见过的人');
  expect(now).toBeGreaterThanOrEqual(0);
  expect(recent).toBeGreaterThan(now);
  expect(block.indexOf('[f2]')).toBeLessThan(recent);
  expect(block.indexOf('[f1]')).toBeGreaterThan(recent);
  expect(block.match(/<seen>编号<\/seen>/g)).toHaveLength(1);
});
```

`'is left out when nobody is in view'`、`'names the people in view right now…'`、表情相关的两个用例保持不变,应继续通过。

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people/recognition/recognitionPrompt.test.ts`
Expected: FAIL(没有"# 刚才见过的人")

- [ ] **Step 3: 实现**

`formatRecognitionBlock` 按 `presentNow` 分两组,各自生成行;拼成上面的结构。现在的非 presentNow 分支文案整体换成"刚才"一段的四种行。

- [ ] **Step 4: 运行测试**

Run: `cd EmoMate && npx jest src/capabilities/people && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 更新文档并提交**

```bash
git add EmoMate/src/capabilities/people/recognition/recognitionPrompt* EmoMate/docs/MEMORY_SYSTEM.md
git commit -m "feat(EmoMate): recognition block separates people in view now from people seen earlier"
```

---

### Task 4: 只对现在在画面里的人打招呼

**Files:**
- Modify: `EmoMate/src/capabilities/people/recognition/sessionFaces.ts`(`pickGreeting`)
- Modify: `EmoMate/src/capabilities/people/recognition/useFaceRecognition.ts`(参数 + 定时器)
- Modify: `EmoMate/src/screens/HomeScreen.tsx:118-131`
- Test: `EmoMate/src/capabilities/people/recognition/sessionFaces.test.ts`
- Docs: `EmoMate/docs/VISION_FEATURES.md:16`(改成"认出熟人、而且他现在在画面里时打招呼,每人一次聊天一次")

**Interfaces:**
- Produces:
  - `pickGreeting(state: SessionState, now: number, lastActivityAt: number, busy: boolean, presentLabels: string[]): SessionFace | null`——在现有条件上把 `inView(f, now)` 换成 `presentLabels.includes(f.label)`
  - `UseFaceRecognitionParams.getPresentLabels: () => string[]`
- Consumes: `UsePerceptionReturn.presentFaces(): PresentFace[]`(已有;相机停了或画面不新鲜时返回 `[]`)

- [ ] **Step 1: 写失败的测试**

`describe('pickGreeting')` 里现有用例都补上第 5 个参数 `['f1']`,并新增:

```ts
it('does not greet someone who is no longer in view', () => {
  expect(pickGreeting(s, 6000, 0, false, [])).toBeNull();
});

it('does not greet again when a greeted person comes back', () => {
  expect(pickGreeting(markGreeted(s, 'f1'), 6000, 0, false, ['f1'])).toBeNull();
});

it('greets a person still in view even when recognized more than five minutes ago', () => {
  expect(pickGreeting(s, 1000 + 6 * 60_000, 0, false, ['f1'])?.label).toBe('f1');
});
```

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people/recognition/sessionFaces.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

- `sessionFaces.ts`:`pickGreeting` 加参数 `presentLabels`,条件改为 `presentLabels.includes(f.label)`(不再用 `inView`);`now - Math.max(f.seenAt, lastActivityAt) >= GREET_SILENCE_MS` 保留。
- `useFaceRecognition.ts`:`UseFaceRecognitionParams` 加 `getPresentLabels: () => string[]`;问候定时器里调用 `pickGreeting(currentSessionState(), now, lastActivityAt, busy, paramsRef.current.getPresentLabels())`。
- `HomeScreen.tsx`:`useFaceRecognition` 先于 `usePerception` 创建(感知依赖认人),用 ref 解开:

```ts
const presentLabelsRef = useRef<() => string[]>(() => []);
// passed to useFaceRecognition:
getPresentLabels: () => presentLabelsRef.current(),
// after usePerception:
presentLabelsRef.current = () => perception.presentFaces().map((f) => f.faceLabel);
```

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: 全部 PASS,无类型错误

- [ ] **Step 5: 更新文档并提交**

```bash
git add EmoMate/src/capabilities/people/recognition EmoMate/src/screens/HomeScreen.tsx EmoMate/docs/VISION_FEATURES.md
git commit -m "feat(EmoMate): greet a recognized person only while they are in view"
```

---

### Task 5: 真机验证

需要用户在真机上操作;执行者启动 Metro(调试模式,`SHOW_TEST_COMPONENTS=true npx expo start --clear`,日志写到 scratchpad),读日志确认。

- [ ] **Step 1: 朋友离开后 look 恢复**

朋友(有头像)和用户一起入镜,兰兰认出;朋友离开,等 10 秒以上,用户问"我这件衣服好看吗"。
Expected:日志里这一轮 `look` 是 `auto`(`[VisionTiming] look …` 出现),兰兰看了一眼再回答;认人块里朋友在"刚才见过的人"(`FaceDiag` 的 `block text`)。

- [ ] **Step 2: 后置只对着一位朋友**

后置对着朋友,用户问"他这件衣服好看吗"。
Expected:look 被提供并调用;兰兰不说"没看清"。

- [ ] **Step 3: 两张脸时不提供 look**

用户和一位陌生人同时在前置画面里,问"这个好看吗"。
Expected:不调用 look。

- [ ] **Step 4: 离开的人不被打招呼**

兰兰说话期间,一位有头像的朋友入镜再离开(10 秒以上);兰兰说完、安静 5 秒。
Expected:不出现对他的招呼(`FaceRecognition` 没有 `greeting` 行)。朋友再入镜、安静 5 秒后才打招呼。

- [ ] **Step 5: 记录结果**

把结果写进设计文档末尾的"阶段 1 真机验证"小节,和代码一起提交;全部通过后再合并(合并方式按 `superpowers:finishing-a-development-branch`)。
