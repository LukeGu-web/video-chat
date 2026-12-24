# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working in the `character` project.

## Overview

`character` is a React Router 7 (framework mode, migrated from Remix 2) web app that renders the VRM avatar of 兰兰 (LanLan). It is loaded inside a WebView by the EmoMate React Native app (`../EmoMate`) and is controlled entirely through a message bridge. It has a single route (`app/routes/_index.tsx`, registered in `app/routes.ts`) that mounts `VRMAvatar`.

The renderer is **three.js + @pixiv/three-vrm via @react-three/fiber**. (Earlier versions used PIXI.js + Live2D; that is gone.)

## Stack (verify against `package.json`)

- React Router 7 + Vite 6, React 18, TypeScript
- three 0.187, @react-three/fiber 8, @react-three/drei 9
- @pixiv/three-vrm and @pixiv/three-vrm-animation (VRMA clips)
- Tailwind CSS
- Vercel preset (`vercel.json`, `react-router.config.ts`, `@vercel/react-router`)

## Commands

```bash
npm run dev          # Vite dev server on 0.0.0.0:5174 (reachable from the phone)
npm run build
npm start            # react-router-serve on the built server bundle (run build first)
npm run typecheck
npm run lint
```

EmoMate reaches the page through `HIYORI_VIEW_URL` (legacy variable name) in `../EmoMate/.env`. Phone and computer must be on the same network for local development.

## Source layout

```
app/
├── components/
│   ├── VRMAvatar.tsx          # Canvas, model loading, bridge messages, heartbeat
│   ├── ExpressionController.tsx # blend shapes, bones, presets, VRMA, priority guard
│   ├── LipSyncController.tsx  # viseme playback (text-driven, Chinese TTS)
│   ├── VRMAPlayer.ts          # AnimationMixer wrapper for .vrma clips
│   ├── motionPresets.ts       # hand-written keyframe presets
│   └── vrmaManifest.ts        # VRMA clip name → file path
├── types/vrm-bridge.ts        # command and data types
└── routes/_index.tsx
public/assets/
├── vrm/lanlan.vrm             # the model (stored as plain binary, not Git LFS)
└── vrma/                      # VRMA_01..07.vrma (VRoid free pack) + angry.vrma
```

## Bridge protocol

Commands arrive as JSON strings through the window `message` event (sent by EmoMate via `injectJavaScript`/`postMessage`). Types are in `app/types/vrm-bridge.ts`:

| Command | Purpose |
|---|---|
| `playPreset {name, loop?}` | hand-written keyframe preset |
| `setExpression {blendShapes, duration?, holdDuration?}` | facial expression |
| `playPose {blendShapes?, bones?, duration?, easing?}` | direct pose, auto-returns to idle |
| `playVRMA {name}` | play a VRMA clip |
| `prepareVisemes` / `playVisemes` / `stopVisemes` | lip sync |
| `stopAll`, `ping` | control |

Presets: `idle, speaking, thinking, wave, shy, excited, surprised, happy, laugh, sleepy`.
VRMA clips: `full_pose, greeting, v_sign, photo_pose, spin, model_pose, crouch, angry`.

Messages sent to React Native (`sendToRN`): `vrmReady`, `heartbeat` (every 5 s), `initError`, `cleanup`.

## Behavior notes

- **Priority guard:** `setExpression` (0) < `playPose` (1) < `playPreset` (2). A lower-priority command is ignored while a higher one is playing.
- **Idle return:** after a VRMA clip ends, bones are interpolated back to the idle pose over 0.5 s.
- **Bone clamping:** pose rotations are clamped; tested value ranges for the arms are in the project memory notes (e.g. `rightUpperArm` z: -1.5 hangs down, 1.57 is vertical).
- The model is scaled down and framed upper-body with a transparent background for the mobile layout.
- Orchestration (which command to send when) lives in EmoMate's `MotionCoordinator`, not here.

## Adding things

- **New preset:** add keyframes in `motionPresets.ts`, add the name to `PresetName` in `types/vrm-bridge.ts`, and to the mapping in EmoMate's `motionMapper.ts` / `MotionCoordinator.ts`.
- **New VRMA clip:** put the file in `public/assets/vrma/`, register it in `vrmaManifest.ts`, add the name to `VRMAMotionName` in `../EmoMate/src/types/vrm.ts`, and to the AI prompt rules in `../EmoMate/src/constants/ai.ts`. Making clips from Mixamo: `../EmoMate/docs/VRMA_ANIMATION_GUIDE.md`.
- After replacing the `.vrm` file, increment the `?v=N` query parameter on the model URL in `app/routes/_index.tsx` (Vercel serves `public/` assets as immutable).

## Conventions

- Reply to the user in Chinese; write code comments in English.
- Do not add "completion percentage" or "production-ready" claims to docs.
- `vite.config.ts` still defines `process.env.SHOW_TEST_COMPONENTS`, but no component reads it any more (the old debug panel was removed with the Live2D code).
