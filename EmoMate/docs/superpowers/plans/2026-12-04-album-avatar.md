# 从相册添加头像 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the person detail screen, pick photos from the library and save them as avatars under the existing rules.

**Architecture:** Pure helpers (pick limit, result copy) in `capabilities/people/albumAvatar.ts`; the native picker call in `albumPicker.ts`; each picked photo goes through the existing `savePersonPhoto`. UI: a "＋ 从相册添加" entry in `PhotoStrip`, wired in `PersonDetailScreen`.

**Tech Stack:** expo-image-picker 58.0.10 (PHPicker on iOS), jest-expo.

**Spec:** `docs/superpowers/specs/2026-12-04-album-avatar-design.md`

## Global Constraints

- Max photos per person: `MAX_PHOTOS_PER_PERSON` (5), unchanged.
- Main user: `requireSingleFace: true`; others: any photo with ≥1 clear face, multi-face kept as group.
- Full message copy: "已满 5 张,长按删除一张再添加"
- Result copy: "添加了 N 张" / "添加了 N 张,M 张没找到清楚的正脸" / "M 张都没找到清楚的正脸"
- Code comments in English. Commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- Cancel in the picker: no alert, nothing saved (picker returns `canceled: true`).
- Huge or HEIC library photos: `savePersonPhoto` resizes to 768 px height via ImageManipulator, which reads HEIC on iOS.
- Main user with a group photo: `saveSelfAvatar`-style single-face rule must apply (pass `requireSingleFace` when `personId === ME_ID`).
- Picking while a save is running: button disabled while busy.
- Person already full: picker is never opened (limit 0 → alert).

---

### Task 1: Pure helpers

**Files:**
- Create: `src/capabilities/people/albumAvatar.ts`, `src/capabilities/people/albumAvatar.test.ts`
- Modify: `src/capabilities/people/index.ts` (export both)

**Interfaces:**
- Produces: `albumPickLimit(photoCount: number): number` (= max(0, 5 − count)); `albumAddSummary(saved: number, failed: number): string`; `ALBUM_FULL_MESSAGE: string`.

- [ ] Write tests: limit 0→5, 3→2, 5→0, 7→0; summary (2,0)→"添加了 2 张", (1,1)→"添加了 1 张,1 张没找到清楚的正脸", (0,2)→"2 张都没找到清楚的正脸"; `ALBUM_FULL_MESSAGE` equals the copy above.
- [ ] Run `npx jest src/capabilities/people/albumAvatar.test.ts` → FAIL (module missing).
- [ ] Implement.
- [ ] Run again → PASS. Commit.

### Task 2: Picker and screen wiring

**Files:**
- Modify: `package.json` (`npx expo install expo-image-picker`), `app.config.ts` (add `'expo-image-picker'` plugin with `photosPermission` text 兰兰需要读取你选择的照片作为人物头像)
- Create: `src/capabilities/people/albumPicker.ts`
- Modify: `src/components/people/PhotoStrip.tsx`, `src/screens/PersonDetailScreen.tsx`

**Interfaces:**
- Consumes: Task 1 helpers; `savePersonPhoto(personId, uri, null, { requireSingleFace })`.
- Produces: `pickAlbumPhotos(limit: number): Promise<string[]>` (uris; `[]` on cancel; `mediaTypes: ['images']`, `allowsMultipleSelection: limit > 1`, `selectionLimit: limit`, `quality: 1`); `addAlbumPhotos(personId: string, photoCount: number): Promise<string | null>` (alert text, null when nothing to say). `PhotoStrip` gets optional `onAdd?: () => void` and `adding?: boolean`.

- [ ] Install, add plugin, implement `albumPicker.ts` (saves sequentially).
- [ ] PhotoStrip: "＋ 从相册添加" tile at the end of the strip, and a text button under the empty-state hint; disabled while `adding`.
- [ ] PersonDetailScreen: `onAdd` → if limit 0 alert `ALBUM_FULL_MESSAGE`; else run, set busy, alert the summary.
- [ ] `npx tsc --noEmit` clean, `npx jest` all pass, `npx expo config --type introspect | grep image-picker` shows the plugin. Commit.
- [ ] Update `docs/MEMORY_SYSTEM.md` avatar section with one line on library photos. Commit.

### Task 3 (design change 2026-12-04): crop before saving

- [ ] Tests: replace `albumAddSummary` with `albumAddMessage(saved: boolean): string` → true: "添加好了", false: "框里没找到清楚的正脸,换一张或把脸框大一点". Run → FAIL.
- [ ] Implement; `pickAlbumPhotos` becomes `pickAlbumPhoto(): Promise<string | null>` with `allowsEditing: true`, `aspect: [1, 1]`, no multi-select; `addAlbumPhotos(personId, limit)` → `addAlbumPhoto(personId)`. Screen keeps the full check via `albumPickLimit`.
- [ ] tsc + jest pass; update the MEMORY_SYSTEM.md line; commit.

