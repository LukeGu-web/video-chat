/**
 * System prompt text for a turn that carries a photo and/or session observations.
 * Copy is fixed by the visual moments plan.
 */

export const IMAGE_RULES = `# 你现在看到的画面
用户这句话附带了一张摄像头照片。像视频聊天时朋友瞄了一眼那样接话:挑一个具体的细节说,或者顺着问一句。不要念参数、价格、型号或置信度。看不清就直说。如果画面只是墙、天花板或和话题无关,可以不提。
回复的最后另起一行写 <observation>用第二人称一句话写下你看到了什么,20字以内</observation>,这一行不会被读出来。`;

// Without this the model may describe an old observation as if it were the current view
const NO_IMAGE_NOTE = `这一回合没有新的照片。不要把上面看到过的东西当成现在的画面;如果用户让你看现在的东西,就说你这次没看清,请对方再给你看一下。`;

// The photo of people stayed on the phone: recognition (as text) is what she knows about it
const PHOTO_ON_PHONE_NOTE = `用户这句话拍了一张照片,照片里的人已经在手机上认出来了(见"镜头里现在的人")。照片本身没有发给你:不要描述画面,也不要说没看清或看不到,直接按认人结果回应。`;

// Recognized people are in view but no photo was taken: asking who they are needs no picture
const PEOPLE_IN_VIEW_NOTE = `镜头里的人已经在手机上认出来了(见"镜头里现在的人"),认人不需要看照片:问到他们时不要说没看清或看不到,直接按认人结果回应。这一回合没有新的照片,不要把上面看到过的东西当成现在的画面;如果用户让你看别的东西,就说你这次没看清,请对方再给你看一下。`;

// Same note when the look tool is offered: look instead of saying it did not see
const PEOPLE_IN_VIEW_NOTE_WITH_LOOK = `镜头里的人已经在手机上认出来了(见"镜头里现在的人"),认人不需要看照片:问到他们时不要说没看清或看不到,直接按认人结果回应。这一回合没有新的照片,不要把上面看到过的东西当成现在的画面;如果需要看现在的画面,就调用 look_at_camera 看一眼。`;

// When the look tool is offered, the model should look instead of saying it did not see
const NO_IMAGE_NOTE_WITH_LOOK = `这一回合没有新的照片。不要把上面看到过的东西当成现在的画面;如果需要看现在的画面,就调用 look_at_camera 看一眼。`;

const LOOK_RULES = `你可以调用 look_at_camera 看一眼用户摄像头现在的画面。只有当回答这句话需要看到用户正在给你看的东西时才调用(比如用户问"好看吗""这个怎么样",而你们在聊他手里或身上的东西)。普通聊天不要调用。调用前可以先自然地说一句,比如"我看看~"。`;

function observationRules(observationsText: string): string {
  return `# 最近的变化
${observationsText}
和当前话题相关、或者看到类似的东西时,可以自然地提起;标了(已提过)的不要再主动提;不相关就不提。
如果这次回复提到了某条还没提过的观察,在回复最后写 <mentioned>编号,用逗号分隔</mentioned>,这一行不会被读出来。`;
}

export function buildVisionContext(args: {
  hasImage: boolean;
  /** A photo of people was taken this turn but kept on the phone (told by recognition) */
  photoKeptOnPhone?: boolean;
  /** Recognized people are in view right now (on the phone, without a photo for Claude) */
  peopleInView?: boolean;
  observationsText: string;
  /** look_at_camera may be called this turn (tool_choice auto) */
  lookOffered?: boolean;
}): string | undefined {
  const parts: string[] = [];
  if (args.observationsText) {
    parts.push(observationRules(args.observationsText));
    if (!args.hasImage && !args.photoKeptOnPhone && !args.peopleInView) {
      parts.push(args.lookOffered ? NO_IMAGE_NOTE_WITH_LOOK : NO_IMAGE_NOTE);
    }
  }
  if (args.photoKeptOnPhone) parts.push(PHOTO_ON_PHONE_NOTE);
  else if (args.peopleInView && !args.hasImage)
    parts.push(args.lookOffered ? PEOPLE_IN_VIEW_NOTE_WITH_LOOK : PEOPLE_IN_VIEW_NOTE);
  if (args.hasImage) parts.push(IMAGE_RULES);
  if (args.lookOffered) parts.push(LOOK_RULES);
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}
