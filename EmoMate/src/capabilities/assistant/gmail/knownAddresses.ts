// Addresses the model may use as a new-mail recipient: seen in email results this session,
// or spoken by the user in the current utterance. Kept in memory only.
const known = new Set<string>();

export function rememberAddresses(list: string[]): void {
  for (const a of list) {
    const addr = a.trim().toLowerCase();
    if (addr.includes('@')) known.add(addr);
  }
}

const EMAIL_RE = /[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/g;

/** Whole-address match: seen in email results, or an address the user wrote in this utterance. */
export function isKnownAddress(addr: string, userText: string): boolean {
  const a = addr.trim().toLowerCase();
  if (!a.includes('@')) return false;
  if (known.has(a)) return true;
  return (userText.toLowerCase().match(EMAIL_RE) ?? ([] as string[])).includes(a);
}

export function clearKnownAddresses(): void {
  known.clear();
}
