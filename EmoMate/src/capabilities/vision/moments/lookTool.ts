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
 * and the live scene is current. It is offered unless the people in view block it (two or
 * more faces, one of them not the user). A stale scene says nothing about who is in view,
 * so the tool is not offered.
 */
export function shouldOfferLookTool(args: {
  hasImage: boolean;
  cameraReady: boolean;
  peopleBlockLook: boolean;
  /** Perception has a recent frame from a running camera */
  sceneFresh: boolean;
}): boolean {
  return !args.hasImage && args.cameraReady && args.sceneFresh && !args.peopleBlockLook;
}

const CAPTURE_FAILED_TEXT = '这次没拍到画面';

/**
 * Sentence that goes next to the look photo when recognized people are in view: without it
 * she describes them as strangers in a picture instead of talking about them by name.
 */
export function lookPeopleNote(people: { name: string; text: string }[]): string | undefined {
  if (people.length === 0) return undefined;
  return `画面里的人手机已经认出来了:${people.map((p) => p.text).join('、')}。说到画面里的人时直接用称呼(比如"${people[0].name} 这件……"),不要把认出的人当成照片里的陌生人去描述长相。`;
}

/**
 * Messages for the second request: the original messages, the assistant turn that
 * called the tool, and a user turn carrying the tool result (photo or error).
 */
export function buildLookFollowUpMessages(
  messages: ApiMessage[],
  firstRawText: string,
  toolUseId: string,
  photoBase64: string | null,
  /** From lookPeopleNote: who in the picture is already recognized */
  peopleNote?: string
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
            { type: 'text', text: `这是你现在从摄像头看到的画面。\n${peopleNote ? `${peopleNote}\n` : ''}${IMAGE_RULES}` },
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
