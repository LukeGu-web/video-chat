import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import {
  CLAUDE_API_CONFIG,
  AI_ERROR_MESSAGES,
  createPersonalitySystemPrompt,
  validateAndOptimizeResponse,
  detectConversationType,
  FISH_AUDIO_CONFIG,
  getThinkingOff,
  toolInputOverheadFor,
} from '../constants/ai';
import { parseSSEChunk } from '../capabilities/speak/sentenceDetector'; // Phase 2: 句子检测
import { TTSQueue } from '../capabilities/speak'; // Phase 2: TTS队列管理 - NEW ARCHITECTURE
import { stripActionDescriptions } from '../capabilities/speak/fishAudioAPI'; // Strip (动作) stage directions before TTS/display
import { createReplyVoiceTags, hasOpenBracket, VoicedSentence } from '../capabilities/speak/ttsText';
// import { SmartSentenceBuffer } from '../capabilities/speak/smartSentenceBuffer'; // Phase 3: 智能句子过滤 - DISABLED (causes incomplete sentences)
import { buildCacheableAPIRequestConfig } from './ai/buildAIContext';
import { attachImageToLastUserMessage } from './ai/attachImage'; // Unified API config builder with caching support (Step 1.1: Refactoring)
import { buildMemoryContext } from './ai/buildMemoryContext'; // Memory block injection (Task 5)
import { useMemoryStore } from '../store/memoryStore'; // Memory store for profile and preferences
import { usePeopleStore } from '../store/peopleStore';
import { formatPeopleBlock } from '../capabilities/people';
import {
  pickTurnModel,
  toolDefinitions,
  runToolCall,
  runToolLoop,
  parseToolTurn,
  type ApiMessage,
  type ParsedTurn,
  type ToolContext,
  buildToolTrace,
  createSpeechGate,
  isPrivateTool,
  failedReplyContent,
  replyContentToSave,
  toolTraceOf,
  withToolTrace,
  isAssistantUtterance,
  recentRepliesUsedTools,
  shouldHoldSpeech,
  type ToolCall,
  type ToolRunResult,
  type ToolTrace,
} from '../capabilities/assistant';
import { useProactiveConversation } from './ai/useProactiveConversation'; // Proactive conversation system (Step 1.2: Refactoring)
import { detectUserEmotionFromText } from '../utils/emotionDetection'; // Emotion detection (Step 1.3: Refactoring)
import {
  trackCacheUsage,
  parseCacheUsageFromSSE,
  getCacheStatsReport,
} from '../utils/cacheMetrics'; // Phase 2: Cache metrics tracking
import { debugLog, isDebugMode } from '../utils/debug'; // Debug logging utilities
import { useDebugPanelStore } from '../store/debugPanelStore';
import { executeRAG, type RAGResult } from '../capabilities/retrieval'; // RAG system (Phase 1: Retrieval-Augmented Generation)
import { textToViseme } from '../capabilities/speak/textToViseme';
import {
  parseVRMAction,
  findPartialTagStart,
  parseHiddenTags,
  type HiddenTags,
} from '../utils/parseVRMAction';
import { motionCoordinator } from '../capabilities/motion';
import { useEmotionStore } from '../store';
import { TTSSynthesisOptions } from '../types/speak';
import { EmotionType } from '../types/emotion';
import {
  shouldRequestFeedback,
  submitFeedback,
  type RetrievalFeedback,
} from '../capabilities/retrieval'; // Phase 3: User feedback system
import { useChatStore, ChatMessage } from '../store/chatStore'; // Chat history persistence
import { useUserStore } from '../store/userStore'; // User preferences and language state
import { detectLanguage } from '../utils/languageDetection'; // Language detection
import { reportKeyRejected } from '../capabilities/apiKeys/keyRejection'; // Key rejected (401) notification
import type { FrameInput } from '../capabilities/prompt';

// Re-export ChatMessage for convenience
export type { ChatMessage };

export interface ChatAIConfig {
  personality?: string;
  modelType?: 'haiku' | 'sonnet';
  apiKey?: string;
  enableTTS?: boolean; // 是否启用语音合成
  /** The user is away from the home screen: no proactive lines (see useProactiveConversation) */
  proactivePaused?: boolean;
  voiceId?: string; // TTS provider voice ID
  backgroundStory?: string; // Background story, part of the fixed (cached) block
  isVoiceMessage?: boolean; // 是否为语音消息
  /** Camera photo sent with this turn only */
  image?: { base64: string };
  /** Visual moment of the attached photo; stored on the user message for people memory */
  momentId?: string;
  /** This turn's current frame facts and short-term memory block (system prompt blocks 3 and 4) */
  turn?: { frame: FrameInput; shortTerm?: string };
  /**
   * Called when the first sentence of each streaming request is ready (e.g. to stop
   * filler speech). A reply that uses tools spans several requests, so this may
   * fire more than once; callers must treat it idempotently.
   */
  onFirstSentence?: () => void;
  /**
   * Assistant tools. Every request sends all tool definitions (stable cache prefix);
   * ctx is what the tools run with.
   */
  tools?: {
    ctx: ToolContext;
    /** Before a round's tools run; hadSpoken = this reply already spoke something (any round so far) */
    onToolsStart?: (names: string[], hadSpoken: boolean) => void;
  };
}

/** What a finished reply produced, including the hidden observation bookkeeping */
/** One reply's stop switch: set by stopSpeaking, read by the tool loop and the streaming request */
interface ReplyAbort {
  aborted: boolean;
  xhr: XMLHttpRequest | null;
}

export interface SendMessageResult {
  replyText: string;
  observation: string | null;
  mentionedLabels: string[];
  /** Moment captured by the look tool this turn, if any */
  lookedMomentId: string | null;
  /** Follow-up question keys the reply asked (from the hidden <asked> tag) */
  askedKeys: string[];
  /** Profile field updates from the user's sentence (from the hidden <profile> tag) */
  profileEntries: string[];
  /** Face labels of people in view the reply talked about (from the hidden <seen> tag) */
  seenLabels: string[];
}

export interface UseChatAIReturn {
  messages: ChatMessage[];
  isLoading: boolean;
  isSpeaking: boolean; // TTS 播放状态
  isGenerating: boolean; // TTS 生成状态
  error: string | null;
  sendMessage: (content: string, config?: ChatAIConfig) => Promise<SendMessageResult | undefined>;
  clearMessages: () => void;
  setPersonality: (personality: string) => void;
  stopSpeaking: () => void; // 停止 TTS 播放
  currentSegment: string; // 当前正在播放的语音片段
  enableProactiveMode: (enabled: boolean) => void; // 启用/禁用主动对话
  isProactiveModeEnabled: boolean; // 主动对话模式状态
  /** Says a fixed line on her own (no Claude call): added to history and spoken */
  sayProactively: (content: string) => Promise<void>;
  getCacheStats: () => string; // Phase 2: 获取缓存统计报告
  // Phase 3: User feedback system
  shouldShowFeedback: boolean; // 是否应该显示反馈提示
  submitUserFeedback: (
    rating: 'helpful' | 'not_helpful' | 'neutral',
    comment?: string
  ) => void; // 提交用户反馈
  dismissFeedback: () => void; // 关闭反馈提示
}

// 预设人格模板和API配置现在从 constants/ai.ts 导入

// 使用兰兰人格的便捷函数
export const useChatAIWithLanLan = (
  initialConfig?: Omit<ChatAIConfig, 'personality'>
) => {
  return useChatAI({
    ...initialConfig,
    personality: createPersonalitySystemPrompt(),
    voiceId: FISH_AUDIO_CONFIG.voices.lanlan, // use Fish Audio reference ID for 兰兰
  });
};

export const useChatAI = (initialConfig?: ChatAIConfig): UseChatAIReturn => {
  // Use chatHistory directly from store as single source of truth
  const messages = useChatStore((state) => state.chatHistory);
  const addChatMessage = useChatStore((state) => state.addChatMessage);
  const clearChatHistory = useChatStore((state) => state.clearChatHistory);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentPersonality, setCurrentPersonality] = useState(
    initialConfig?.personality || createPersonalitySystemPrompt()
  );
  const [isProactiveModeEnabled, setIsProactiveModeEnabled] = useState(true);

  // Get memory profile and preferences for memory block injection (Task 5)
  const { profile, preferences } = useMemoryStore();
  // Memoize DB reads: buildMemoryContext calls getAllSync twice; re-run only when
  // profile or preferences change to avoid redundant SQLite reads on every render.
  // People memory: re-read whenever the people tables change
  const peopleVersion = usePeopleStore((s) => s.version);
  const { memoryBlock } = useMemo(
    () => {
      const { people, notes } = usePeopleStore.getState();
      return buildMemoryContext(profile, preferences, formatPeopleBlock(people, notes, Date.now()));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile, preferences, peopleVersion]
  );

  // Phase 3: Global TTS queue reference for user interruption
  const currentTTSQueue = useRef<TTSQueue | null>(null);
  // The reply in progress: stopSpeaking marks it aborted and cancels its streaming request
  const currentReply = useRef<ReplyAbort | null>(null);

  // Phase 3: Streaming TTS state tracking
  const [isStreamGenerating, setIsStreamGenerating] = useState(false); // Claude streaming
  const [isStreamSpeaking, setIsStreamSpeaking] = useState(false); // TTS queue playing
  const [currentStreamSegment, setCurrentStreamSegment] = useState(''); // Current sentence being spoken

  // Phase 3: User feedback system
  const [lastRAGResult, setLastRAGResult] = useState<RAGResult | null>(null);
  const [shouldShowFeedback, setShouldShowFeedback] = useState(false);

  const generateMessageId = () => {
    return `msg_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
  };

  // Step 1.2: Use extracted proactive conversation hook
  const proactiveConversation = useProactiveConversation({
    enabled: isProactiveModeEnabled,
    paused: initialConfig?.proactivePaused ?? false,
    messages,
    isLoading,
    isSpeaking: isStreamSpeaking,
    onProactiveMessage: async (content: string) => {
      // Add proactive message to history
      const proactiveMessage: ChatMessage = {
        id: generateMessageId(),
        role: 'assistant',
        content: content.trim(),
        timestamp: Date.now(),
      };
      addChatMessage(proactiveMessage);
    },
    onSpeakingStateChange: (isSpeaking, segment) => {
      setIsStreamSpeaking(isSpeaking);
      setCurrentStreamSegment(segment);
    },
  });

  // Step 1.4: Removed callClaudeAPI (non-streaming) - only using streaming API now
  // Streaming API call with sentence-by-sentence TTS
  // Note: Using XMLHttpRequest for streaming in React Native
  const callClaudeAPIStreaming = async (
    messages: ChatMessage[],
    config: ChatAIConfig,
    conversationType:
      | 'simple'
      | 'normal'
      | 'detailed'
      | 'storytelling' = 'normal',
    onSentence: (sentence: string, options?: TTSSynthesisOptions) => void,
    extras: { rag?: string; textEmotion: string },
    abort: ReplyAbort = { aborted: false, xhr: null }
  ): Promise<{ text: string; hidden: HiddenTags; lookedMomentId: string | null; toolTrace?: ToolTrace }> => {
    // Get current language from user store
    const currentLanguage = useUserStore.getState().currentLanguage;

    // Generate language-aware personality
    const languageAwarePersonality = createPersonalitySystemPrompt(currentLanguage);

    // Step 1.1: Use cacheable API config builder with prompt caching support
    const apiConfig = buildCacheableAPIRequestConfig(
      messages,
      config,
      conversationType,
      languageAwarePersonality,
      memoryBlock, // Long-term memory block (cached)
      extras
    );

    const hasVision = !!config.image || !!config.turn;
    // The <profile>/<asked> tag rules are in the fixed block on every turn
    const tagOverhead = CLAUDE_API_CONFIG.profileTagOverhead;

    // Only the current turn carries the photo; history stays text
    const firstMessages = (
      config.image
        ? attachImageToLastUserMessage(apiConfig.contextMessages, config.image.base64)
        : apiConfig.contextMessages
    ) as ApiMessage[];

    // One model per reply, picked once: every request of the tool loop reuses it
    const lastUserText =
      [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const replyModel = config.modelType ? apiConfig.model : pickTurnModel(lastUserText);

    const baseBody = {
      model: replyModel,
      thinking: getThinkingOff(replyModel),
      system: apiConfig.systemMessage, // Four blocks; cache points on fixed and long-term
      stop_sequences: ['用户:', 'User:', '---'],
      stream: true, // Enable streaming
      // All tool definitions ride on every request in a fixed order so the cache prefix stays stable
      tools: toolDefinitions(),
    };

    // Tools are always sent, so every request has room for tool inputs; the larger draft
    // room only for requests that may use tools (see toolInputOverheadFor)
    const baseMaxTokens =
      apiConfig.lengthConfig.maxTokens +
      (hasVision ? CLAUDE_API_CONFIG.visionTagOverhead : 0) +
      tagOverhead;

    // Sentence state shared by all requests of one reply
    let fullText = '';
    let partialSentence = '';
    let rawBuffer = ''; // accumulates raw text to handle cross-chunk <action> blocks
    let allRaw = ''; // the whole raw reply (all requests), for the hidden observation tags
    let prevCleanCommitted = 0; // tracks cleanText length from previous iteration
    let pendingHint: string | null = null; // attached to the next enqueued sentence
    let sentInRequest = 0; // sentences emitted by the current request
    // Voice tags ([小声], [break]) for the whole reply: limit, and tags of word-less sentences
    const voiceTags = createReplyVoiceTags();
    const sentenceEndings = ['。', '！', '？', '~', '…', '呢', '哦', '啊', '呀'];

    const emitSentence = (sentence: string, options?: TTSSynthesisOptions) => {
      // Nothing more is spoken once the user stopped the reply
      if (abort.aborted) return;
      // onFirstSentence fires once per streaming request (callers treat it idempotently)
      if (sentInRequest === 0) config.onFirstSentence?.();
      sentInRequest++;
      onSentence(sentence, options);
    };

    // Speech text (with voice tags) goes to TTS; display text to subtitles and history.
    // Requests that may end in a tool call hold their sentences: text before a call is a plan
    const speechGate = createSpeechGate<{ voiced: VoicedSentence; hint?: string }>(({ voiced, hint }) => {
      emitSentence(voiced.speech, {
        ...(hint ? { animationHint: hint } : {}),
        displayText: voiced.display,
      });
      fullText += voiced.display;
    });
    const emitVoiced = (voiced: VoicedSentence, hint?: string) => speechGate.push({ voiced, hint });

    const feedText = (text: string) => {
      prevCleanCommitted = 0;
      rawBuffer += text;
      allRaw += text;

      // Strip complete <action> blocks; dispatch last found action
      const { intent, cleanText, hasPartialTag } = parseVRMAction(rawBuffer);
      if (intent?.type === 'emotion') {
        const STORE_EMOTION_MAP: Record<string, string> = { laugh: 'joy', sad: 'sadness' };
        const storeEmotion = STORE_EMOTION_MAP[intent.emotion] ?? intent.emotion;
        useEmotionStore.getState().setTextEmotion(storeEmotion as EmotionType);
        motionCoordinator.onAIAction(intent.emotion);
        pendingHint = intent.emotion;
        debugLog('ChatAI', 'AI action dispatched', intent);
      } else if (intent?.type === 'motion') {
        motionCoordinator.onAIMotion(intent.motion);
        debugLog('ChatAI', 'AI motion dispatched', intent);
      }

      // Keep only unprocessed raw text in rawBuffer
      rawBuffer = hasPartialTag ? rawBuffer.slice(findPartialTagStart(rawBuffer)) : '';

      // Feed clean text into sentence buffer
      // cleanText is relative to current rawBuffer — use prevCleanCommitted to compute delta
      const newChars = cleanText.slice(prevCleanCommitted);
      prevCleanCommitted = hasPartialTag ? cleanText.length : 0;
      partialSentence += newChars;

      // Extract complete sentences
      let currentSentence = '';
      for (let i = 0; i < partialSentence.length; i++) {
        const char = partialSentence[i];
        currentSentence += char;

        // A sentence never ends inside a voice tag still being written ("[笑着呀]")
        if (sentenceEndings.includes(char) && !hasOpenBracket(currentSentence)) {
          const voiced = voiceTags.prepare(stripActionDescriptions(currentSentence.trim()));
          if (voiced) {
            const LAUGH_PATTERN = /^[哈嘿呵hH]+[哈嘿呵!！~～\s]*$/;
            const hint = pendingHint ?? (LAUGH_PATTERN.test(voiced.display) ? 'laugh' : undefined);
            pendingHint = null; // consume after first sentence

            debugLog('ChatAI', 'Playing complete sentence (unfiltered)', { sentence: voiced.speech });
            emitVoiced(voiced, hint);
          }
          currentSentence = '';
        }
      }

      partialSentence = currentSentence;
    };

    // Speak whatever is left, even without a sentence-ending mark
    const flushPartial = () => {
      rawBuffer = '';
      prevCleanCommitted = 0;
      if (partialSentence.trim()) {
        const { cleanText: cleanFinal } = parseVRMAction(partialSentence.trim());
        const voiced = voiceTags.prepare(stripActionDescriptions(cleanFinal));
        if (voiced) {
          debugLog('ChatAI', 'Playing final sentence (unfiltered)', { finalSentence: voiced.speech });
          emitVoiced(voiced);
        }
      }
      voiceTags.flush(); // tags with no words after them are dropped
      partialSentence = '';
    };

    // One streaming XHR; resolves with the whole responseText
    const streamRequest = (body: object): Promise<string> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        abort.xhr = xhr;
        xhr.open('POST', CLAUDE_API_CONFIG.baseURL, true);
        xhr.responseType = 'text'; // Important for streaming

        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.setRequestHeader('x-api-key', apiConfig.apiKey);
        xhr.setRequestHeader('anthropic-version', CLAUDE_API_CONFIG.version);

        // Prompt caching (cache points are set in the system blocks)
        xhr.setRequestHeader('anthropic-beta', 'prompt-caching-2024-07-31');

        let processedLength = 0;
        // Track processed lines to avoid duplicates (per request)
        const processedLines = new Set<string>();

        xhr.onprogress = () => {
          const responseText = xhr.responseText;
          if (responseText.length <= processedLength) return;
          const newContent = responseText.slice(processedLength);
          processedLength = responseText.length;

          for (const line of newContent.split('\n')) {
            if (line.trim() === '' || processedLines.has(line)) continue;
            processedLines.add(line);
            const text = parseSSEChunk(line);
            if (text) feedText(text);
          }
        };

        xhr.onload = () => {
          if (xhr.status === 200) {
            // Phase 2: Track cache usage from API response
            const cacheUsage = parseCacheUsageFromSSE(xhr.responseText);
            if (cacheUsage) {
              trackCacheUsage(cacheUsage);
              if (isDebugMode()) {
                useDebugPanelStore
                  .getState()
                  .recordCache(cacheUsage.cache_read_input_tokens ?? 0, cacheUsage.cache_creation_input_tokens ?? 0);
              }
            } else {
              console.warn('[ChatAI] ⚠️ Could not parse cache usage from response');
            }
            resolve(xhr.responseText);
          } else {
            if (xhr.status === 401) reportKeyRejected('claude');
            reject(new Error(`${AI_ERROR_MESSAGES.API_CALL_FAILED}: ${xhr.status}`));
          }
        };

        xhr.onerror = () => {
          reject(new Error('Network request failed'));
        };

        // Stopped by the user: what streamed so far is kept, the tool loop ends on its aborted check
        xhr.onabort = () => {
          resolve(xhr.responseText ?? '');
        };

        xhr.send(JSON.stringify(body));
      });

    // The look tool reports the photo it took; it becomes the reply's lookedMomentId
    let lookedMomentId: string | null = null;
    const tools = config.tools;
    const ctx: ToolContext | null = tools
      ? {
          ...tools.ctx,
          onLookedMoment: (momentId) => {
            lookedMomentId = momentId;
            tools.ctx.onLookedMoment(momentId);
          },
          // A tool that reaches the picker after the user stopped gets no card
          // A draft saved after the user stopped gets no card
          showDraft: (card) => {
            if (!abort.aborted) tools.ctx.showDraft(card);
          },
          pickCalendar: (entity) => (abort.aborted ? Promise.resolve(null) : tools.ctx.pickCalendar(entity)),
        }
      : null;

    // Spoken text of each request and the tools that ran, kept in the chat history
    const roundTexts: string[] = [];
    let requestIndex = 0;
    const assistantUtterance = isAssistantUtterance(lastUserText);
    const recentToolReplies = recentRepliesUsedTools(messages, Date.now());
    const executedRounds: { calls: ToolCall[]; results: ToolRunResult[] }[] = [];

    // One request of the loop: streams speech, then hands back the whole parsed turn
    const request = async (messages: ApiMessage[], lastRound: boolean): Promise<ParsedTurn> => {
      sentInRequest = 0;
      const textStart = fullText.length;
      const mayUseTools = shouldHoldSpeech({ round: requestIndex++, assistantUtterance, recentRepliesUsedTools: recentToolReplies });
      speechGate.begin(mayUseTools);
      const responseText = await streamRequest({
        ...baseBody,
        max_tokens: baseMaxTokens + toolInputOverheadFor(mayUseTools),
        messages,
        // Only the forced last round turns tools off
        ...(lastRound ? { tool_choice: { type: 'none' } } : {}),
      });
      // Speak the text before a tool call (e.g. "我看看") even without an ending mark
      if (!abort.aborted) flushPartial();
      const turn = parseToolTurn(responseText);
      // Stopped mid-request: held sentences were never heard, so they are dropped too
      // (released, they would land in the history as words she never said)
      const dropped = speechGate.end(abort.aborted || (turn.stopReason === 'tool_use' && turn.toolCalls.length > 0));
      roundTexts.push(fullText.slice(textStart));
      debugLog('Assistant', 'request ended', {
        stopReason: turn.stopReason,
        calls: turn.toolCalls.length,
        ...(dropped ? { droppedPlanSentences: dropped } : {}),
      });
      return turn;
    };

    // A request that fails after some tools ran still reports them (the error carries the trace)
    const traceSoFar = () => buildToolTrace(roundTexts, executedRounds, isPrivateTool);
    const loop = await runToolLoop({
      messages: firstMessages,
      request,
      execute: (call) =>
        abort.aborted
          ? Promise.resolve({ isError: true, content: [{ type: 'text' as const, text: '用户让停下了,没有执行' }] })
          : ctx
            ? runToolCall(call, ctx)
            : Promise.resolve({ isError: true, content: [{ type: 'text' as const, text: '工具出错了:现在用不了工具' }] }),
      onToolsStart: tools?.onToolsStart,
      onToolsDone: (calls, results) => executedRounds.push({ calls, results }),
      spokeInRound: () => sentInRequest > 0,
      aborted: () => abort.aborted,
    }).catch((error: unknown) => {
      throw withToolTrace(error, traceSoFar());
    });
    debugLog('Assistant', 'tool loop ended', { rounds: loop.rounds });

    // Validate and optimize final response (Layer 3 safety check)
    const optimizedResponse = validateAndOptimizeResponse(fullText, conversationType);
    return {
      text: optimizedResponse,
      hidden: parseHiddenTags(allRaw),
      lookedMomentId,
      toolTrace: traceSoFar(),
    };
  };

  // Phase 2: Streaming send message with TTS queue
  const sendMessage = useCallback(
    async (content: string, config?: ChatAIConfig) => {
      if (!content.trim()) return;

      setIsLoading(true);
      setError(null);
      motionCoordinator.onAIThinking(true); // start thinking immediately, before RAG

      // Add user message
      const userMessage: ChatMessage = {
        id: generateMessageId(),
        role: 'user',
        content: content.trim(),
        timestamp: Date.now(),
        isVoiceMessage: config?.isVoiceMessage,
        ...(config?.momentId ? { momentId: config.momentId } : {}),
      };

      // Save to persistent storage
      addChatMessage(userMessage);

      const updatedMessages = [...messages, userMessage];

      // Update proactive conversation timer
      proactiveConversation.resetTimer();

      // Detect language and update language state (Language support)
      const detectedLanguage = detectLanguage(content);
      useUserStore.getState().setCurrentLanguage(detectedLanguage);
      debugLog('ChatAI', 'Language detected', {
        content,
        detectedLanguage,
      });

      // Detect emotion (Step 1.3: Use extracted function)
      const detectedEmotion = detectUserEmotionFromText(content);

      // Detect conversation type
      const conversationType = detectConversationType(content, updatedMessages);
      debugLog('ChatAI', 'Phase 2: 对话类型检测', {
        content,
        conversationType,
      });

      // === RAG Phase 1: Retrieval-Augmented Generation ===
      const ragResult = await executeRAG(content, {
        enableRetrieval: true,
        maxContextTokens: 500,
        minRelevanceThreshold: 0.3,
      });

      // Phase 3: Store RAG result for potential feedback
      setLastRAGResult(ragResult);

      debugLog('ChatAI', 'RAG检索完成', {
        isTriggered: ragResult.isRetrievalTriggered,
        totalFound: ragResult.retrieval.metadata.totalFound,
        contextLength: ragResult.context.length,
        intent: ragResult.analysis.intent,
      });

      // RAG goes after long-term memory (its own uncached block); the background story stays
      const enhancedConfig: ChatAIConfig = { ...config };

      // Initialize TTS queue (Phase 3: Store in ref for interruption)
      const voiceId = enhancedConfig?.voiceId || FISH_AUDIO_CONFIG.voices.lanlan;
      const userEmotion = detectedEmotion;
      const ttsQueue = new TTSQueue({
        // Phase 3: Callbacks for subtitle display
        onItemStart: (item) => {
          // Voice tags stay out of subtitles and lip sync (proactive lines have no displayText)
          const shownText = item.displayText ?? item.text;
          setCurrentStreamSegment(shownText);
          if (!isStreamSpeaking) {
            setIsStreamSpeaking(true);
          }
          motionCoordinator.onTTSStart(item.options?.animationHint ?? 'speaking');
          // Lip sync: prepare visemes (two-phase: store without starting)
          const { visemes, totalDuration } = textToViseme(shownText);
          motionCoordinator.onVisemes({ visemes, totalDuration });
        },
        onItemEnd: () => {
          motionCoordinator.onTTSEnd();
          const status = ttsQueue.getStatus();
          const isLastItem =
            status.pending === 0 &&
            status.ready === 0 &&
            status.synthesizing === 0;
          if (isLastItem) {
            setCurrentStreamSegment('');
            // Only close mouth when no more items follow to avoid race with next prepareVisemes
            motionCoordinator.onStopVisemes();
          }
        },
      });

      // Store current TTS queue for potential interruption
      currentTTSQueue.current = ttsQueue;
      const replyAbort: ReplyAbort = { aborted: false, xhr: null };
      currentReply.current = replyAbort;

      try {
        // Phase 3: Set generating state
        setIsStreamGenerating(true);

        // Stream API call with sentence-by-sentence TTS
        // onFirstSentence is called by callClaudeAPIStreaming once per request
        const { text: aiResponse, hidden, lookedMomentId, toolTrace } = await callClaudeAPIStreaming(
          updatedMessages,
          enhancedConfig,
          conversationType,
          async (sentence, sentenceOptions) => {
            // Enqueue sentence for TTS
            if (enhancedConfig?.enableTTS !== false) {
              debugLog('ChatAI', 'Phase 2: 加入TTS队列', { sentence });
              await ttsQueue.enqueue(sentence, {
                voiceId,
                emotion: userEmotion,
                ...sentenceOptions,
              });
            }
          },
          { rag: ragResult.context || undefined, textEmotion: detectedEmotion },
          replyAbort
        );

        // Add AI message with full response
        const aiMessage: ChatMessage = {
          id: generateMessageId(),
          role: 'assistant',
          content: aiResponse,
          timestamp: Date.now(),
          conversationType: conversationType,
          isVoiceMessage: config?.isVoiceMessage,
          // A photo taken by the look tool belongs to this reply
          ...(lookedMomentId ? { momentId: lookedMomentId } : {}),
          // RAG must not bring back what she said about a picture
          ...(enhancedConfig?.image || lookedMomentId ? { sawPicture: true as const } : {}),
          ...(toolTrace ? { toolTrace } : {}),
        };

        // Save to persistent storage. A reply stopped before any word leaves no message,
        // unless tools already ran: the history must show those calls
        const savedContent = replyContentToSave({ text: aiResponse, aborted: replyAbort.aborted, hasTrace: !!toolTrace });
        if (savedContent !== null) addChatMessage({ ...aiMessage, content: savedContent });

        if (replyAbort.aborted) {
          // Stopped by the user: the queue was cancelled, nothing left to wait for
          setIsStreamGenerating(false);
          setIsStreamSpeaking(false);
          motionCoordinator.reset();
        } else if (enhancedConfig?.enableTTS !== false) {
          // Wait for TTS queue to finish
          debugLog('ChatAI', 'Phase 2: 等待TTS队列完成');
          // Set speaking BEFORE clearing generating so both state updates batch
          // in the same React render → aiStatus goes Thinking→Speaking, never Idle
          setIsStreamSpeaking(true);
          setIsStreamGenerating(false);
          await ttsQueue.waitForCompletion();
          setIsStreamSpeaking(false);
          motionCoordinator.reset(); // safety: return to Idle if no TTS item played
          debugLog('ChatAI', 'Phase 2: TTS队列播放完成');
        } else {
          setIsStreamGenerating(false);
          motionCoordinator.reset();
        }

        // Phase 3: Check if we should request user feedback
        if (shouldRequestFeedback(ragResult.isRetrievalTriggered)) {
          setShouldShowFeedback(true);
          debugLog('ChatAI', 'Phase 3: Requesting user feedback');
        }

        // Start proactive conversation detection
        setTimeout(() => {
          proactiveConversation.startTimer();
        }, 1000);

        return {
          replyText: aiResponse,
          observation: hidden.observation,
          mentionedLabels: hidden.mentionedLabels,
          lookedMomentId,
          askedKeys: hidden.askedKeys,
          profileEntries: hidden.profileEntries,
          seenLabels: hidden.seenLabels,
        };
      } catch (err) {
        console.error('[ChatAI] Phase 2 error:', err);
        setError(err instanceof Error ? err.message : '发送消息失败');

        // Phase 3: Clear states on error
        setIsStreamGenerating(false);
        setIsStreamSpeaking(false);
        setCurrentStreamSegment('');

        // Cancel TTS queue on error
        ttsQueue.cancel();
        motionCoordinator.onStopVisemes();
        motionCoordinator.reset();

        // Add error message (not when the user stopped the reply). Tools that ran before the
        // failure stay in the history with it, so she does not deny what was done
        const failedTrace = toolTraceOf(err);
        const failedContent = failedReplyContent({ aborted: replyAbort.aborted, hasTrace: !!failedTrace });
        if (failedContent !== null) {
          const errorMessage: ChatMessage = {
            id: generateMessageId(),
            role: 'assistant',
            content: failedContent,
            timestamp: Date.now(),
            ...(failedTrace ? { toolTrace: failedTrace } : {}),
          };

          // Save to persistent storage
          addChatMessage(errorMessage);
        }
      } finally {
        if (currentReply.current === replyAbort) currentReply.current = null;
        setIsLoading(false);
      }
    },
    [messages, currentPersonality, proactiveConversation]
  );

  const clearMessages = useCallback(() => {
    setError(null);
    // Clear persistent storage (this will also clear messages from store)
    clearChatHistory();
    proactiveConversation.resetTimer();
  }, [proactiveConversation, clearChatHistory]);

  const setPersonality = useCallback((personality: string) => {
    setCurrentPersonality(personality);
  }, []);

  /**
   * Stop all audio playback (Phase 3: Enhanced for user interruption)
   * Stops:
   * 1. Current TTS queue playback (conversation)
   * 2. Proactive message TTS queue (handled by proactiveConversation hook)
   * 3. Clears all loading/generating/speaking states
   */
  const stopSpeaking = useCallback(async () => {
    console.log('[ChatAI] 🛑 User interruption - stopping all audio');

    // 0. Abort the reply in progress: no more tools, no more requests
    const reply = currentReply.current;
    if (reply && !reply.aborted) {
      reply.aborted = true;
      reply.xhr?.abort();
      currentReply.current = null;
    }

    // Phase 3: Clear ALL states (including isLoading)
    setIsLoading(false); // CRITICAL: Clear loading state to allow new messages
    setIsStreamGenerating(false);
    setIsStreamSpeaking(false);
    setCurrentStreamSegment('');

    // 1. Stop conversation TTS queue if active
    if (currentTTSQueue.current) {
      try {
        await currentTTSQueue.current.cancel();
        // Close VRM mouth immediately since onItemEnd is not called on cancel
        motionCoordinator.onStopVisemes();
        debugLog('ChatAI', 'Conversation TTS queue cancelled');
      } catch (error) {
        console.error(
          '[ChatAI] Error cancelling conversation TTS queue:',
          error
        );
      }
      currentTTSQueue.current = null;
    }

    // 2. Stop proactive conversation timer and TTS (managed by hook)
    proactiveConversation.stopTimer();
  }, [proactiveConversation]);

  const enableProactiveMode = useCallback(
    (enabled: boolean) => {
      setIsProactiveModeEnabled(enabled);
      if (!enabled) {
        proactiveConversation.stopTimer();
      } else {
        // 如果启用且有消息，重新开始检测
        if (messages.length > 0) {
          setTimeout(() => {
            proactiveConversation.startTimer();
          }, 1000);
        }
      }
    },
    [proactiveConversation, messages.length]
  );

  // 组件卸载时清理定时器 (handled by useProactiveConversation hook)
  // useEffect removed - cleanup is now managed by the proactiveConversation hook

  // 当语音播放状态改变时，调整主动对话检测
  useEffect(() => {
    if (
      !isStreamSpeaking &&
      !isLoading &&
      isProactiveModeEnabled &&
      messages.length > 0
    ) {
      setTimeout(() => {
        proactiveConversation.startTimer();
      }, 2000); // 语音结束后2秒开始检测
    } else if (isLoading) {
      proactiveConversation.stopTimer();
    } else if (isStreamSpeaking) {
      // Her own speech, which may be a proactive line: stopping would cut that line off
      proactiveConversation.pauseTimer();
    }
  }, [
    isStreamSpeaking,
    isLoading,
    isProactiveModeEnabled,
    messages.length,
    proactiveConversation,
  ]);

  // Phase 2: Get cache statistics report
  const getCacheStats = useCallback(() => {
    return getCacheStatsReport();
  }, []);

  // Phase 3: Submit user feedback
  const submitUserFeedback = useCallback(
    (rating: 'helpful' | 'not_helpful' | 'neutral', comment?: string) => {
      if (!lastRAGResult) {
        debugLog('ChatAI', 'Phase 3: No RAG result to submit feedback for');
        return;
      }

      const feedbackData = {
        queryText: messages[messages.length - 2]?.content || '', // User's last message
        rating,
        retrievalMetadata: {
          totalFound: lastRAGResult.retrieval.metadata.totalFound,
          averageRelevance: lastRAGResult.retrieval.metadata.averageRelevance || 0,
          sourcesUsed: lastRAGResult.retrieval.metadata.sources,
          contextLength: lastRAGResult.context.length,
        },
        userComment: comment,
      };

      const feedback = submitFeedback(feedbackData);

      debugLog('ChatAI', 'Phase 3: User feedback submitted', {
        feedbackId: feedback.id,
        rating,
      });

      // Hide feedback prompt
      setShouldShowFeedback(false);
    },
    [lastRAGResult, messages]
  );

  // Phase 3: Dismiss feedback prompt
  const dismissFeedback = useCallback(() => {
    setShouldShowFeedback(false);
    debugLog('ChatAI', 'Phase 3: Feedback dismissed');
  }, []);

  return {
    messages,
    isLoading,
    // Phase 3: Use streaming TTS states from TTSQueue
    isSpeaking: isStreamSpeaking,
    isGenerating: isStreamGenerating,
    error,
    sendMessage,
    clearMessages,
    setPersonality,
    stopSpeaking,
    currentSegment: currentStreamSegment,
    enableProactiveMode,
    isProactiveModeEnabled,
    sayProactively: proactiveConversation.speak,
    getCacheStats, // Phase 2: Cache statistics
    // Phase 3: User feedback
    shouldShowFeedback,
    submitUserFeedback,
    dismissFeedback,
  };
};
