# 人物记忆 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 两张人物资料表(主要使用者 + 相关的人),由后台提取在日常对话中更新,兰兰偶尔顺口追问,介绍人物时自动拍头像,设置里有"人物"页面查看和纠正。

**Architecture:** 新能力模块 `src/capabilities/people/`:SQLite 存人物、笔记、头像;纯函数把 Haiku 返回的改动清单按"用户改过不覆盖"等规则合并进表;提取改用持久化的"已分析到哪"位置。追问和人物信息作为不缓存的系统提示块进入每回合;`<asked>` 隐藏标签记录她问过什么。头像沿用视觉时刻的拍照,新增触发类型 `introduce`,用人脸检测库的静态图片检测裁脸。

**Tech Stack:** React Native 0.88 / Expo SDK 58 / TypeScript 6,expo-sqlite,react-native-mmkv,Zustand + Immer,expo-image-manipulator,react-native-vision-camera-face-detector(`createImageFaceDetector`),Claude Haiku(提取),jest-expo。

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-03-person-memory-design.md`

## Global Constraints

- 和用户交流用中文;代码注释用英文。
- 纯逻辑必须先写测试(jest-expo,测试文件与源码同目录 `*.test.ts`);UI、hook 胶水和 SQLite/文件读写不要求测试。
- 每次 commit 信息末尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。
- 不要推送、不要开 PR、不要合并;不要派子代理,除非用户要求。
- 不新增原生模块(不需要重新打包):人脸裁剪只用已安装的 `react-native-vision-camera-face-detector` 和 `expo-image-manipulator`;不做手动拍照,不接相册。
- 主要使用者的 id 固定为 `'me'`。
- 字段键与中文标签:`name` 称呼、`gender` 性别、`age` 年龄、`birthday` 生日、`city` 所在城市、`occupation` 职业、`maritalStatus` 婚姻状况、`likes` 喜欢的、`dislikes` 不喜欢的、`relation` 关系。主要使用者用前九个;其他人用 `name`、`relation`、`gender`、`age`、`occupation`;别名单独存。
- 字段 `source: 'user'` 或 `state: 'declined'` 时,AI 的改动一律丢弃;用户清空字段后回到 `source: 'ai'`、值为 `null`,AI 可重新填。
- 常量(`src/capabilities/people/peopleConfig.ts`):`MAX_PHOTOS_PER_PERSON = 5`、`FOLLOW_UP_MIN_TURNS = 10`、`FIELD_MAX_ASKS = 2`、`FIELD_ASK_COOLDOWN_MS = 7 天`、`RECENT_PEOPLE_MS = 7 天`、`MAX_PROMPT_PEOPLE = 15`、`MAX_PROMPT_NOTES = 10`、`SELF_AVATAR_MAX_ATTEMPTS_PER_DAY = 3`、`CLEAR_FACE_MIN_WIDTH_RATIO = 0.2`、`CLEAR_FACE_MAX_YAW_DEG = 25`。
- 头像存 `Documents/people/<personId>/`,不随观察记录 7 天过期;头像不随对话发给 Claude。
- 提取成功才前移"已分析到哪";没有重要信息时不写任何东西(含摘要)。
- 人物信息和追问都放在不缓存的系统提示块里。
- 分支:`feat/person-memory`(已存在,含设计文档)。

## Review Focus

1. **提取返回的人物 id 不存在、或引用同一批里新建人物的临时 id**:期望引用临时 id 的改动落到新建的人身上,未知 id 的改动丢弃,不崩溃。→ Task 2 测试 "resolves temp ids and drops unknown ids"。
2. **Haiku 返回非 JSON、带 markdown 代码块、或字段类型错误**:期望整次提取视为失败,分析位置不前移(下次重试),App 不崩。→ Task 4 测试 "parseExtractionResponse rejects malformed output" 和 "strips code fences"。
3. **分析位置指向的消息已被清空的聊天记录删掉**:期望按时间戳切片,不从头重新分析。→ Task 4 测试 "falls back to the timestamp when the id is gone"。
4. **介绍句里的称呼和已有人物的别名相同("这是我妹" 而"我妹"是小雨的别名)**:期望并入小雨,不新建第二张卡。→ Task 2 测试 "add_person merges into an existing alias"。
5. **一张照片里有两张脸 / 没有清楚的脸**:期望两张脸时存 `singleFace: false` 和两张脸部小图;没有清楚的脸时不存头像。→ Task 3 测试 `pickClearFaces` 的两个用例。

---

### Task 1: 人物数据层、迁移和 store

**Files:**
- Create: `EmoMate/src/capabilities/people/types.ts`、`peopleConfig.ts`、`fields.ts`、`fields.test.ts`、`migrateProfile.ts`、`migrateProfile.test.ts`、`peopleDatabase.ts`、`index.ts`
- Create: `EmoMate/src/store/peopleStore.ts`
- Modify: `EmoMate/App.tsx`(启动时 `usePeopleStore.getState().load()`,在现有记忆 hydrate 之后)

**Interfaces:**
- Produces(`types.ts`):
  ```ts
  export type FieldKey = 'name'|'gender'|'age'|'birthday'|'city'|'occupation'|'maritalStatus'|'likes'|'dislikes'|'relation';
  export type FieldValue = string | string[];
  export interface FieldEntry { value: FieldValue | null; source: 'ai' | 'user'; state: 'normal' | 'declined'; updatedAt: number }
  export interface Person { id: string; isMe: boolean; aliases: string[]; fields: Partial<Record<FieldKey, FieldEntry>>; createdAt: number; updatedAt: number; lastMentionedAt: number | null }
  export interface PersonNote { id: number; personId: string; text: string; source: 'ai' | 'user'; createdAt: number }
  export interface PersonPhoto { id: string; personId: string; uri: string; faceUris: string[]; singleFace: boolean; sourceMomentId: string | null; createdAt: number }
  export const ME_ID = 'me';
  ```
- Produces(`fields.ts`):`ME_FIELDS: FieldKey[]`(九个,按 Global Constraints 顺序)、`OTHER_FIELDS: FieldKey[]`(五个)、`FIELD_LABELS: Record<FieldKey, string>`、`LIST_FIELDS: FieldKey[]`(`likes`、`dislikes`)、`displayName(p: Person): string`(称呼,没有则第一个别名,再没有则 `'未命名'`)、`fieldsFor(p: Person): FieldKey[]`。
- Produces(`migrateProfile.ts`):`migrateProfile(profile: UserProfile, now: number): { me: Person; notes: string[] }`
- Produces(`peopleDatabase.ts`,同步 expo-sqlite,表建在 `getDatabase()` 的同一个库里,建表放在本文件的 `ensurePeopleSchema()` 中,第一次调用任何函数时执行):`loadPeople(): Person[]`、`savePerson(p: Person): void`(upsert)、`deletePersonRows(id: string): void`(连同笔记和头像行)、`loadNotes(): PersonNote[]`、`insertNote(n: Omit<PersonNote,'id'>): void`、`deleteNote(id: number): void`、`movePersonData(fromId: string, toId: string): void`(笔记、头像行改归属)、`loadPhotos(): PersonPhoto[]`、`insertPhoto(p: PersonPhoto): void`、`deletePhotoRow(id: string): void`。
- Produces(`peopleStore.ts`):`usePeopleStore`,state `{ people: Person[]; notes: PersonNote[]; photos: PersonPhoto[]; version: number }`;actions `load()`、`reload()`(从库重读并 `version++`)、`setFieldByUser(personId, field, value: FieldValue | null)`、`declineField(personId, field)`、`addPersonByUser(name: string, relation: string): string`(返回新 id)、`addNoteByUser(personId, text)`、`removeNote(id)`、`removePerson(id)`(删目录 `Documents/people/<id>/`,`'me'` 不可删)、`removePhoto(id)`(删文件和行)、`mergeInto(sourceId, targetId)`(由 Task 2 的 `mergePeople` 计算,本任务先留函数签名,Task 2 填实现)。

- [ ] **Step 1: 写失败的测试**

`fields.test.ts`:
```ts
it('lists nine fields for me and five for others', () => {
  expect(ME_FIELDS).toEqual(['name','gender','age','birthday','city','occupation','maritalStatus','likes','dislikes']);
  expect(OTHER_FIELDS).toEqual(['name','relation','gender','age','occupation']);
  expect(FIELD_LABELS.maritalStatus).toBe('婚姻状况');
});
it('displayName falls back to the first alias, then 未命名', () => {
  const base = { id: 'p1', isMe: false, fields: {}, createdAt: 0, updatedAt: 0, lastMentionedAt: null };
  expect(displayName({ ...base, aliases: ['我妹'] })).toBe('我妹');
  expect(displayName({ ...base, aliases: [] })).toBe('未命名');
  expect(displayName({ ...base, aliases: ['我妹'], fields: { name: { value: '小雨', source: 'ai', state: 'normal', updatedAt: 1 } } })).toBe('小雨');
});
```
`migrateProfile.test.ts`:
```ts
it('moves name and occupation into fields and tags into notes', () => {
  const { me, notes } = migrateProfile({ name: 'Luke', occupation: '设计师', tags: ['夜猫子'], preferredLanguage: 'zh' }, 100);
  expect(me.id).toBe('me');
  expect(me.isMe).toBe(true);
  expect(me.fields.name).toEqual({ value: 'Luke', source: 'ai', state: 'normal', updatedAt: 100 });
  expect(me.fields.occupation?.value).toBe('设计师');
  expect(notes).toEqual(['夜猫子']);
});
it('creates an empty me when the old profile is empty', () => {
  const { me, notes } = migrateProfile({ tags: [], preferredLanguage: 'zh' }, 1);
  expect(me.fields).toEqual({});
  expect(notes).toEqual([]);
});
```

- [ ] **Step 2: 运行确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people`
Expected: FAIL(`Cannot find module './fields'` / `'./migrateProfile'`)

- [ ] **Step 3: 实现** `types.ts`、`peopleConfig.ts`(Global Constraints 的常量)、`fields.ts`、`migrateProfile.ts`、`peopleDatabase.ts`、`peopleStore.ts`、`index.ts`。表:`people(id TEXT PK, is_me INT, aliases TEXT, fields TEXT, created_at INT, updated_at INT, last_mentioned_at INT)`、`person_notes(id INTEGER PK AUTOINCREMENT, person_id TEXT, text TEXT, source TEXT, created_at INT)`、`person_photos(id TEXT PK, person_id TEXT, uri TEXT, face_uris TEXT, single_face INT, source_moment_id TEXT, created_at INT)`;JSON 列用 `JSON.stringify`。`load()`:库里没有 `'me'` 时,用 `useMemoryStore.getState().profile` 跑 `migrateProfile`,写入 `'me'` 和笔记(source `ai`),再把 MMKV 里的 profile 重置为默认值(只迁移一次)。

- [ ] **Step 4: 运行确认通过**

Run: `cd EmoMate && npx jest src/capabilities/people && npx tsc --noEmit`
Expected: PASS;tsc 干净

- [ ] **Step 5: Commit**

```bash
git add EmoMate/src/capabilities/people EmoMate/src/store/peopleStore.ts EmoMate/App.tsx
git commit -m "feat(EmoMate): add the people data layer and migrate the old profile"
```

---

### Task 2: 改动清单的合并规则和人物合并

**Files:**
- Create: `EmoMate/src/capabilities/people/applyMemoryOps.ts`、`applyMemoryOps.test.ts`、`mergePeople.ts`、`mergePeople.test.ts`
- Modify: `EmoMate/src/store/peopleStore.ts`(`mergeInto` 用 `mergePeople`)、`index.ts`

**Interfaces:**
- Consumes: Task 1 的 `Person`、`PersonNote`、`FieldKey`、`FieldValue`、`ME_ID`
- Produces:
  ```ts
  export type MemoryOp =
    | { op: 'set_field'; personId: string; field: FieldKey; value: FieldValue }
    | { op: 'add_person'; tempId: string; name: string; relation?: string; aliases?: string[] }
    | { op: 'add_alias'; personId: string; alias: string }
    | { op: 'add_note'; personId: string; text: string }
    | { op: 'attach_photo'; personId: string; momentId: string };
  export interface AppliedChanges {
    people: Person[];                         // new or changed people, full records
    notes: Omit<PersonNote, 'id'>[];           // new notes, source 'ai'
    photos: { personId: string; momentId: string }[];
  }
  export function applyMemoryOps(people: Person[], notes: PersonNote[], ops: MemoryOp[], now: number, newId: () => string): AppliedChanges;
  export function mergePeople(target: Person, source: Person, now: number): Person;
  ```

- [ ] **Step 1: 写失败的测试**(`applyMemoryOps.test.ts`,用一个 `person(id, fields, aliases)` 测试工具函数建数据)

- `'sets an empty field and marks it ai'`:`set_field me occupation 设计师` → `people[0].fields.occupation` 为 `{ value: '设计师', source: 'ai', state: 'normal', updatedAt: now }`,`lastMentionedAt === now`。
- `'never overwrites a user field or a declined field'`:me 的 `occupation` 为 `source: 'user'`、`age` 为 `state: 'declined'`,两个 `set_field` → `people` 为空数组。
- `'skips a set_field whose value is unchanged'` → `people` 为空。
- `'resolves temp ids and drops unknown ids'`:`add_person {tempId:'t1', name:'小雨', relation:'妹妹'}` + `add_note {personId:'t1', text:'下个月结婚'}` + `add_note {personId:'nope', ...}` → 一个新人(id 来自 `newId`,`fields.name.value === '小雨'`、`fields.relation.value === '妹妹'`),一条笔记 `personId` 为新 id,未知 id 的笔记被丢弃。
- `'add_person merges into an existing alias'`:已有小雨,别名 `['我妹']`;`add_person {tempId:'t1', name:'我妹'}` + `add_note {personId:'t1'}` → 不新建,笔记归小雨。
- `'add_person with a new name for nobody creates one person'`。
- `'add_alias ignores an alias the person already has or that equals the name'`。
- `'skips a note equal to an existing note of that person'`(比较时去首尾空白)。
- `'passes attach_photo through with the resolved id'`。
- `'returns each changed person once with all changes applied'`(同一人两个 `set_field` → `people.length === 1`)。

`mergePeople.test.ts`:
- `'keeps target fields and fills empty ones from the source'`
- `'a user field in the source wins over an empty target field'`
- `'adds the source name and aliases to the target aliases without duplicates'`
- `'keeps the target id and the earlier createdAt'`

- [ ] **Step 2: 运行确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people/applyMemoryOps src/capabilities/people/mergePeople`
Expected: FAIL(`Cannot find module`)

- [ ] **Step 3: 实现**。按清单顺序处理;`add_person` 先查称呼或别名(完全相等,去空白)匹配的已有人物,命中则把 tempId 映射到已有 id(name 不同则作为别名加入),否则 `newId()` 新建。不允许 AI 新建或合并到 `'me'` 以外的 isMe 人物;`'me'` 只能通过 `ME_ID` 引用。`peopleStore.mergeInto`:`savePerson(mergePeople(...))`、`movePersonData(source, target)`、`deletePersonRows(source)`、搬头像文件目录内容,然后 `reload()`;`'me'` 不能作为 source。

- [ ] **Step 4: 运行确认通过**

Run: `cd EmoMate && npx jest src/capabilities/people && npx tsc --noEmit`
Expected: PASS;tsc 干净

- [ ] **Step 5: Commit**

```bash
git add EmoMate/src/capabilities/people EmoMate/src/store/peopleStore.ts
git commit -m "feat(EmoMate): merge extraction changes into people without overwriting user edits"
```

---

### Task 3: 头像:清楚判断、裁脸存储、介绍触发、自己的头像

**Files:**
- Create: `EmoMate/src/capabilities/people/faces.ts`、`faces.test.ts`(纯逻辑)
- Create: `EmoMate/src/capabilities/people/personPhotos.ts`(文件与人脸检测,不测)
- Create: `EmoMate/src/capabilities/people/introducePhrases.ts`、`introducePhrases.test.ts`
- Create: `EmoMate/src/capabilities/people/selfAvatar.ts`、`selfAvatar.test.ts`
- Modify: `EmoMate/src/capabilities/vision/moments/types.ts`(`MomentTrigger` 加 `'introduce'`)、`pickMoment.ts` 与 `pickMoment.test.ts`、`useVisualMoments.ts`、`EmoMate/src/components/observations/ObservationCard.tsx`(标签 `introduce: '介绍的人'`)
- Modify: `EmoMate/src/hooks/useAIConversationFlow.ts`、`EmoMate/src/screens/HomeScreen.tsx`

**Interfaces:**
- Consumes: Task 1 的 store 与 `PersonPhoto`、`MAX_PHOTOS_PER_PERSON` 等常量;`photoStorage.ts` 的照片;`useObservationStore` 的 `entries`(按 momentId 找 `photoUri`)
- Produces:
  - `pickClearFaces(faces: { bounds: { x: number; y: number; width: number; height: number }; yawAngle: number }[], imageWidth: number): { x: number; y: number; width: number; height: number }[]`
  - `choosePhotoSlot(existing: PersonPhoto[], newSingleFace: boolean): { action: 'add' } | { action: 'replace'; photoId: string } | { action: 'skip' }`
  - `detectIntroducePhrase(text: string, namesNeedingPhoto: string[]): boolean`
  - `shouldTrySelfAvatar(args: { position: CameraPosition; photoCount: number; state: SelfAvatarState; today: string }): boolean`,`type SelfAvatarState = { day: string; attempts: number; savedToday: boolean }`,`recordSelfAvatarAttempt(state, today, saved: boolean): SelfAvatarState`(状态存 MMKV,键 `self_avatar_state`)
  - `savePersonPhoto(personId: string, sourceUri: string, momentId: string | null): Promise<PersonPhoto | null>`(复制照片到 `Documents/people/<personId>/<photoId>.jpg`,用 `createImageFaceDetector().detectFaces(uri)` + `pickClearFaces`,没有清楚的脸返回 `null` 并删掉副本;用 `expo-image-manipulator` 的 `crop` 存每张脸的小图;按 `choosePhotoSlot` 加入、替换或放弃;写库并 `usePeopleStore.getState().reload()`)
  - `attachMomentPhoto(personId: string, momentId: string): Promise<void>`(在 `useObservationStore` 里找 momentId 的 `photoUri`,找不到就跳过,然后 `savePersonPhoto`)
  - `freshCaptureTrigger` 增加参数 `namesNeedingPhoto: string[]`,前置摄像头时介绍句返回 `'introduce'`(优先于 `'keyword'`)
  - `UseVisualMomentsParams.getNamesNeedingPhoto: () => string[]`(称呼和别名,只列没有 `singleFace` 头像的人,不含 `'me'`)
  - `UseVisualMomentsReturn.captureSelfAvatar(): Promise<void>`(直接用 `captureNowRef` 拍临时照片 → `savePersonPhoto('me', tempUri, null)` → 删临时文件;不进观察记录、不发给 Claude)

- [ ] **Step 1: 写失败的测试**

`faces.test.ts`:
- `'keeps large frontal faces'`:图宽 1000,脸宽 250、yaw 10 → 返回 1 个
- `'drops small or turned faces'`:脸宽 150;脸宽 300、yaw 40 → 返回空
- `'keeps both faces of a two-person photo'` → 返回 2 个
- `choosePhotoSlot`:少于 5 张 → `add`;5 张都是 singleFace 且新的也是 → `skip`;5 张里有 singleFace false、新的是 true → `replace` 最旧的那张 singleFace false;新的是 false 且已满 → `skip`

`introducePhrases.test.ts`:
- `'detects introductions'`:`'这是我妹妹'`、`'这位是老王'`、`'给你介绍一下'`、`'跟兰兰打个招呼'`、`'这是我朋友小李'` → true
- `'detects a known name arriving'`:`detectIntroducePhrase('小雨来了', ['小雨'])`、`'小雨又来了'` → true;`detectIntroducePhrase('小雨来了', [])` → false
- `'ignores ordinary sentences'`:`'这是我昨天买的'`、`'这是什么'`、`'我妹妹下个月结婚'` → false

`pickMoment.test.ts` 追加:
- `'returns introduce on the front camera for an introduction'`
- `'prefers introduce over keyword'`、`'back camera stays back-camera-utterance'`

`selfAvatar.test.ts`:
- 后置 → false;已满 5 张 → false;今天已存过 → false;今天已试 3 次 → false;新的一天重置计数 → true
- `recordSelfAvatarAttempt` 换日重置并计数

- [ ] **Step 2: 运行确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people src/capabilities/vision/moments/pickMoment`
Expected: FAIL(新模块不存在;pickMoment 新用例失败)

- [ ] **Step 3: 实现** 纯函数和 `personPhotos.ts`;介绍句式与 `objectPhrases.ts` 同风格(固定短语 + 正则:`这(是|位是)(我的?)?(妹妹|弟弟|哥哥|姐姐|爸爸|妈妈|老公|老婆|男朋友|女朋友|朋友|同事|同学|...)`、`介绍一下`、`打个?招呼`;已知称呼 + `(又)?来了`)。`useVisualMoments.takeForUtterance` 传 `namesNeedingPhoto`。`useAIConversationFlow`:回合结束后(`finally` 之后),前置、本回合没拍过任何照片、`shouldTrySelfAvatar` 为 true 时 `void visualMoments.captureSelfAvatar()` 并记录尝试。`HomeScreen` 给 `useVisualMoments` 传 `getNamesNeedingPhoto`。

- [ ] **Step 4: 运行确认通过**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: 全绿;tsc 干净

- [ ] **Step 5: Commit**

```bash
git add EmoMate/src
git commit -m "feat(EmoMate): take avatar photos when someone is introduced and of the main user"
```

---

### Task 4: 提取改为人物改动清单,并持久化"已分析到哪"

**Files:**
- Create: `EmoMate/src/capabilities/people/extraction.ts`、`extraction.test.ts`(纯逻辑:切片、提示词、解析)
- Modify: `EmoMate/src/hooks/useMemoryExtraction.ts`、`EmoMate/src/hooks/useMemoryTriggers.ts`、`EmoMate/src/store/memoryStore.ts`、`EmoMate/src/types/memory.ts`
- Modify: `EmoMate/src/store/chatStore.ts`(`ChatMessage.momentId?: string`)、`EmoMate/src/hooks/useChatAI.ts`(`ChatAIConfig.momentId?: string` 写到用户消息;`lookedMomentId` 写到 AI 消息)、`EmoMate/src/hooks/useAIConversationFlow.ts`(传 `momentId: moment?.momentId`)

**Interfaces:**
- Consumes: Task 2 的 `applyMemoryOps`、`MemoryOp`;Task 3 的 `attachMomentPhoto`;Task 1 的 store
- Produces:
  - `type AnalyzedCursor = { messageId: string; timestamp: number } | null`
  - `selectUnanalyzed(messages: ChatMessage[], cursor: AnalyzedCursor): ChatMessage[]`
  - `buildPeopleExtractionPrompt(messages: ChatMessage[], people: Person[], notes: PersonNote[], now: number): string`
  - `parseExtractionResponse(text: string): PeopleExtractionResult`(格式错误时抛错)
  - `interface PeopleExtractionResult { ops: MemoryOp[]; episode: Omit<Episode, 'id'> | null; facts: Omit<Fact, 'id' | 'createdAt' | 'updatedAt'>[]; preferences: Partial<UserPreferences> | null }`
  - `memoryStore`:`analyzedCursor: AnalyzedCursor`(MMKV 键 `analyzed_cursor`)、`setAnalyzedCursor(c)`;移除 `unprocessedMessages`、`pendingExtraction` 的消息副本(后台触发只需标记 `pendingExtraction: true`)
  - `useMemoryExtraction().extractNew(): Promise<void>`:取 `selectUnanalyzed(chatHistory, cursor)`,为空直接返回;调用 Haiku;`parseExtractionResponse`;`applyMemoryOps` → 写库、笔记、`attachMomentPhoto`;有 episode 才 `insertEpisode`;facts 照旧但 `category === 'person'` 的丢弃;有 preferences 才更新;全部成功后 `setAnalyzedCursor(最后一条)` 并 `reload()`;任何一步抛错都不前移。并发保护:正在提取时再次调用直接返回。

- [ ] **Step 1: 写失败的测试**(`extraction.test.ts`)

- `'returns everything when there is no cursor'`
- `'returns messages after the cursor id'`
- `'falls back to the timestamp when the id is gone'`:cursor id 不在列表里 → 返回 `timestamp > cursor.timestamp` 的消息
- `'prompt lists people with ids, field states and photo markers'`:输出包含 `id=me`、`小雨`、`[不想说]`、`[用户已确认]`、某条带 `momentId: 'm1'` 的消息后跟 `(这句带了照片 photo=m1)`;system 外的规则文案包含 `没有重要信息就返回空的 ops`
- `'parseExtractionResponse reads ops, episode and facts'`
- `'parseExtractionResponse strips code fences'`:` ```json ... ``` ` 包裹也能解析
- `'parseExtractionResponse rejects malformed output'`:非 JSON、`ops` 不是数组 → 抛错
- `'parseExtractionResponse drops ops with unknown op names or fields'`:`{op:'set_field', field:'height'}` 被丢弃,其余保留
- `'episode may be null'`

- [ ] **Step 2: 运行确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people/extraction`
Expected: FAIL(`Cannot find module './extraction'`)

- [ ] **Step 3: 实现**。提示词要点(中文规则,JSON 结构说明):只记用户明确说的或能直接推断的;没有重要信息就返回空的 `ops`、`episode: null`、空 `facts`;同一个人用已有 id;不确定是不是同一个人就用 `add_alias` 而不是新建;用户已确认和不想说的字段不要改;"这句带了照片"且这句在介绍某人时才 `attach_photo`;一时的事件进 `facts`,长期的人物信息进 `ops`;每个已有人物只给最近 `MAX_PROMPT_NOTES` 条笔记。触发:`useMemoryTriggers` 的条数触发改为"未分析条数 ≥ 20",沉默与启动触发都调 `extractNew()`;后台触发只 `setPendingExtraction(true)`,下次启动 `extractNew()`;删掉 `lastExtractionIndexRef`。

- [ ] **Step 4: 运行确认通过**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: 全绿;tsc 干净

- [ ] **Step 5: Commit**

```bash
git add EmoMate/src
git commit -m "feat(EmoMate): extract people changes and remember which messages were analyzed"
```

---

### Task 5: 人物信息进提示词,顺口追问

**Files:**
- Create: `EmoMate/src/capabilities/people/peoplePrompt.ts`、`peoplePrompt.test.ts`、`followUp.ts`、`followUp.test.ts`
- Modify: `EmoMate/src/hooks/ai/buildMemoryContext.ts`(`formatProfile` 换成 `formatPeopleBlock`)、`EmoMate/src/hooks/useChatAI.ts`(`memoryBlock` 的 `useMemo` 依赖加 `usePeopleStore` 的 `version`;`ChatAIConfig.followUpContext?: string`;`SendMessageResult.askedKeys: string[]`)、`EmoMate/src/hooks/ai/buildAIContext.ts`(`followUpContext` 作为不缓存块,放在视觉上下文之后)
- Modify: `EmoMate/src/utils/parseVRMAction.ts` 与其测试(`HiddenTags.askedKeys`;`<asked>` 和其他隐藏标签一样从字幕、语音剥掉)
- Modify: `EmoMate/src/hooks/useAIConversationFlow.ts`

**Interfaces:**
- Consumes: Task 1 的 store、`fields.ts`、常量
- Produces:
  - `formatPeopleBlock(people: Person[], notes: PersonNote[], now: number): string`:`# 关于用户`(me 的有值字段 + 最近 `MAX_PROMPT_NOTES` 条笔记)、`# 用户身边的人`(`lastMentionedAt` 或 `updatedAt` 在 `RECENT_PEOPLE_MS` 内的人,按最近排序,最多 `MAX_PROMPT_PEOPLE` 个,一行一人:`小雨(我妹)— 妹妹,女,25`)、`# 不要问`(declined 字段,如 `用户的年龄`)。都没有时返回 `''`。
  - `type FollowUpState = { turnsSinceAsk: number; asks: Record<string, { count: number; lastAt: number }> }`(MMKV 键 `follow_up_state`;key 形如 `me.occupation`、`<personId>.age`)
  - `canFollowUp(state: FollowUpState): boolean`(`turnsSinceAsk >= FOLLOW_UP_MIN_TURNS`;初始状态 `turnsSinceAsk` 为 `FOLLOW_UP_MIN_TURNS`)
  - `listAskable(people: Person[], state: FollowUpState, now: number): { key: string; label: string }[]`(me 和最近的人的空字段,去掉 declined、user、`count >= FIELD_MAX_ASKS` 且距 `lastAt` 未满 `FIELD_ASK_COOLDOWN_MS` 的;冷却满了计数归零可再列;label 如 `你的职业`、`小雨的年龄`)
  - `buildFollowUpPrompt(askable): string | undefined`(空列表返回 `undefined`)
  - `recordTurn(state, askedKeys: string[], now): FollowUpState`(问了 → `turnsSinceAsk = 0` 并累计对应 key;没问 → `turnsSinceAsk + 1`)

- [ ] **Step 1: 写失败的测试**

`peoplePrompt.test.ts`:`'lists my filled fields and recent notes'`、`'lists recent people with aliases and relation'`、`'leaves out people not mentioned for over seven days'`、`'caps people at fifteen'`、`'lists declined fields under 不要问'`、`'returns empty when nothing is known'`。

`followUp.test.ts`:
- `'allows a follow-up only after ten turns'`
- `'recordTurn resets the counter when something was asked'`
- `'lists empty fields of me and recent people, not declined or user fields'`
- `'stops listing a field asked twice, for seven days'`
- `'prompt says to ask only when the topic fits, one at a time, and to write the asked tag'`:`buildFollowUpPrompt([{key:'me.occupation', label:'你的职业'}])` 包含 `你的职业`、`me.occupation`、`<asked>`、`不相关就别问`、`一次最多问一个`

`parseVRMAction` 测试追加:`'reads asked keys'`(`<asked>me.occupation</asked>` → `askedKeys: ['me.occupation']`),以及 `<asked>` 不出现在 `cleanText` 里。

- [ ] **Step 2: 运行确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people src/utils/parseVRMAction`
Expected: FAIL

- [ ] **Step 3: 实现**。追问提示词固定文案:

> 下面是你还不知道的关于用户的事。只有当前话题刚好相关时,才像朋友一样顺口问一句,不相关就别问,一次最多问一个,不要像填表。问了的话,在回复最后另起一行写 <asked>编号</asked>,这一行不会被读出来。

  后面逐行列 `编号(label)`。`useAIConversationFlow`:每回合读 `FollowUpState`,`canFollowUp` 时 `followUpContext = buildFollowUpPrompt(listAskable(...))`;回复后 `recordTurn(state, result.askedKeys, now)` 并保存。

- [ ] **Step 4: 运行确认通过**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: 全绿;tsc 干净

- [ ] **Step 5: Commit**

```bash
git add EmoMate/src
git commit -m "feat(EmoMate): put people into the prompt and let her ask now and then"
```

---

### Task 6: "人物"页面和文档

**Files:**
- Create: `EmoMate/src/screens/PeopleScreen.tsx`、`PersonDetailScreen.tsx`
- Create: `EmoMate/src/components/people/FieldRow.tsx`、`PhotoStrip.tsx`
- Modify: `EmoMate/src/screens/index.ts`、`EmoMate/App.tsx`(注册 `People`、`PersonDetail`)、`EmoMate/src/types/navigation.ts`(`People: undefined; PersonDetail: { personId: string }`)、`EmoMate/src/components/Header.tsx`(菜单在"观察记录"后加"人物")
- Modify: `EmoMate/docs/MEMORY_SYSTEM.md`、`EmoMate/docs/README.md`(如需)、`EmoMate/CLAUDE.md`(Key systems 的 Memory 一行提到人物表与"人物"页面)

**Interfaces:**
- Consumes: Task 1 的 `usePeopleStore` 全部 actions、`fields.ts`;Task 2 的 `mergeInto`

- [ ] **Step 1: 实现列表页**:按设计文档草图;"我"在最上(头像、称呼、职业 · 婚姻状况),下面"相关的人 (N)"按 `updatedAt` 倒序,每行头像(没有则 `?`)、称呼 · 关系;底部"＋ 添加"弹出输入称呼和关系。

- [ ] **Step 2: 实现详情页**:照片横条(长按确认后 `removePhoto`);字段按 `fieldsFor` 列出,显示值或"还不知道"/"不想说 🔒",右侧"AI记的"/"你改的";点一下进入编辑(列表字段用逗号分隔输入),保存调 `setFieldByUser`,提供"清空"和"不想说";称呼行显示别名;笔记列表(✕ 删除)和"＋ 添加笔记";右上 ⋯:删除这个人(确认对话框;`'me'` 无此项)、"合并到…"(选择其他人,确认后 `mergeInto` 并返回列表)。样式沿用 `ObservationTimelineScreen` 的 NativeWind 写法。

- [ ] **Step 3: 文档**:`MEMORY_SYSTEM.md` 增加人物表、提取改动清单、分析位置、追问、头像、页面的说明(以设计文档为准,不写完成度)。

- [ ] **Step 4: 验证**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: 全绿;tsc 干净

- [ ] **Step 5: Commit**

```bash
git add EmoMate/src EmoMate/App.tsx EmoMate/docs EmoMate/CLAUDE.md
git commit -m "feat(EmoMate): add the people screens to view and correct what she knows"
```

---

### Task 7: 整体验证与真机

- [ ] **Step 1: 自动检查**

Run: `cd EmoMate && npx jest && npx tsc --noEmit && npx expo export --platform ios --output-dir <临时目录>`
Expected: 全部通过,导出成功

- [ ] **Step 2: 真机验证(合并前必须,用户执行)**:设计文档"真机验证"一节的 9 项,另加:首次启动后"人物"页面里"我"带着旧资料的名字和职业(迁移);`createImageFaceDetector` 在真机上能检测出照片里的脸(介绍一个人后详情页出现头像)。

- [ ] **Step 3: 结果记录**:真机结果写进设计文档末尾"真机验证结果"一节并提交。
