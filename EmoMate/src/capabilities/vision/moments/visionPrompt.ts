/**
 * System prompt text for a turn that carries a photo and/or session observations.
 * Copy is fixed by the visual moments plan.
 */

const IMAGE_RULES = `# 你现在看到的画面
用户这句话附带了一张摄像头照片。像视频聊天时朋友瞄了一眼那样接话:挑一个具体的细节说,或者顺着问一句。不要念参数、价格、型号或置信度。看不清就直说。如果画面只是墙、天花板或和话题无关,可以不提。
回复的最后另起一行写 <observation>用第二人称一句话写下你看到了什么,20字以内</observation>,这一行不会被读出来。`;

// Without this the model may describe an old observation as if it were the current view
const NO_IMAGE_NOTE = `这一回合没有新的照片。不要把上面看到过的东西当成现在的画面;如果用户让你看现在的东西,就说你这次没看清,请对方再给你看一下。`;

function observationRules(observationsText: string): string {
  return `# 这次聊天里你看到过的
${observationsText}
和当前话题相关、或者看到类似的东西时,可以自然地提起;标了(已提过)的不要再主动提;不相关就不提。
如果这次回复提到了某条还没提过的观察,在回复最后写 <mentioned>编号,用逗号分隔</mentioned>,这一行不会被读出来。`;
}

export function buildVisionContext(args: {
  hasImage: boolean;
  observationsText: string;
}): string | undefined {
  const parts: string[] = [];
  if (args.observationsText) {
    parts.push(observationRules(args.observationsText));
    if (!args.hasImage) parts.push(NO_IMAGE_NOTE);
  }
  if (args.hasImage) parts.push(IMAGE_RULES);
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}
