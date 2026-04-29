# VRMA Motion Accuracy & Idle Transition Fix — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix two VRMA animation bugs: (1) "假装生气" triggers no motion despite an `angry` VRMA clip existing; (2) VRMA clips end with an abrupt snap back to idle instead of a smooth 0.5 s bone interpolation.

**Architecture:** Problem 1 is three coordinated changes — AI prompt, parser whitelist, and emotion router — so "假装生气" reliably dispatches the `angry` VRMA clip even if the AI uses the emotion format instead of the motion format. Problem 2 is a self-contained change inside `ExpressionController.tsx` that captures bone positions at VRMA end and lerps them to idle's initial pose before activating the idle loop.

**Tech Stack:** TypeScript, React Native (EmoMate), React Three Fiber + @pixiv/three-vrm (character web app).

**Design Spec:** `EmoMate/docs/superpowers/specs/2026-04-29-vrma-motion-fixes-design.md`

---

## File Map

| File | Change |
|------|--------|
| `EmoMate/src/constants/ai.ts` | Extend `# 🕺 动作指令格式` block to cover roleplay requests; add angry example |
| `EmoMate/src/utils/parseVRMAction.ts` | Add `'anger'` to `VALID_EMOTIONS` |
| `EmoMate/src/capabilities/motion/MotionCoordinator.ts` | Short-circuit `anger` in `onAIAction` → call `onAIMotion('angry')` |
| `character/app/components/ExpressionController.tsx` | Add `vrmaReturn` ref + `captureCurrentBones` + transition block in `useFrame` + cancel on new commands |

---

## Task 1 — Fix Problem 1: prompt, parser, and emotion router

**Files:**
- Modify: `EmoMate/src/constants/ai.ts` (line ~278 and ~293)
- Modify: `EmoMate/src/utils/parseVRMAction.ts` (line 13–15)
- Modify: `EmoMate/src/capabilities/motion/MotionCoordinator.ts` (line ~212)

### Step 1.1 — Update motion trigger rules in AI prompt

Open `EmoMate/src/constants/ai.ts`. The `# 🕺 动作指令格式` block starts around line 276.

Replace the trigger sentence and rule line:

**Old text (find exactly):**
```
当用户要求你做动作、摆姿势或展示时，在回复**前**插入 motion <action> 标签：

<action>{"motion":"spin"}</action>好的，转一圈给你看！
<action>{"motion":"v_sign"}</action>这样可以吗？
```

**New text:**
```
当用户要求你做动作、摆姿势、展示，或者要求你"假装"某种情绪/状态时，在回复**前**插入 motion <action> 标签：

<action>{"motion":"spin"}</action>好的，转一圈给你看！
<action>{"motion":"v_sign"}</action>这样可以吗？
<action>{"motion":"angry"}</action>哼，那我就生气一下好了！
```

Then find and replace the rule line at the end of the block:

**Old text (find exactly):**
```
动作规则：每次回复最多使用 1 个 motion 标签；同一回复中不得同时使用 motion 和 emotion 标签；仅当用户明确要求某个动作或姿势时才使用。
```

**New text:**
```
动作规则：每次回复最多使用 1 个 motion 标签；同一回复中不得同时使用 motion 和 emotion 标签；用户明确要求动作、姿势，或者要求"假装X"时使用。
```

- [ ] Make both edits to `ai.ts`.

### Step 1.2 — Add `anger` to VALID_EMOTIONS

Open `EmoMate/src/utils/parseVRMAction.ts`. Locate `VALID_EMOTIONS` (line ~13).

**Old:**
```typescript
const VALID_EMOTIONS = new Set<string>([
  'joy', 'laugh', 'surprise', 'shy', 'sad', 'excited', 'thinking', 'trust',
]);
```

**New:**
```typescript
const VALID_EMOTIONS = new Set<string>([
  'joy', 'laugh', 'surprise', 'shy', 'sad', 'excited', 'thinking', 'trust', 'anger',
]);
```

- [ ] Make the edit.

### Step 1.3 — Route `anger` emotion to VRMA `angry` in MotionCoordinator

Open `EmoMate/src/capabilities/motion/MotionCoordinator.ts`. Locate `onAIAction` (line ~212).

**Old:**
```typescript
  onAIAction(emotion: string): void {
    if (isTTSActive(_state) || _state === 'Thinking') {
      _pending = emotion;
    } else {
      _state = { tag: 'PostTTS_Emotion', emotion };
      playEmotionThenIdle(emotion);
    }
  },
```

**New:**
```typescript
  onAIAction(emotion: string): void {
    if (emotion === 'anger') {
      // Dispatch the dedicated angry VRMA clip instead of the stale surprised preset
      motionCoordinator.onAIMotion('angry');
      return;
    }
    if (isTTSActive(_state) || _state === 'Thinking') {
      _pending = emotion;
    } else {
      _state = { tag: 'PostTTS_Emotion', emotion };
      playEmotionThenIdle(emotion);
    }
  },
```

Note: `onAIMotion` is on the same `motionCoordinator` object. Since the object is the one being defined, call it as `motionCoordinator.onAIMotion('angry')` — the object is already bound by the time this method is called at runtime.

- [ ] Make the edit.

### Step 1.4 — TypeScript check (EmoMate)

```bash
cd /Users/yaonangu/Local_doc/GitHub/video-chat/EmoMate && npx tsc --noEmit
```

Expected: no errors.

- [ ] Run and confirm clean.

### Step 1.5 — Commit

```bash
git add EmoMate/src/constants/ai.ts \
        EmoMate/src/utils/parseVRMAction.ts \
        EmoMate/src/capabilities/motion/MotionCoordinator.ts
git commit -m "fix: route anger emotion to VRMA angry clip; extend motion prompt to cover roleplay"
```

- [ ] Commit.

### Step 1.6 — Manual smoke test

Start EmoMate in debug mode (`SHOW_TEST_COMPONENTS=true npx expo start`) and the character server (`cd character && npm run dev`).

Say to the AI: **"你能假装生气吗"**

Expected:
- AI replies with angry-sounding text
- Character plays the `angry` VRMA clip (full-body angry animation)
- No crash, no "no motion" result

- [ ] Confirm motion fires.

---

## Task 2 — Fix Problem 2: smooth VRMA → idle bone interpolation

**Files:**
- Modify: `character/app/components/ExpressionController.tsx`

All changes are inside this one file. The file uses React Three Fiber's `useFrame` hook, a `VRMAPlayer` instance, and `BoneMap` / `lerpBones` helpers already defined in scope.

### Step 2.1 — Add `vrmaReturn` ref

In `ExpressionController`, locate the existing refs at the top of the component body (around line 142–145, after `vrmaClips` and `currentPriority` refs):

```typescript
  const idleReturnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vrmaPlayer = useRef<VRMAPlayer | null>(null);
  const vrmaClips = useRef<Map<string, THREE.AnimationClip>>(new Map());
  const currentPriority = useRef(0);
```

Add the new ref immediately after `currentPriority`:

```typescript
  const idleReturnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vrmaPlayer = useRef<VRMAPlayer | null>(null);
  const vrmaClips = useRef<Map<string, THREE.AnimationClip>>(new Map());
  const currentPriority = useRef(0);
  const vrmaReturn = useRef<{
    fromBones: BoneMap;
    toBones: BoneMap;
    elapsed: number;
    duration: number;
  } | null>(null);
```

- [ ] Add ref.

### Step 2.2 — Add `captureCurrentBones` helper

Place this function **inside** the component body, right after the `lerpBones` arrow function (around line 198). `BONE_NAME_MAP` and `BoneMap` are already in scope.

```typescript
  const captureCurrentBones = (): BoneMap => {
    const humanoid = vrm.humanoid;
    if (!humanoid) return {};
    const result: Record<string, { x: number; y: number; z: number }> = {};
    for (const name of Object.keys(BONE_NAME_MAP)) {
      const bone = humanoid.getNormalizedBoneNode(name as any);
      if (bone) {
        result[name] = { x: bone.rotation.x, y: bone.rotation.y, z: bone.rotation.z };
      }
    }
    return result as BoneMap;
  };
```

- [ ] Add helper.

### Step 2.3 — Update `playVRMA` handler

In the `handleMessage` switch inside the `useEffect`, locate the `case 'playVRMA':` block (around line 302):

**Old:**
```typescript
        case 'playVRMA': {
          const motionData = cmd.data as { name: VRMAMotionName };
          const clip = vrmaClips.current.get(motionData.name);
          if (!clip || !vrmaPlayer.current) break;
          presetState.current = { name: null, elapsed: 0, loop: false };
          vrmaPlayer.current.play(clip, () => {
            presetState.current = { name: 'idle', elapsed: 0, loop: true };
          });
          break;
        }
```

**New:**
```typescript
        case 'playVRMA': {
          const motionData = cmd.data as { name: VRMAMotionName };
          const clip = vrmaClips.current.get(motionData.name);
          if (!clip || !vrmaPlayer.current) break;
          vrmaReturn.current = null; // cancel any in-progress return transition
          presetState.current = { name: null, elapsed: 0, loop: false };
          vrmaPlayer.current.play(clip, () => {
            // After stopAllAction(), bones still hold the VRMA final-frame values.
            // Start a smooth interpolation to idle instead of snapping.
            const toBones = (MOTION_PRESETS.idle.keyframes[0].bones ?? {}) as BoneMap;
            vrmaReturn.current = {
              fromBones: captureCurrentBones(),
              toBones,
              elapsed: 0,
              duration: 0.5,
            };
            presetState.current = { name: null, elapsed: 0, loop: false };
          });
          break;
        }
```

- [ ] Make the edit.

### Step 2.4 — Cancel `vrmaReturn` on new commands

In the same `handleMessage` switch, add `vrmaReturn.current = null;` to three existing cases so a new command always wins:

**`case 'playPreset':`** — add one line at the very start of the case body, before the priority check:

```typescript
        case 'playPreset': {
          vrmaReturn.current = null;
          if (CMD_PRIORITY.playPreset < currentPriority.current) break;
          // ...rest unchanged
```

**`case 'playPose':`** — add one line right after the opening brace:

```typescript
        case 'playPose': {
          vrmaReturn.current = null;
          if (cmd.data.blendShapes) {
          // ...rest unchanged
```

**`case 'stopAll':`** — add one line right after the `case` statement:

```typescript
        case 'stopAll':
          vrmaReturn.current = null;
          presetState.current = { name: 'idle', elapsed: 0, loop: true };
          // ...rest unchanged
```

- [ ] Add cancel lines to all three cases.

### Step 2.5 — Add transition block in `useFrame`

In `useFrame`, locate the comment `// ── Preset animation` (around line 387). Insert the new transition block **immediately before** `presetBlendShapeActive.current = false;`:

**Old (the two lines that mark the spot):**
```typescript
    // ── Preset animation ──────────────────────────────────────────────────
    // Reset preset blendShape tracking; will be set true below if active.
    presetBlendShapeActive.current = false;
```

**New:**
```typescript
    // ── VRMA → idle smooth return ─────────────────────────────────────────
    if (vrmaReturn.current) {
      const tr = vrmaReturn.current;
      tr.elapsed += delta;
      const t = easings.easeInOut(Math.min(tr.elapsed / tr.duration, 1));
      applyBones(lerpBones(tr.fromBones, tr.toBones, t));
      if (t >= 1) {
        vrmaReturn.current = null;
        presetState.current = { name: 'idle', elapsed: 0, loop: true };
      }
    }

    // ── Preset animation ──────────────────────────────────────────────────
    // Reset preset blendShape tracking; will be set true below if active.
    presetBlendShapeActive.current = false;
```

Why this placement: the transition calls `applyBones()` directly. The Three.js mixer (`vrmaPlayer.update`) runs after this block, but since `stopAllAction()` was already called at VRMA end, the mixer has no active actions and will not override these bone values.

- [ ] Add the transition block.

### Step 2.6 — TypeScript check (character)

```bash
cd /Users/yaonangu/Local_doc/GitHub/video-chat/character && npm run typecheck
```

Expected: no errors.

- [ ] Run and confirm clean.

### Step 2.7 — Commit

```bash
git add character/app/components/ExpressionController.tsx
git commit -m "fix: smooth VRMA to idle bone interpolation (0.5s transition)"
```

- [ ] Commit.

### Step 2.8 — Manual smoke test

With both servers running, use the **VRMA Motion** debug section in FunctionMonitor (expand it, tap any motion button).

Test each of the 8 VRMA clips:

| Clip | Expected end behaviour |
|------|-----------------------|
| 全身照 | Smoothly returns to idle breathing |
| 问候 | Smoothly returns to idle |
| V字 | Smoothly returns to idle |
| 拍照 | Smoothly returns to idle |
| 旋转 | Smoothly returns to idle |
| 模特 | Smoothly returns to idle |
| 蹲姿 | Smoothly returns to idle |
| 愤怒 | Smoothly returns to idle |

- [ ] Confirm all 8 clips transition smoothly (no snap).

Also test that a new command during the return transition cancels it cleanly:
1. Tap 全身照 → immediately tap 问候 before return starts
2. Expected: 问候 plays from the interrupted position, no visual glitch

- [ ] Confirm interruption works.

---

## Completion Checklist

- [ ] Task 1 committed and "假装生气" fires angry VRMA
- [ ] Task 2 committed and all 8 VRMA clips return to idle smoothly
- [ ] `npx tsc --noEmit` passes in EmoMate
- [ ] `npm run typecheck` passes in character
