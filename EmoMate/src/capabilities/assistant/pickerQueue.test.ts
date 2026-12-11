import { createPickerQueue } from './pickerQueue';

describe('pickerQueue', () => {
  test('a second request waits until the first card closes', async () => {
    const shown: (string | null)[] = [];
    const q = createPickerQueue<string>((item) => shown.push(item));
    const first = q.request('event');
    const second = q.request('reminder');
    expect(shown).toEqual(['event']);
    q.finish('cal-1');
    await expect(first).resolves.toBe('cal-1');
    expect(shown).toEqual(['event', 'reminder']);
    q.finish('list-1');
    await expect(second).resolves.toBe('list-1');
    expect(shown).toEqual(['event', 'reminder', null]);
  });

  test('cancelAll resolves the open card and every queued one with null', async () => {
    const shown: (string | null)[] = [];
    const q = createPickerQueue<string>((item) => shown.push(item));
    const first = q.request('event');
    const second = q.request('reminder');
    q.cancelAll();
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toBeNull();
    expect(shown).toEqual(['event', null]);
    // A later request opens normally
    const third = q.request('event');
    expect(shown).toEqual(['event', null, 'event']);
    q.finish(null);
    await expect(third).resolves.toBeNull();
  });

  test('finish without an open card does nothing', () => {
    const onShow = jest.fn();
    const q = createPickerQueue<string>(onShow);
    q.finish('x');
    q.cancelAll();
    expect(onShow).not.toHaveBeenCalled();
  });
});
