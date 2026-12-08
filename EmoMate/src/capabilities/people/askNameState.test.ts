import { askedNameSession, clearAskedName, markNameAsked } from './askNameState';

describe('askNameState', () => {
  afterEach(() => clearAskedName());
  it('remembers the session whose prompt asked the name until cleared (account reset)', () => {
    expect(askedNameSession()).toBeNull();
    markNameAsked('s1');
    expect(askedNameSession()).toBe('s1');
    clearAskedName();
    expect(askedNameSession()).toBeNull();
  });
});
