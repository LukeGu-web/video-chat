/**
 * The look_at_camera tool: lets the character decide to glance at the camera
 * (front or back) when answering needs the picture. Definition is sent on every user turn (stable
 * cache prefix); only tool_choice switches between auto and none.
 */
import { IMAGE_RULES } from './visionPrompt';

export const LOOK_TOOL_NAME = 'look_at_camera' as const;

export const LOOK_TOOL: {
  name: typeof LOOK_TOOL_NAME;
  description: string;
  input_schema: { type: 'object'; properties: Record<string, never> };
} = {
  name: LOOK_TOOL_NAME,
  description: '看一眼用户摄像头现在的画面。只在回答需要看到用户正在展示的东西时使用。',
  input_schema: { type: 'object', properties: {} },
};

export type ApiMessage = { role: 'user' | 'assistant'; content: unknown };

/**
 * The tool may be called on either camera when it is running, no photo is attached yet
 * and the live scene is current and shows nobody but the user (a question then is about
 * the people, answered by on-device recognition). A stale scene says nothing about who
 * is in view, so the tool is not offered.
 */
export function shouldOfferLookTool(args: {
  hasImage: boolean;
  cameraReady: boolean;
  othersInView: boolean;
  /** Perception has a recent frame from a running camera */
  sceneFresh: boolean;
}): boolean {
  return !args.hasImage && args.cameraReady && args.sceneFresh && !args.othersInView;
}

const CAPTURE_FAILED_TEXT = '这次没拍到画面';

/**
 * Messages for the second request: the original messages, the assistant turn that
 * called the tool, and a user turn carrying the tool result (photo or error).
 */
export function buildLookFollowUpMessages(
  messages: ApiMessage[],
  firstRawText: string,
  toolUseId: string,
  photoBase64: string | null
): ApiMessage[] {
  const assistantContent: object[] = [];
  if (firstRawText.trim()) assistantContent.push({ type: 'text', text: firstRawText });
  assistantContent.push({ type: 'tool_use', id: toolUseId, name: LOOK_TOOL_NAME, input: {} });

  const toolResult =
    photoBase64 !== null
      ? {
          type: 'tool_result',
          tool_use_id: toolUseId,
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: photoBase64 } },
            { type: 'text', text: `这是你现在从摄像头看到的画面。\n${IMAGE_RULES}` },
          ],
        }
      : {
          type: 'tool_result',
          tool_use_id: toolUseId,
          is_error: true,
          content: [{ type: 'text', text: CAPTURE_FAILED_TEXT }],
        };

  return [
    ...messages,
    { role: 'assistant', content: assistantContent },
    { role: 'user', content: [toolResult] },
  ];
}
