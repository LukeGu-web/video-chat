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
  /** Current date and time line, see formatNowLine */
  nowLine?: string;
  /** Who is in view (fresh scene only): the main user, other faces and the recognized names among them */
  people?: { meInView: boolean; meName: string | null; presentCount: number; recognizedNames: string[] };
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
    ...(args.nowLine ? { nowLine: args.nowLine } : {}),
    ...(scene && args.people ? peopleFacts(scene, args.people) : {}),
  };
}

/**
 * The main user's presence, and the likely speaker: with the main user out of view and exactly
 * one face in view that is recognized, that person is talking. Voices cannot be told apart, so
 * the voice is taken as coming from the person in view, on either camera (user decision 2026-12-10)
 */
function peopleFacts(
  scene: { unrecognizedOthers: number },
  people: NonNullable<Parameters<typeof buildTurnFrame>[0]['people']>
): Pick<FrameInput, 'mainUser' | 'likelySpeaker'> {
  const sole =
    !people.meInView &&
    scene.unrecognizedOthers === 0 &&
    people.presentCount === 1 &&
    people.recognizedNames.length === 1;
  return {
    mainUser: { inView: people.meInView, name: people.meName },
    ...(sole ? { likelySpeaker: people.recognizedNames[0] } : {}),
  };
}
