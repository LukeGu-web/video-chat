import * as SecureStore from 'expo-secure-store';
import { __resetTokenCacheForTests, loadTokens, saveTokens } from './tokenStore';

const mockPrompt = jest.fn();
const mockExchange = jest.fn();
const mockRefresh = jest.fn();
const mockRevoke = jest.fn();
const mockGetProfile = jest.fn();

jest.mock('expo-auth-session', () => ({
  AuthRequest: jest.fn().mockImplementation(() => ({
    codeVerifier: 'verifier',
    promptAsync: (...a: unknown[]) => mockPrompt(...a),
  })),
  exchangeCodeAsync: (...a: unknown[]) => mockExchange(...a),
  refreshAsync: (...a: unknown[]) => mockRefresh(...a),
  revokeAsync: (...a: unknown[]) => mockRevoke(...a),
}));

jest.mock('./gmailConfig', () => ({
  ...jest.requireActual('./gmailConfig'),
  GMAIL_CLIENT_ID: 'abc.apps.googleusercontent.com',
}));

jest.mock('./gmailApi', () => ({
  gmailApi: { getProfile: (...a: unknown[]) => mockGetProfile(...a) },
}));

const mockDebugLog = jest.fn();
jest.mock('../../../utils/debug', () => ({ debugLog: (...a: unknown[]) => mockDebugLog(...a) }));

import { GmailAuthError, getAccessToken, useGmailAuth } from './gmailAuth';
import { isKnownAddress, rememberAddresses } from './knownAddresses';

const mockStore = SecureStore as unknown as { __reset(): void };
const nowSec = () => Math.floor(Date.now() / 1000);

function seed(expiresInMs: number) {
  saveTokens({
    accessToken: 'old',
    refreshToken: 'refresh1',
    expiresAt: Date.now() + expiresInMs,
    email: 'me@x.com',
  });
  useGmailAuth.getState().hydrate();
}

beforeEach(() => {
  mockStore.__reset();
  __resetTokenCacheForTests();
  jest.restoreAllMocks();
  jest.clearAllMocks();
  useGmailAuth.setState({ status: 'signedOut', email: null });
});

describe('getAccessToken', () => {
  it('throws signedOut without tokens', async () => {
    await expect(getAccessToken()).rejects.toMatchObject({ reason: 'signedOut' });
  });

  it('returns the stored token when fresh, without refreshing', async () => {
    seed(10 * 60_000);
    await expect(getAccessToken()).resolves.toBe('old');
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('refreshes within 60 s of expiry and keeps the refresh token when none is returned', async () => {
    seed(30_000);
    mockRefresh.mockResolvedValue({ accessToken: 'new', expiresIn: 3600, issuedAt: nowSec() });
    await expect(getAccessToken()).resolves.toBe('new');
    await Promise.resolve();
    const saved = loadTokens()!;
    expect(saved.accessToken).toBe('new');
    expect(saved.refreshToken).toBe('refresh1');
    expect(saved.email).toBe('me@x.com');
    expect(saved.expiresAt).toBeGreaterThan(Date.now() + 3000_000);
  });

  it('shares one refresh between concurrent callers', async () => {
    seed(1000);
    mockRefresh.mockResolvedValue({ accessToken: 'new', expiresIn: 3600, issuedAt: nowSec() });
    const [a, b] = await Promise.all([getAccessToken(), getAccessToken()]);
    expect([a, b]).toEqual(['new', 'new']);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('marks expired on invalid_grant and keeps the tokens', async () => {
    seed(1000);
    mockRefresh.mockRejectedValue(Object.assign(new Error('bad'), { code: 'invalid_grant' }));
    await expect(getAccessToken()).rejects.toMatchObject({ reason: 'expired' });
    expect(useGmailAuth.getState().status).toBe('expired');
    expect(useGmailAuth.getState().email).toBe('me@x.com');
    expect(loadTokens()).not.toBeNull();
    await expect(getAccessToken()).rejects.toBeInstanceOf(GmailAuthError);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('leaves status signedIn on a network error', async () => {
    seed(1000);
    mockRefresh.mockRejectedValue(new TypeError('Network request failed'));
    await expect(getAccessToken()).rejects.toMatchObject({ reason: 'network' });
    expect(useGmailAuth.getState().status).toBe('signedIn');
  });
});

describe('signIn', () => {
  const success = { type: 'success', params: { code: 'the-code' } };
  const tokenResponse = {
    accessToken: 'acc',
    refreshToken: 'ref',
    expiresIn: 3600,
    issuedAt: nowSec(),
  };

  it('saves tokens and the profile email', async () => {
    mockPrompt.mockResolvedValue(success);
    mockExchange.mockResolvedValue(tokenResponse);
    mockGetProfile.mockResolvedValue({ emailAddress: 'me@x.com' });
    await expect(useGmailAuth.getState().signIn()).resolves.toBe('ok');
    expect(mockExchange.mock.calls[0][0]).toMatchObject({
      code: 'the-code',
      extraParams: { code_verifier: 'verifier' },
    });
    expect(mockGetProfile).toHaveBeenCalledWith('acc');
    await Promise.resolve();
    expect(loadTokens()).toMatchObject({ accessToken: 'acc', refreshToken: 'ref', email: 'me@x.com' });
    expect(useGmailAuth.getState()).toMatchObject({ status: 'signedIn', email: 'me@x.com' });
  });

  it('returns cancelled on dismiss and saves nothing', async () => {
    mockPrompt.mockResolvedValue({ type: 'dismiss' });
    await expect(useGmailAuth.getState().signIn()).resolves.toBe('cancelled');
    expect(loadTokens()).toBeNull();
    expect(useGmailAuth.getState().status).toBe('signedOut');
  });

  it('fails without a refresh token', async () => {
    mockPrompt.mockResolvedValue(success);
    mockExchange.mockResolvedValue({ ...tokenResponse, refreshToken: undefined });
    await expect(useGmailAuth.getState().signIn()).resolves.toBe('failed');
    expect(loadTokens()).toBeNull();
  });

  it('fails on an error result', async () => {
    mockPrompt.mockResolvedValue({ type: 'error' });
    await expect(useGmailAuth.getState().signIn()).resolves.toBe('failed');
  });

  it('a thrown error logs only its name and code, never tokens', async () => {
    mockPrompt.mockResolvedValue(success);
    mockExchange.mockRejectedValue(Object.assign(new Error('secret-token-123'), { code: 'invalid_request' }));
    await expect(useGmailAuth.getState().signIn()).resolves.toBe('failed');
    expect(mockDebugLog).toHaveBeenCalledWith('Gmail', expect.any(String), { name: 'Error', code: 'invalid_request' });
    expect(JSON.stringify(mockDebugLog.mock.calls)).not.toContain('secret-token-123');
  });
});

describe('stale Keychain reads', () => {
  it('getAccessToken sees tokens saved by signIn when the async write never lands', async () => {
    jest.spyOn(SecureStore, 'setItemAsync').mockReturnValue(new Promise(() => {}));
    mockPrompt.mockResolvedValue({ type: 'success', params: { code: 'c' } });
    mockExchange.mockResolvedValue({
      accessToken: 'acc',
      refreshToken: 'ref',
      expiresIn: 3600,
      issuedAt: nowSec(),
    });
    mockGetProfile.mockResolvedValue({ emailAddress: 'me@x.com' });
    await expect(useGmailAuth.getState().signIn()).resolves.toBe('ok');
    await expect(getAccessToken()).resolves.toBe('acc');
  });

  it('getAccessToken does not refresh twice after a refresh whose write has not landed', async () => {
    seed(1000);
    jest.spyOn(SecureStore, 'setItemAsync').mockReturnValue(new Promise(() => {}));
    mockRefresh.mockResolvedValue({ accessToken: 'new', expiresIn: 3600, issuedAt: nowSec() });
    await getAccessToken();
    await expect(getAccessToken()).resolves.toBe('new');
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('getAccessToken reports signedOut right after signOut even if the delete has not landed', async () => {
    seed(60_000);
    mockRevoke.mockResolvedValue(true);
    jest.spyOn(SecureStore, 'deleteItemAsync').mockReturnValue(new Promise(() => {}));
    await useGmailAuth.getState().signOut();
    await expect(getAccessToken()).rejects.toMatchObject({ reason: 'signedOut' });
  });
});

describe('signOut', () => {
  it('clears tokens even when revoke fails', async () => {
    seed(60_000);
    mockRevoke.mockRejectedValue(new Error('offline'));
    await useGmailAuth.getState().signOut();
    await Promise.resolve();
    expect(loadTokens()).toBeNull();
    expect(useGmailAuth.getState()).toMatchObject({ status: 'signedOut', email: null });
    expect(mockRevoke.mock.calls[0][0]).toMatchObject({ token: 'refresh1' });
  });
});

describe('signOut and refresh', () => {
  it('signOut forgets the known addresses', async () => {
    seed(60_000);
    rememberAddresses(['a@b.com']);
    mockRevoke.mockResolvedValue(true);
    await useGmailAuth.getState().signOut();
    expect(isKnownAddress('a@b.com', '')).toBe(false);
  });

  it('a refresh finishing after signOut writes nothing back', async () => {
    seed(1000);
    let resolveRefresh!: (v: unknown) => void;
    mockRefresh.mockReturnValue(new Promise((r) => (resolveRefresh = r)));
    mockRevoke.mockResolvedValue(true);
    const pending = getAccessToken().catch((e) => e);
    await useGmailAuth.getState().signOut();
    resolveRefresh({ accessToken: 'new', expiresIn: 3600, issuedAt: nowSec() });
    await expect(pending).resolves.toBeInstanceOf(GmailAuthError);
    await Promise.resolve();
    expect(loadTokens()).toBeNull();
    expect(useGmailAuth.getState().status).toBe('signedOut');
  });

  it('an invalid_grant arriving after signOut does not set expired', async () => {
    seed(1000);
    let rejectRefresh!: (e: unknown) => void;
    mockRefresh.mockReturnValue(new Promise((_, rej) => (rejectRefresh = rej)));
    mockRevoke.mockResolvedValue(true);
    const pending = getAccessToken().catch((e) => e);
    await useGmailAuth.getState().signOut();
    rejectRefresh(Object.assign(new Error('bad'), { code: 'invalid_grant' }));
    await pending;
    expect(useGmailAuth.getState().status).toBe('signedOut');
  });
});
