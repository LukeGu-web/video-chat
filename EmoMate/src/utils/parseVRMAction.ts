import { VRMAMotionName } from '../types/vrm';
import { findToolCallPartialStart, stripCompleteToolCalls } from './stripToolCallText';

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

// Paired tags that are never spoken or shown: VRM actions, observation and follow-up bookkeeping
const HIDDEN_TAGS = ['action', 'observation', 'mentioned', 'asked', 'profile', 'seen'] as const;
const HIDDEN_BLOCK_REGEX = /<(action|observation|mentioned|asked|profile|seen)>[\s\S]*?<\/\1>/g;

/**
 * Returns the index where an incomplete hidden tag begins, or -1.
 * Covers an unclosed `<action>`/`<observation>`/`<mentioned>` block and a chunk that
 * ends mid-way through an opening tag (e.g. "<obs"), which would otherwise leak into TTS.
 */
export function findPartialTagStart(text: string): number {
  let start = -1;
  const consider = (index: number) => {
    if (index !== -1 && (start === -1 || index < start)) start = index;
  };
  for (const name of HIDDEN_TAGS) {
    const openTag = `<${name}>`;
    const open = text.lastIndexOf(openTag);
    if (open !== -1 && text.indexOf(`</${name}>`, open) === -1) consider(open);
    for (let len = openTag.length - 1; len >= 1; len--) {
      if (text.endsWith(openTag.slice(0, len))) {
        consider(text.length - len);
        break;
      }
    }
  }
  consider(findToolCallPartialStart(text));
  return start;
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
  let stripped = stripCompleteToolCalls(text.replace(HIDDEN_BLOCK_REGEX, ''));

  const partialStart = findPartialTagStart(stripped);
  const hasPartialTag = partialStart !== -1;
  if (hasPartialTag) stripped = stripped.slice(0, partialStart);
  const cleanText = stripped.trim();

  return { intent, cleanText, hasPartialTag };
}

export interface HiddenTags {
  /** One-sentence observation the model wrote about the attached photo */
  observation: string | null;
  /** Labels (e.g. "o1") of earlier observations the reply brought up */
  mentionedLabels: string[];
  /** Follow-up question keys (e.g. "me.occupation") the reply asked about */
  askedKeys: string[];
  /** Profile field updates from the user's sentence, e.g. "me.name=Luke" or "me.likes+=猫" */
  profileEntries: string[];
  /** Face labels (e.g. "f1") of people in view the reply talked about */
  seenLabels: string[];
}

/** Reads the observation bookkeeping tags from a complete raw reply */
export function parseHiddenTags(raw: string): HiddenTags {
  let observation: string | null = null;
  for (const match of raw.matchAll(/<observation>([\s\S]*?)<\/observation>/g)) {
    const text = match[1].trim();
    observation = text || null;
  }
  const labels: string[] = [];
  for (const match of raw.matchAll(/<mentioned>([\s\S]*?)<\/mentioned>/g)) {
    for (const part of match[1].split(/[,，\s]+/)) {
      const label = part.trim();
      if (label && !labels.includes(label)) labels.push(label);
    }
  }
  const askedKeys: string[] = [];
  for (const match of raw.matchAll(/<asked>([\s\S]*?)<\/asked>/g)) {
    for (const part of match[1].split(/[,，\s]+/)) {
      const key = part.trim();
      if (key && !askedKeys.includes(key)) askedKeys.push(key);
    }
  }
  const profileEntries: string[] = [];
  for (const match of raw.matchAll(/<profile>([\s\S]*?)<\/profile>/g)) {
    for (const part of match[1].split(/[;；\n]+/)) {
      const item = part.trim();
      if (item) profileEntries.push(item);
    }
  }
  const seenLabels: string[] = [];
  for (const match of raw.matchAll(/<seen>([\s\S]*?)<\/seen>/g)) {
    for (const part of match[1].split(/[,，\s]+/)) {
      const label = part.trim();
      if (label && !seenLabels.includes(label)) seenLabels.push(label);
    }
  }
  return { observation, mentionedLabels: labels, askedKeys, profileEntries, seenLabels };
}
