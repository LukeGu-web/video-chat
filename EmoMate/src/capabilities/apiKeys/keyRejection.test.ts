import { reportKeyRejected, subscribeKeyRejected } from './keyRejection';

describe('keyRejection', () => {
  test('a listener receives the provider', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeKeyRejected(listener);
    reportKeyRejected('claude');
    expect(listener).toHaveBeenCalledWith('claude');
    unsubscribe();
  });

  test('unsubscribe stops delivery', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeKeyRejected(listener);
    unsubscribe();
    reportKeyRejected('fish');
    expect(listener).not.toHaveBeenCalled();
  });

  test('a throwing listener does not block the others', () => {
    const bad = jest.fn(() => {
      throw new Error('boom');
    });
    const good = jest.fn();
    const u1 = subscribeKeyRejected(bad);
    const u2 = subscribeKeyRejected(good);
    expect(() => reportKeyRejected('fish')).not.toThrow();
    expect(good).toHaveBeenCalledWith('fish');
    u1();
    u2();
  });
});
