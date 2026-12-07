// Tool-call looking text the model sometimes writes as plain text instead of a real tool call.
// It must never be spoken, shown or stored.
const TOOL_TAGS = ['function_calls', 'invoke', 'parameter'] as const;

const COMPLETE_BLOCK = /<(function_calls|invoke|parameter)\b[^>]*>[\s\S]*?<\/\1>/g;
const STRAY_CLOSER = /<\/(function_calls|invoke|parameter)>/g;

/** Removes complete tool-call blocks and stray closing tags (safe on a streaming buffer) */
export function stripCompleteToolCalls(text: string): string {
  return text.replace(COMPLETE_BLOCK, '').replace(STRAY_CLOSER, '');
}

/**
 * Index where an unfinished tool-call tag starts, or -1: an opening tag without its
 * closing tag, an opening tag still missing its ">", or a chunk ending mid-way through "<invoke".
 */
export function findToolCallPartialStart(text: string): number {
  let start = -1;
  const consider = (index: number) => {
    if (index !== -1 && (start === -1 || index < start)) start = index;
  };
  for (const name of TOOL_TAGS) {
    const open = text.lastIndexOf(`<${name}`);
    if (open !== -1) {
      const afterName = text.charAt(open + name.length + 1);
      const isTag = afterName === '' || afterName === '>' || /\s/.test(afterName);
      if (isTag && text.indexOf(`</${name}>`, open) === -1) consider(open);
    }
    const prefix = `<${name}`;
    for (let len = prefix.length - 1; len >= 1; len--) {
      if (text.endsWith(prefix.slice(0, len))) {
        consider(text.length - len);
        break;
      }
    }
  }
  return start;
}

/** Full clean-up for finished text: complete blocks, stray closers and an unterminated tail */
export function stripToolCallText(text: string): string {
  const stripped = stripCompleteToolCalls(text);
  const partial = findToolCallPartialStart(stripped);
  return partial === -1 ? stripped : stripped.slice(0, partial);
}
