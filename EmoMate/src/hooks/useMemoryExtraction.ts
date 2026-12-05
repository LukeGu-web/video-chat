import { useCallback } from 'react';
import { getClaudeApiKey, getClaudeModelFor, getThinkingOff } from '../constants/ai';
import { useChatStore } from '../store/chatStore';
import { useMemoryStore } from '../store/memoryStore';
import { useObservationStore } from '../store/observationStore';
import { usePeopleStore } from '../store/peopleStore';
import { insertEpisode, insertFact } from '../store/memoryDatabase';
import { debugLog, debugWarn } from '../utils/debug';
import { reportKeyRejected } from '../capabilities/apiKeys/keyRejection';
import {
  applyMemoryOps,
  buildPeopleExtractionPrompt,
  MAX_EXTRACTION_MESSAGES,
  nextBatch,
  pendingObservationLines,
  parseExtractionResponse,
  type PeopleExtractionResult,
} from '../capabilities/people';
import { insertNote, savePerson } from '../capabilities/people/peopleDatabase';
import { attachMomentPhoto } from '../capabilities/people/personPhotos';

// Use haiku for extraction — cheap and fast
const EXTRACTION_MODEL = getClaudeModelFor('memoryExtraction');

const EXTRACTION_SYSTEM_PROMPT = `You extract memory information from conversations between a user and an AI companion called LanLan.
Return ONLY valid JSON matching the requested structure. No explanation, no markdown, just JSON.`;

async function callExtractionAPI(prompt: string): Promise<PeopleExtractionResult> {
  const apiKey = getClaudeApiKey();
  if (!apiKey) throw new Error('Claude API key missing');

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: EXTRACTION_MODEL,
      max_tokens: 1500,
      thinking: getThinkingOff(EXTRACTION_MODEL),
      system: EXTRACTION_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (response.status === 401) reportKeyRejected('claude');
  if (!response.ok) {
    throw new Error(`Extraction API error: ${response.status}`);
  }

  const data = (await response.json()) as { content?: Array<{ type?: string; text?: string }> };
  const text = data.content?.find((b) => b.type === 'text')?.text;
  if (!text) throw new Error('Empty extraction response');
  return parseExtractionResponse(text);
}

function newPersonId(): string {
  return `p${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// One extraction at a time across all triggers
let extracting = false;

/**
 * Analyzes the chat messages after the saved cursor and writes what is worth keeping.
 * The cursor moves only after everything was written, so a failure is retried next time.
 */
export async function extractNewMessages(): Promise<void> {
  if (extracting) return;
  const messages = useChatStore.getState().chatHistory;
  const { analyzedCursor, setAnalyzedCursor, setPendingExtraction, updatePreferences, setLastExtractionTimestamp } =
    useMemoryStore.getState();
  const batch = nextBatch(messages, analyzedCursor, MAX_EXTRACTION_MESSAGES);
  if (batch.length === 0) {
    setPendingExtraction(false);
    return;
  }

  extracting = true;
  debugLog('useMemoryExtraction', 'Starting extraction', { messageCount: batch.length });
  try {
    const now = Date.now();
    const { people, notes } = usePeopleStore.getState();
    // Passive observations ride along with this run; no extra call for event-only sessions
    const observed = pendingObservationLines(
      useObservationStore.getState().entries,
      useMemoryStore.getState().analyzedObservationsAt,
      now
    );
    const result = await callExtractionAPI(
      buildPeopleExtractionPrompt(batch, people, notes, now, observed.lines)
    );

    const changes = applyMemoryOps(people, notes, result.ops, now, newPersonId);
    changes.people.forEach(savePerson);
    changes.notes.forEach(insertNote);
    if (result.preferences) updatePreferences(result.preferences);
    if (result.episode) insertEpisode(result.episode);
    for (const fact of result.facts) {
      try {
        insertFact({ ...fact, createdAt: now });
      } catch (factError) {
        debugWarn('useMemoryExtraction', 'Failed to save fact', { fact, factError });
      }
    }
    usePeopleStore.getState().reload();
    // Photos are best effort: a missing or unclear photo must not block the cursor
    for (const { personId, momentId } of changes.photos) {
      await attachMomentPhoto(personId, momentId);
    }

    const last = batch[batch.length - 1];
    setAnalyzedCursor({ messageId: last.id, timestamp: last.timestamp });
    if (observed.lines.length > 0) useMemoryStore.getState().setAnalyzedObservationsAt(observed.newest);
    setLastExtractionTimestamp(now);
    setPendingExtraction(false);
    debugLog('useMemoryExtraction', 'Extraction saved', {
      ops: result.ops.length,
      people: changes.people.length,
      notes: changes.notes.length,
      photos: changes.photos.length,
      episode: !!result.episode,
      facts: result.facts.length,
    });
  } catch (error) {
    // Cursor stays put; the next trigger retries these messages
    debugWarn('useMemoryExtraction', 'Extraction failed', error);
  } finally {
    extracting = false;
  }
}

export interface UseMemoryExtractionReturn {
  extractNew: () => Promise<void>;
}

export function useMemoryExtraction(): UseMemoryExtractionReturn {
  const extractNew = useCallback(() => extractNewMessages(), []);
  return { extractNew };
}
