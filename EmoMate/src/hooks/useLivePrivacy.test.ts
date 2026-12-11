import { renderHook, act } from '@testing-library/react-native';
import { useLivePrivacy } from './useLivePrivacy';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('reads the check at once and follows it every second while active', async () => {
  let allowed = true;
  const check = jest.fn(() => allowed);
  const { result } = await renderHook(() => useLivePrivacy(true, check));
  expect(result.current).toBe(true);
  allowed = false;
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(result.current).toBe(false);
  allowed = true;
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(result.current).toBe(true);
});

test('does not poll while inactive and stops on unmount', async () => {
  const check = jest.fn(() => true);
  const { rerender, unmount } = await renderHook(
    (p: { active: boolean }) => useLivePrivacy(p.active, check),
    { initialProps: { active: false } }
  );
  await act(async () => {
    jest.advanceTimersByTime(3000);
  });
  expect(check).not.toHaveBeenCalled();
  await rerender({ active: true });
  const calls = check.mock.calls.length;
  await unmount();
  await act(async () => {
    jest.advanceTimersByTime(3000);
  });
  expect(check.mock.calls.length).toBe(calls);
});
