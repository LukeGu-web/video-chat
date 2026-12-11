// Opens the saved draft in the Gmail app, or on the web when the app is missing.
import { Linking } from 'react-native';

// Constants so the device experiment can change them
export const GMAIL_APP_URL = 'googlegmail:///';
export const GMAIL_WEB_DRAFTS_URL = 'https://mail.google.com/mail/u/0/#drafts';

export async function openDraftInGmail(_d: { threadId: string; messageId: string }): Promise<void> {
  let hasApp = false;
  try {
    hasApp = await Linking.canOpenURL('googlegmail://');
  } catch {
    // Probe failed: use the web page
  }
  await Linking.openURL(hasApp ? GMAIL_APP_URL : GMAIL_WEB_DRAFTS_URL);
}
