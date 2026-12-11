// Addresses the model may use as a new-mail recipient: seen in email results this session,
// or spoken by the user in the current utterance. Kept in memory only.
const known = new Set<string>();

export function rememberAddresses(list: string[]): void {
  for (const a of list) {
    const addr = a.trim().toLowerCase();
    if (addr.includes('@')) known.add(addr);
  }
}

export function isKnownAddress(addr: string, userText: string): boolean {
  const a = addr.trim().toLowerCase();
  if (!a) return false;
  return known.has(a) || userText.toLowerCase().includes(a);
}

export function clearKnownAddresses(): void {
  known.clear();
}
