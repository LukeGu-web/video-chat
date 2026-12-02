/** A Claude content block for a base64 JPEG image */
export interface ImageBlock {
  type: 'image';
  source: { type: 'base64'; media_type: 'image/jpeg'; data: string };
}

export interface TextBlock {
  type: 'text';
  text: string;
}

/**
 * Attaches a photo to the newest user message, so only the current turn carries an image.
 * Older messages stay plain text and other fields (e.g. cache_control) are kept.
 */
export function attachImageToLastUserMessage<T extends { role: string; content: unknown }>(
  messages: T[],
  base64: string
): Array<T | (Omit<T, 'content'> & { content: [ImageBlock, TextBlock] })> {
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'user') return messages;
  const withImage = {
    ...last,
    content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64 } },
      { type: 'text', text: String(last.content) },
    ] as [ImageBlock, TextBlock],
  };
  return [...messages.slice(0, -1), withImage];
}
