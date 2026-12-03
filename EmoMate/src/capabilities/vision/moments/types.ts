/** Which camera is currently active */
export type CameraPosition = 'front' | 'back';

/** Why a photo was taken */
export type MomentTrigger = 'flip' | 'occlusion' | 'back-camera-utterance' | 'keyword' | 'asked' | 'introduce';

/** A photo taken at a visual moment, waiting to be used by an utterance or observed */
export interface CapturedMoment {
  id: string;
  trigger: MomentTrigger;
  capturedAt: number;
  photoUri: string;
  /** Attached to an utterance or observed in the background */
  used: boolean;
}
