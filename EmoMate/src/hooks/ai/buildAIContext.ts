/**
 * AI Context Builder
 *
 * Builds the API request configuration of one main-chat turn:
 * - system prompt from four blocks (fixed, long-term [+RAG], short-term, current frame),
 *   with cache points only on the fixed and long-term blocks
 * - the chat window (last 30 minutes, at most 10 messages) with relative-time prefixes
 *
 * Spec: docs/superpowers/specs/2026-12-07-prompt-restructure-design.md
 *
 * @module buildAIContext
 */

import { expandAssistantMessage } from '../../capabilities/assistant/toolHistory';
import {
  CLAUDE_API_CONFIG,
  getClaudeApiKey,
  getFishAudioApiKey,
  AI_ERROR_MESSAGES,
  getResponseLengthConfig,
  lengthGuidance,
} from '../../constants/ai';
import type { ChatMessage, ChatAIConfig } from '../useChatAI';
import { debugLog } from '../../utils/debug';
import { getRelativeTime } from '../../utils/timeFormat';
import {
  buildFixedBlock,
  buildFrameBlock,
  buildLongTermBlock,
  buildSystemBlocks,
  formatRagSection,
  selectChatWindow,
  type CacheableSystemBlock,
  type FrameInput,
} from '../../capabilities/prompt';

import { formatNowLine } from '../../capabilities/assistant';

export type { CacheableSystemBlock };

export type ConversationType = 'simple' | 'normal' | 'detailed' | 'storytelling';

/**
 * Frame used when the turn has no frame facts (e.g. a turn not started by the conversation flow).
 * A function so the now line is the time of the request, not of module load.
 */
const noFrame = (): FrameInput => ({
  nowLine: formatNowLine(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone),
  camera: null,
  unrecognizedOthers: 0,
  faceEmotion: null,
  objects: [],
  photo: null,
  lookOffered: false,
});

/**
 * API request configuration of one turn
 */
export interface CacheableAPIRequestConfig {
  model: string;
  systemMessage: CacheableSystemBlock[];
  contextMessages: Array<{ role: string; content: unknown }>;
  lengthConfig: {
    maxTokens: number;
    maxCharacters: number;
    targetSentences: number;
    allowMultiParagraph: boolean;
  };
  apiKey: string;
}

/**
 * Build the API request configuration of one turn
 *
 * @param messages - Chat history including the current user message (last)
 * @param config - Chat AI configuration (turn = frame facts and short-term block)
 * @param conversationType - Conversation type (reply length)
 * @param personality - Personality prompt (used unless config.personality is set)
 * @param memoryBlock - Long-term memory content (cached block)
 * @param extras - RAG output (uncached, after long-term memory) and the text emotion of this utterance
 * @throws Error if the API key is missing
 */
export function buildCacheableAPIRequestConfig(
  messages: ChatMessage[],
  config: ChatAIConfig,
  conversationType: ConversationType,
  personality: string,
  memoryBlock: string | undefined,
  extras: { rag?: string; textEmotion: string }
): CacheableAPIRequestConfig {
  const apiKey = config.apiKey || getClaudeApiKey();
  if (!apiKey) {
    throw new Error(AI_ERROR_MESSAGES.API_KEY_MISSING);
  }

  const model = config.modelType
    ? CLAUDE_API_CONFIG.models[config.modelType]
    : CLAUDE_API_CONFIG.models[CLAUDE_API_CONFIG.defaultModel];

  const lengthConfig = getResponseLengthConfig(conversationType);

  const systemMessage = buildSystemBlocks({
    fixed: buildFixedBlock({
      personality: config.personality || personality,
      canSpeak: !!getFishAudioApiKey(),
      backgroundStory: config.backgroundStory,
    }),
    longTerm: memoryBlock ? buildLongTermBlock(memoryBlock) : undefined,
    rag: extras.rag ? formatRagSection(extras.rag) : undefined,
    shortTerm: config.turn?.shortTerm,
    frame: buildFrameBlock(config.turn?.frame ?? noFrame(), extras.textEmotion, lengthGuidance(conversationType)),
  });

  // Chat window: last 30 minutes, at most 10 messages; no cache point on the history
  // Assistant replies that used tools are replayed with their calls (results reduced to one line)
  const contextMessages = selectChatWindow(messages, Date.now()).flatMap((msg): Array<{ role: string; content: unknown }> => {
    const prefix = `(${getRelativeTime(msg.timestamp)}) `;
    return msg.role === 'assistant'
      ? expandAssistantMessage(prefix, msg.content, msg.toolTrace)
      : [{ role: msg.role, content: `${prefix}${msg.content}` }];
  });

  debugLog(
    'Prompt',
    systemMessage
      .map((b) => `${b.text.split('\n', 1)[0].slice(0, 40)} (${b.text.length} chars${b.cache_control ? ', cached' : ''})`)
      .join(' | ') + ` | ${contextMessages.length} messages`
  );
  debugLog('PromptFull', systemMessage.map((b) => b.text).join('\n\n----\n\n'));

  return {
    model,
    systemMessage,
    contextMessages,
    lengthConfig,
    apiKey,
  };
}
