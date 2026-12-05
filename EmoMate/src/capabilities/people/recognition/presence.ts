/**
 * Who is in front of the front camera right now: the people from the last front
 * recognition photo, until the live face count drops below what that photo showed
 * (someone left). Turns on the front camera usually carry no photo, so this is what
 * tells the prompt that a recognized person is still here.
 */
export interface Presence {
  labels: string[];
  /** Faces in the recognition photo, the user included */
  faceCount: number;
}

export const emptyPresence: Presence = { labels: [], faceCount: 0 };

export function recordFrontRecognition(labels: string[], faceCount: number): Presence {
  return labels.length > 0 ? { labels, faceCount } : emptyPresence;
}

export function onPresenceFaceCount(presence: Presence, count: number): Presence {
  return count < presence.faceCount ? emptyPresence : presence;
}
