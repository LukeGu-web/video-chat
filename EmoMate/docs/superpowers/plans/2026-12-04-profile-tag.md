# `<profile>` 标签 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 用户这句话里有资料字段信息时,通过回复里的 `<profile>` 隐藏标签立刻更新人物表。

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-04-profile-tag-design.md`

## Global Constraints

- 同人物记忆计划:中文交流、英文注释、先写测试、commit 末尾 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`、不推送、不派子代理。
- 写入只经 `applyMemoryOps`(不绕过覆盖保护)。

## Review Focus

1. 标签里的值带空格、全角分号或冒号以外的杂字:期望去空白后照常写入,无法解析的条目丢弃。→ Task 1 测试。
2. 列表字段用 `=` 而不是 `+=`:期望按 `、,,` 拆分后整体设置。→ Task 1 测试。
3. 回复被截断,标签没闭合:期望不写表、不读出半截标签。→ Task 1 测试(`parseVRMAction` 的半截标签)。

---

### Task 1: 标签解析与转换

**Files:** `src/utils/parseVRMAction.ts`(+test)、新建 `src/capabilities/people/profileTag.ts`(+test)、`index.ts`

**Interfaces:**
- `HiddenTags.profileEntries: string[]`(每条 `key=value` 或 `key+=value`,已按 `;`、`;`、换行拆分并去空白)
- `profileEntriesToOps(entries: string[], people: Person[]): MemoryOp[]`:`key` 为 `<personId>.<field>`;`+=` 只对列表字段有效,与现有值合并去重;列表字段用 `=` 时按 `、,,` 拆分;无法解析或字段未知的条目丢弃。

测试:`parseHiddenTags` 读出条目;`<profile>` 从 `cleanText` 剥掉、半截时 `hasPartialTag`;转换:单值、追加、列表 `=`、未知字段/格式丢弃。

### Task 2: 提示词与接线

**Files:** `peoplePrompt.ts`(+test)、`useChatAI.ts`、`useAIConversationFlow.ts`、`store/peopleStore.ts`、`docs/MEMORY_SYSTEM.md`

- `formatPeopleBlock` 的人物行带 `[id]`。
- `buildProfileTagRules(): string`:固定说明 + `me` 的字段编号 + "其他人用 [id].字段"。每回合与追问说明一起放进 `followUpContext`。
- `SendMessageResult.profileEntries`;`peopleStore.applyAiOps(ops: MemoryOp[]): void`(`applyMemoryOps` → 写库 → `reload()`);流程在回复后调用。
- 测试:人物行带 id;规则文案包含 `<profile>`、`me.name`、`+=`、`只记用户这句话里明确说出的`。

### Task 3: 验证

`npx jest && npx tsc --noEmit`;真机清单见设计文档。
