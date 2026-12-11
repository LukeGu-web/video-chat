/** Block 3 of the system prompt: short-term memory (last 30 minutes of this session). */

export function buildShortTermBlock(args: {
  recentLines?: string;
  observations: string;
  followUp?: string;
  /** Pre-formatted working-memory section (what she just did for the user) */
  assistantWork?: string;
}): string | undefined {
  const sections: string[] = [];
  if (args.recentLines) sections.push(`## 刚才见过的人\n${args.recentLines}`);
  if (args.observations) {
    sections.push(
      `## 最近的变化\n${args.observations}\n和当前话题相关、或者看到类似的东西时,可以自然地提起;标了(已提过)的不要再主动提;不相关就不提。`
    );
  }
  if (args.followUp) {
    sections.push(
      `## 你还不知道的事\n只有当前话题刚好相关时,才像朋友一样顺口问一句,不相关就别问,一次最多问一个,不要像填表。\n${args.followUp}`
    );
  }
  if (args.assistantWork) sections.push(args.assistantWork);
  if (sections.length === 0) return undefined;
  return `# 短期记忆\n这是这次聊天最近 30 分钟里发生的事,不是现在的画面。\n${sections.join('\n')}`;
}
