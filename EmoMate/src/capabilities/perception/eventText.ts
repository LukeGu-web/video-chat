import type { EmotionType } from '../../types/emotion';
import { COCO_ZH } from './cocoLabelsZh';
import type { PerceptionEventDraft } from './types';

export const EMOTION_ZH: Record<EmotionType, string> = {
  joy: '开心',
  sadness: '难过',
  anger: '生气',
  fear: '害怕',
  surprise: '惊讶',
  disgust: '嫌弃',
  trust: '放松',
  anticipation: '期待',
  neutral: '平静',
};

/**
 * How an emotion reads after "看起来". Facial sadness is the least certain reading of the
 * emotion model, so it is worded softly.
 */
export function moodPhrase(emotion: EmotionType): string {
  return emotion === 'sadness' ? '好像有点难过' : EMOTION_ZH[emotion];
}

/** Chinese one-line description of a perception event for the observation log */
export function describeEvent(draft: PerceptionEventDraft, nameOf: (faceLabel: string) => string): string {
  const name = nameOf(draft.faceLabel ?? '');
  const object = COCO_ZH[draft.objectLabel ?? ''] ?? draft.objectLabel ?? '';
  switch (draft.type) {
    case 'person-appeared':
      return `${name}出现了`;
    case 'person-left':
      return `${name}离开了`;
    case 'emotion-changed': {
      const emotion = draft.emotion ? moodPhrase(draft.emotion) : '';
      return draft.subjectKey === 'me' ? `你看起来${emotion}` : `${name}看起来${emotion}`;
    }
    case 'object-appeared':
      return `画面里多了${object}`;
    case 'object-gone':
      return `${object}不见了`;
    case 'camera-flipped':
      return `切到了${draft.position === 'front' ? '前置' : '后置'}摄像头`;
  }
}
