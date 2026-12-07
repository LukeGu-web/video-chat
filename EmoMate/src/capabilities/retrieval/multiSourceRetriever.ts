/**
 * Multi-Source Retriever - RAG多源检索器
 * 检索聊天记录(物体识别与场景理解来源已随旧视觉流水线移除)
 * Phase 2: Enhanced with optimized relevance scoring and time decay
 */

import { useChatStore, ChatMessage } from '../../store/chatStore';
import { filterRetrievable } from './retrievalFilter';
import { QueryAnalysis } from './queryAnalyzer';
import {
  calculateRelevanceScore,
  DEFAULT_WEIGHTS,
  type RelevanceScoreBreakdown,
} from './relevanceScoring';

// ============================================
// Types
// ============================================

export interface RetrievalResult {
  // Chat history messages
  conversations: Array<{
    message: ChatMessage;
    relevance: number;
    scoreBreakdown?: RelevanceScoreBreakdown; // Phase 2: Detailed score breakdown
  }>;

  // Retrieval metadata
  metadata: {
    totalFound: number;
    searchTimeMs: number;
    sources: string[];
    averageRelevance?: number; // Phase 2: Average relevance score
  };
}

// ============================================
// Main Retrieval Function
// ============================================

/**
 * Retrieve relevant information from multiple data sources
 * Phase 2: Enhanced with average relevance calculation
 */
export async function retrieveFromMultipleSources(
  analysis: QueryAnalysis
): Promise<RetrievalResult> {
  const startTime = Date.now();

  const conversations = await searchConversations(analysis);

  const searchTimeMs = Date.now() - startTime;

  // Calculate average relevance
  const allRelevanceScores = conversations.map((c) => c.relevance);

  const averageRelevance =
    allRelevanceScores.length > 0
      ? allRelevanceScores.reduce((sum, score) => sum + score, 0) /
        allRelevanceScores.length
      : 0;

  return {
    conversations,
    metadata: {
      totalFound: conversations.length,
      searchTimeMs,
      sources: ['conversations'],
      averageRelevance, // Phase 2: Include average relevance
    },
  };
}

// ============================================
// Source-Specific Search Functions
// ============================================

/**
 * Search chat history
 * Phase 2: Using optimized relevance scoring with time decay
 */
async function searchConversations(
  analysis: QueryAnalysis
): Promise<RetrievalResult['conversations']> {
  const store = useChatStore.getState();
  // The current window is already in the chat history; old picture descriptions are stale
  const messages = filterRetrievable(store.chatHistory, Date.now());

  const results: RetrievalResult['conversations'] = [];

  for (const message of messages) {
    // Use optimized scoring algorithm
    const scoreBreakdown = calculateRelevanceScore({
      itemTimestamp: message.timestamp,
      itemText: message.content,
      itemEntityType: undefined, // Conversations don't have entity types
      queryAnalysis: analysis,
      weights: DEFAULT_WEIGHTS.conversations,
    });

    // Apply role weight boost (user messages are more important)
    let finalScore = scoreBreakdown.totalScore;
    if (message.role === 'user') {
      finalScore *= 1.2; // 20% boost for user messages
      finalScore = Math.min(finalScore, 1.0); // Clamp to 1.0
    }

    // Only return results with relevance > threshold
    if (finalScore > 0.2) {
      results.push({
        message,
        relevance: finalScore,
        scoreBreakdown: {
          ...scoreBreakdown,
          totalScore: finalScore,
        },
      });
    }
  }

  results.sort((a, b) => b.relevance - a.relevance);
  return results.slice(0, 5);
}
