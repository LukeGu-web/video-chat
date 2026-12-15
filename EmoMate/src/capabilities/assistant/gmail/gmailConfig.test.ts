const CLIENT_ID = '123-abc.apps.googleusercontent.com';

function loadWithExtra(extra: Record<string, unknown> | undefined) {
  jest.resetModules();
  jest.doMock('expo-constants', () => ({
    __esModule: true,
    default: { expoConfig: { extra } },
  }));
  let mod: typeof import('./gmailConfig');
  jest.isolateModules(() => {
    mod = require('./gmailConfig');
  });
  return mod!;
}

describe('gmailConfig', () => {
  test('gmailEnabled is true when a client id is configured', () => {
    const m = loadWithExtra({ googleIosClientId: CLIENT_ID });
    expect(m.GMAIL_CLIENT_ID).toBe(CLIENT_ID);
    expect(m.gmailEnabled()).toBe(true);
  });

  test('gmailEnabled is false without a client id', () => {
    expect(loadWithExtra({}).gmailEnabled()).toBe(false);
    expect(loadWithExtra(undefined).gmailEnabled()).toBe(false);
    expect(loadWithExtra({ googleIosClientId: '' }).gmailEnabled()).toBe(false);
  });

  test('gmailRedirectUri uses the reversed client id', () => {
    const m = loadWithExtra({});
    expect(m.gmailRedirectUri(CLIENT_ID)).toBe('com.googleusercontent.apps.123-abc:/oauthredirect');
  });

  test('scopes are read-only plus compose, no send', () => {
    const m = loadWithExtra({});
    expect(m.GMAIL_SCOPES).toEqual([
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.compose',
    ]);
  });

  test('discovery endpoints', () => {
    expect(loadWithExtra({}).GOOGLE_DISCOVERY).toEqual({
      authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenEndpoint: 'https://oauth2.googleapis.com/token',
      revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
    });
  });
});
