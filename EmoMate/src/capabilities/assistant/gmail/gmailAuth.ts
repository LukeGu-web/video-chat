import { AuthRequest, exchangeCodeAsync, refreshAsync, revokeAsync } from 'expo-auth-session';
import { create } from 'zustand';
import { GMAIL_CLIENT_ID, GMAIL_SCOPES, GOOGLE_DISCOVERY, gmailRedirectUri } from './gmailConfig';
import { gmailApi } from './gmailApi';
import { debugLog } from '../../../utils/debug';
import { clearKnownAddresses } from './knownAddresses';
import { clearTokens, loadTokens, saveTokens, type GmailTokens } from './tokenStore';

export type GmailAuthReason = 'signedOut' | 'expired' | 'network';

export class GmailAuthError extends Error {
  readonly reason: GmailAuthReason;
  constructor(reason: GmailAuthReason) {
    super(`Gmail auth: ${reason}`);
    this.name = 'GmailAuthError';
    this.reason = reason;
  }
}

export type GmailAuthStatus = 'signedOut' | 'signedIn' | 'expired';

interface GmailAuthState {
  status: GmailAuthStatus;
  email: string | null;
  hydrate(): void;
  signIn(): Promise<'ok' | 'cancelled' | 'failed'>;
  signOut(): Promise<void>;
}

const REFRESH_MARGIN_MS = 60_000;

// Bumped by signIn and signOut: a refresh that started under an older generation is dropped
let generation = 0;
let inFlight: Promise<string> | null = null;
const bumpGeneration = () => {
  generation++;
  inFlight = null;
};

export const useGmailAuth = create<GmailAuthState>((set) => ({
  status: 'signedOut',
  email: null,
  hydrate() {
    const t = loadTokens();
    set(t ? { status: 'signedIn', email: t.email } : { status: 'signedOut', email: null });
  },
  async signIn() {
    const clientId = GMAIL_CLIENT_ID;
    if (!clientId) return 'failed';
    bumpGeneration();
    try {
      const redirectUri = gmailRedirectUri(clientId);
      const request = new AuthRequest({
        clientId,
        scopes: GMAIL_SCOPES,
        redirectUri,
        usePKCE: true,
        extraParams: { access_type: 'offline', prompt: 'consent' },
      });
      const result = await request.promptAsync(GOOGLE_DISCOVERY);
      if (result.type === 'dismiss' || result.type === 'cancel') return 'cancelled';
      if (result.type !== 'success' || !result.params?.code) return 'failed';
      const response = await exchangeCodeAsync(
        {
          clientId,
          code: result.params.code,
          redirectUri,
          extraParams: { code_verifier: request.codeVerifier ?? '' },
        },
        GOOGLE_DISCOVERY
      );
      if (!response.refreshToken) return 'failed';
      const profile = await gmailApi.getProfile(response.accessToken);
      const tokens: GmailTokens = {
        accessToken: response.accessToken,
        refreshToken: response.refreshToken,
        expiresAt: expiresAtOf(response),
        email: profile.emailAddress,
      };
      saveTokens(tokens);
      set({ status: 'signedIn', email: tokens.email });
      return 'ok';
    } catch (e) {
      // Never log the error object or message: they can carry tokens
      const err = e as { name?: unknown; code?: unknown };
      debugLog('Gmail', 'sign-in failed', { name: err?.name, code: err?.code });
      return 'failed';
    }
  },
  async signOut() {
    bumpGeneration();
    const t = loadTokens();
    if (t && GMAIL_CLIENT_ID) {
      try {
        await revokeAsync({ clientId: GMAIL_CLIENT_ID, token: t.refreshToken }, GOOGLE_DISCOVERY);
      } catch {
        // Best effort: local sign-out must work offline.
      }
    }
    clearTokens();
    clearKnownAddresses();
    set({ status: 'signedOut', email: null });
  },
}));

function expiresAtOf(r: { expiresIn?: number; issuedAt: number }): number {
  // issuedAt is in seconds; default to one hour when the server omits expires_in.
  return (r.issuedAt + (r.expiresIn ?? 3600)) * 1000;
}

async function refresh(t: GmailTokens): Promise<string> {
  if (!GMAIL_CLIENT_ID) throw new GmailAuthError('signedOut');
  const startedIn = generation;
  try {
    const r = await refreshAsync(
      { clientId: GMAIL_CLIENT_ID, refreshToken: t.refreshToken },
      GOOGLE_DISCOVERY
    );
    if (startedIn !== generation) throw new GmailAuthError('signedOut');
    saveTokens({
      ...t,
      accessToken: r.accessToken,
      refreshToken: r.refreshToken || t.refreshToken,
      expiresAt: expiresAtOf(r),
    });
    return r.accessToken;
  } catch (e) {
    if (e instanceof GmailAuthError) throw e;
    // A result from before a sign-in or sign-out must not touch the new state
    if (startedIn !== generation) throw new GmailAuthError('signedOut');
    // Token endpoint errors carry the OAuth error string as `code`.
    if ((e as { code?: unknown })?.code === 'invalid_grant') {
      useGmailAuth.setState({ status: 'expired' });
      throw new GmailAuthError('expired');
    }
    throw new GmailAuthError('network');
  }
}

/**
 * Returns a valid access token, refreshing when under 60 s are left (or when forced).
 * Concurrent refreshes share one request.
 */
export async function getAccessToken(opts?: { force?: boolean }): Promise<string> {
  const t = loadTokens();
  if (!t) throw new GmailAuthError('signedOut');
  if (useGmailAuth.getState().status === 'expired') throw new GmailAuthError('expired');
  if (!opts?.force && t.expiresAt - Date.now() > REFRESH_MARGIN_MS) return t.accessToken;
  if (!inFlight) {
    const p: Promise<string> = refresh(t).finally(() => {
      if (inFlight === p) inFlight = null;
    });
    inFlight = p;
  }
  return inFlight;
}
