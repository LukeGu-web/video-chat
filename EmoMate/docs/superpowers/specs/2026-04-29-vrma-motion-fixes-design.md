# Design: VRMA Motion Accuracy & Idle Transition Fix

**Date**: 2026-04-29  
**Status**: Approved

## Problem Summary

Two independent bugs degrade the VRMA animation experience:

1. **Motion accuracy**: When user says "假装生气", AI replies with angry text but no motion fires. Also, `anger` emotion routes to `surprised` preset (a stale fallback from before the `angry` VRMA clip existed).
2. **Abrupt idle return**: After any VRMA clip ends, the character snaps instantly to idle pose instead of smoothly transitioning.

---

## Problem 1 — Motion Accuracy

### Root Cause

**A. Prompt does not cover roleplay requests**

`ai.ts` motion rules say: "仅当用户明确要求某个动作或姿势时才使用". When a user says "假装生气", the AI does not interpret this as requesting a physical action/pose, so it generates no `<action>` tag at all.

**B. `anger` missing from VALID_EMOTIONS whitelist**

`parseVRMAction.ts` silently drops `<action>{"emotion":"anger"}` because `anger` is not in `VALID_EMOTIONS`. So even if the AI tried the emotion format, the tag would be discarded.

**C. Stale emotion→preset routing**

`MotionCoordinator.EMOTION_PRESET` maps `anger → 'surprised'` — a fallback written before the `angry` VRMA clip was added. Anger now has a dedicated VRMA clip that should be used instead.

### Fix Design

#### Fix A — Update AI Prompt (`EmoMate/src/constants/ai.ts`)

Extend the motion trigger description to cover roleplay/pretend scenarios. Add one concrete example for angry roleplay.

**Change**: In `createPersonalitySystemPrompt()`, replace the motion rules block:

```
当用户要求你做动作、摆姿势或展示时，在回复**前**插入 motion <action> 标签
...
动作规则：...仅当用户明确要求某个动作或姿势时才使用。
```

With:

```
当用户要求你做动作、摆姿势、展示，或者要求你"假装"某种情绪/状态时，在回复**前**插入 motion <action> 标签：

<action>{"motion":"angry"}</action>哼，那我就生气一下好了！
<action>{"motion":"greeting"}</action>好的，打个招呼~
<action>{"motion":"v_sign"}</action>这样可以吗？

可用的 motion 值：（保持原列表不变）

动作规则：每次回复最多使用 1 个 motion 标签；同一回复中不得同时使用 motion 和 emotion 标签；用户明确要求动作、姿势，或者要求"假装X"时使用。
```

#### Fix B — Add `anger` to VALID_EMOTIONS (`EmoMate/src/utils/parseVRMAction.ts`)

```typescript
const VALID_EMOTIONS = new Set<string>([
  'joy', 'laugh', 'surprise', 'shy', 'sad', 'excited', 'thinking', 'trust', 'anger',
]);
```

#### Fix C — Route `anger` emotion to VRMA `angry` (`EmoMate/src/capabilities/motion/MotionCoordinator.ts`)

In `onAIAction()`, before the existing TTS-queue logic, short-circuit for `anger`:

```typescript
onAIAction(emotion: string): void {
  if (emotion === 'anger') {
    // Dispatch VRMA angry clip instead of the stale surprised preset
    this.onAIMotion('angry');
    return;
  }
  // ...existing logic
}
```

`EMOTION_PRESET` keeps `anger: 'surprised'` as a dead fallback (never reached now), so no other call sites break.

---

## Problem 2 — Abrupt Idle Return

### Root Cause

`VRMAPlayer.play()` finish handler calls `mixer.stopAllAction()` then `onFinish()`. `onFinish()` immediately sets `presetState = idle`. On the very next animation frame, idle's `applyBones()` jumps bones from the VRMA final pose to idle initial pose — one-frame snap.

### Fix Design: Bone Interpolation in `ExpressionController`

**Key insight**: after `mixer.stopAllAction()`, Three.js leaves bone rotation values at the last-computed VRMA frame. We can read them, then smoothly lerp to idle's initial bone positions over 0.5 s before activating the idle loop.

No changes needed to `VRMAPlayer.ts`.

#### New state ref (`character/app/components/ExpressionController.tsx`)

```typescript
const vrmaReturn = useRef<{
  fromBones: BoneMap;
  toBones: BoneMap;
  elapsed: number;
  duration: number;
} | null>(null);
```

#### Helper: `captureCurrentBones`

Reads rotation from each VRM humanoid bone that the preset system drives (the keys of `BONE_NAME_MAP`):

```typescript
function captureCurrentBones(vrm: VRM): BoneMap {
  const humanoid = vrm.humanoid;
  if (!humanoid) return {};
  const result: Partial<Record<string, { x: number; y: number; z: number }>> = {};
  for (const name of Object.keys(BONE_NAME_MAP)) {
    const bone = humanoid.getNormalizedBoneNode(name as any);
    if (bone) {
      result[name] = { x: bone.rotation.x, y: bone.rotation.y, z: bone.rotation.z };
    }
  }
  return result as BoneMap;
}
```

#### Modified `playVRMA` handler

```typescript
case 'playVRMA': {
  const clip = vrmaClips.current.get(cmd.data.name);
  if (!clip || !vrmaPlayer.current) break;
  vrmaReturn.current = null;                         // cancel any in-progress return
  presetState.current = { name: null, elapsed: 0, loop: false };
  vrmaPlayer.current.play(clip, () => {
    // bones are still at VRMA final pose here (stopAllAction keeps last values)
    const toBones = (MOTION_PRESETS.idle.keyframes[0].bones ?? {}) as BoneMap;
    vrmaReturn.current = {
      fromBones: captureCurrentBones(vrm),
      toBones,
      elapsed: 0,
      duration: 0.5,
    };
    presetState.current = { name: null, elapsed: 0, loop: false }; // idle delayed
  });
  break;
}
```

#### Cancel return on any new command

In `playPreset`, `playPose`, and `stopAll` handlers, add:
```typescript
vrmaReturn.current = null;
```

#### `useFrame` — transition block (runs before the preset block)

```typescript
// VRMA → idle smooth return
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
```

This block runs **before** the preset block, so while the return is active the preset block is skipped (because `preset.name` is null). After t=1, idle takes over naturally.

---

## Files Changed

| File | Change |
|------|--------|
| `EmoMate/src/constants/ai.ts` | Extend motion trigger rules to cover roleplay requests; add angry example |
| `EmoMate/src/utils/parseVRMAction.ts` | Add `anger` to `VALID_EMOTIONS` |
| `EmoMate/src/capabilities/motion/MotionCoordinator.ts` | Route `anger` → `onAIMotion('angry')` in `onAIAction` |
| `character/app/components/ExpressionController.tsx` | Add `vrmaReturn` ref, `captureCurrentBones` helper, transition block in `useFrame`, cancel on new commands |

---

## What Does NOT Change

- `VRMAPlayer.ts` — no changes needed; `stopAllAction` behavior relied upon by bone capture
- `motionMapper.ts` — text-pattern analysis system left as-is (not in the dispatch path; out of scope)
- Existing emotion→preset routing for all emotions other than `anger`
- VRMA clip manifest or asset files
