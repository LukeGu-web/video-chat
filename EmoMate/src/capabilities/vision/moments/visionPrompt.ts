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
const PEOPLE_IN_VIEW_NOTE_WITH_LOOK = `镜头里的人已经在手机上认出来了(见"镜头里现在的人"),是谁不需要看照片:问到他们是谁时不要说没看清或看不到,直接按认人结果回应。这一回合没有新的照片;问到他们现在什么样时,按下面的规则调用 look_at_camera 看一眼,不要照着之前看到的或聊过的描述回答。`;

// When the look tool is offered: look (per LOOK_RULES) instead of trusting an old picture
const NO_IMAGE_NOTE_WITH_LOOK = `这一回合没有新的照片。不要把上面看到过的东西当成现在的画面;问到画面现在什么样时,按下面的规则调用 look_at_camera 看一眼。`;

const LOOK_RULES = `你可以调用 look_at_camera 看一眼用户摄像头现在的画面。什么时候看:
- 用户问画面里的人或东西现在什么样(穿什么、拿着什么、发型、好不好看、"这个怎么样"):一定先调用看一眼。画面随时会变,之前看到的、聊过的都不算数,刚看过也要重新看。
- 问是谁、问表情或心情、问和画面无关的事(比如这个人最近忙不忙)、普通聊天:都不要调用。是谁和表情看"镜头里现在的人"。
调用前可以先自然地说一句,比如"我看看~";说了"我看看"就一定要调用,不要只说不看。`;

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
