/** Which camera is currently active */
export type CameraPosition = 'front' | 'back';

/**
 * Why a photo was taken. New photos are only 'keyword', 'asked' or 'introduce';
 * the other values remain for entries persisted by earlier versions.
 */
export type MomentTrigger = 'flip' | 'occlusion' | 'back-camera-utterance' | 'keyword' | 'asked' | 'introduce';
