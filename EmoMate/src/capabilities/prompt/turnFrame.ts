/** Builds this turn's FrameInput from the live scene and the turn's photo. */
import type { EmotionType } from '../../types/emotion';
import type { CameraPosition } from '../vision/moments/types';
import type { FrameInput } from './frameBlock';

export function buildTurnFrame(args: {
  /** Facts of the live scene; null when the scene is not fresh */
  scene: { camera: CameraPosition; faceEmotion: EmotionType | null; objects: string[]; unrecognizedOthers: number } | null;
  /** Current camera position, used when the scene is stale but a photo was taken */
  position: CameraPosition;
  presentLines?: string;
  photo: FrameInput['photo'];
  lookOffered: boolean;
  /** Ask the main user's name in this reply */
  askName?: boolean;
}): FrameInput {
  const { scene, photo } = args;
  // A photo taken this turn is a picture even when the live scene is stale (user decision)
  const camera = scene?.camera ?? (photo !== null ? args.position : null);
  return {
    camera,
    presentLines: args.presentLines,
    unrecognizedOthers: scene?.unrecognizedOthers ?? 0,
    faceEmotion: scene?.faceEmotion ?? null,
    objects: scene?.objects ?? [],
    photo,
    lookOffered: args.lookOffered,
    ...(args.askName ? { askName: true } : {}),
  };
}
