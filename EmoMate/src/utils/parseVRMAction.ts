import { VRMAMotionName } from '../types/vrm';

export type ActionIntent =
  | { type: 'emotion'; emotion: string }
  | { type: 'motion';  motion: VRMAMotionName };

export interface ParseActionResult {
  intent: ActionIntent | null;
  cleanText: string;
  hasPartialTag: boolean;
}

// 'anger' is kept as a fallback: if the AI emits {"emotion":"anger"} despite the prompt
// directing it to use {"motion":"angry"}, MotionCoordinator.onAIAction() will reroute it.
const VALID_EMOTIONS = new Set<string>([
  'joy', 'laugh', 'surprise', 'shy', 'sad', 'excited', 'thinking', 'trust', 'anger',
]);

const VALID_MOTIONS = new Set<string>([
  'full_pose', 'greeting', 'v_sign', 'photo_pose', 'spin', 'model_pose', 'crouch', 'angry',
]);

const OPEN_TAG = '<action>';
const CLOSE_TAG = '</action>';

/**
 * Returns the index where an incomplete action tag begins, or -1.
 * Covers an unclosed `<action>` block and a chunk that ends mid-way through
 * the opening tag itself (e.g. "<act"), which would otherwise leak into TTS.
 */
export function findPartialTagStart(text: string): number {
  const open = text.lastIndexOf(OPEN_TAG);
  if (open !== -1 && text.indexOf(CLOSE_TAG, open) === -1) return open;
  for (let len = OPEN_TAG.length - 1; len >= 1; len--) {
    if (text.endsWith(OPEN_TAG.slice(0, len))) return text.length - len;
  }
  return -1;
}

export function parseVRMAction(text: string): ParseActionResult {
  let intent: ActionIntent | null = null;

  const completeRegex = /<action>([\s\S]*?)<\/action>/g;
  let match: RegExpExecArray | null;
  while ((match = completeRegex.exec(text)) !== null) {
    try {
      const payload = JSON.parse(match[1].trim()) as Record<string, unknown>;
      if (typeof payload.emotion === 'string' && VALID_EMOTIONS.has(payload.emotion)) {
        intent = { type: 'emotion', emotion: payload.emotion };
      } else if (typeof payload.motion === 'string' && VALID_MOTIONS.has(payload.motion)) {
        intent = { type: 'motion', motion: payload.motion as VRMAMotionName };
      }
    } catch {
      // malformed JSON — discard tag but still strip it from text
    }
  }
  let stripped = text.replace(/<action>[\s\S]*?<\/action>/g, '');

  const partialStart = findPartialTagStart(stripped);
  const hasPartialTag = partialStart !== -1;
  if (hasPartialTag) stripped = stripped.slice(0, partialStart);
  const cleanText = stripped.trim();

  return { intent, cleanText, hasPartialTag };
}
