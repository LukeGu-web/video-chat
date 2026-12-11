// Default-calendar picker cards, one at a time: a second request waits until the first card closes.

export interface PickerQueue<T> {
  /** Resolves with the chosen calendar id, or null when dismissed/cancelled */
  request: (item: T) => Promise<string | null>;
  /** Closes the open card with this answer; the next queued card opens */
  finish: (id: string | null) => void;
  /** Closes the open card and drops every queued one, all resolved with null */
  cancelAll: () => void;
}

export function createPickerQueue<T>(onShow: (item: T | null) => void): PickerQueue<T> {
  type Entry = { item: T; resolve: (id: string | null) => void };
  let current: Entry | null = null;
  const waiting: Entry[] = [];

  const showNext = () => {
    current = waiting.shift() ?? null;
    onShow(current ? current.item : null);
  };

  return {
    request: (item) =>
      new Promise<string | null>((resolve) => {
        waiting.push({ item, resolve });
        if (!current) showNext();
      }),
    finish: (id) => {
      if (!current) return;
      const done = current;
      showNext();
      done.resolve(id);
    },
    cancelAll: () => {
      if (!current && waiting.length === 0) return;
      const all = [...(current ? [current] : []), ...waiting.splice(0)];
      current = null;
      onShow(null);
      all.forEach((e) => e.resolve(null));
    },
  };
}
