/**
 * Helpers for the look_at_camera tool: lets the character decide to glance at the camera
 * (front or back) when answering needs the picture. The tool itself is
 * capabilities/assistant/lookAssistantTool.ts, sent with every other tool on every request.
 */

export const LOOK_TOOL_NAME = 'look_at_camera' as const;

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

/**
 * Sentence that goes next to the look photo when recognized people are in view: without it
 * she describes them as strangers in a picture instead of talking about them by name.
 */
export function lookPeopleNote(people: { name: string; text: string }[]): string | undefined {
  if (people.length === 0) return undefined;
  return `画面里的人手机已经认出来了:${people.map((p) => p.text).join('、')}。说到画面里的人时直接用称呼(比如"${people[0].name} 这件……"),不要把认出的人当成照片里的陌生人去描述长相。`;
}
