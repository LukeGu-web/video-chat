import Constants from 'expo-constants';

/** Google iOS OAuth client id from .env (via app config extra); undefined when not set. */
export const GMAIL_CLIENT_ID: string | undefined =
  Constants.expoConfig?.extra?.googleIosClientId || undefined;

/** Gmail is switched on only when a client id is configured. */
export function gmailEnabled(): boolean {
  return !!GMAIL_CLIENT_ID;
}

/**
 * Read access plus drafts. gmail.compose is the narrowest scope that can write drafts, but it
 * also allows sending: the app never sends because gmailApi has no send call and no tool sends
 * (gmailApi.test.ts pins the method list).
 */
export const GMAIL_SCOPES: string[] = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
];

export const GOOGLE_DISCOVERY = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
};

/**
 * Redirect URI for the iOS client: the reversed client id is the URL scheme.
 * (Same logic as reversedClientId in app.config.ts, which the app bundle cannot import.)
 */
export function gmailRedirectUri(clientId: string): string {
  return `${clientId.split('.').reverse().join('.')}:/oauthredirect`;
}
