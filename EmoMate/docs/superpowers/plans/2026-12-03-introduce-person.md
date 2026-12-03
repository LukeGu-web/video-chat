# 介绍人物时当场建档 实施计划

**Spec:** `docs/superpowers/specs/2026-12-03-introduce-person-design.md`

### Task 1:标签里的新人物和照片(纯逻辑,TDD)
- `profileEntriesToOps(entries, people, momentId?)`:`new`/`newN` → 先出 `add_person`(tempId 同名,name 缺省用 relation),再出它的 `set_field`;`X.photo=1` 收集,恰好一个非 me 的人且有 momentId → `attach_photo`。
- `applyMemoryOps` 的 `add_person`:重名但两边都有关系且关系不同 → 新建。
- 测试:新人物、无名用关系、photo 只标一个才挂、标两个不挂、标 me 不挂、无 momentId 不挂、重名不同关系新建。

### Task 2:接线、提示词、提取规则
- `buildProfileTagRules` 加 new 和 photo 说明(测试含 `new.name`、`photo=1`)。
- `peopleStore.applyAiOps` 返回 `AppliedChanges['photos']`;流程里对每个调用 `attachMomentPhoto`,传入这一回合的 `momentId`。
- `attachMomentPhoto`:照片已挂给任何人就跳过。
- 提取提示词改两条规则;更新 `docs/MEMORY_SYSTEM.md`。
- 验证:`npx jest && npx tsc --noEmit`。
