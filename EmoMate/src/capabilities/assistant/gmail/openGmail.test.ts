import { Linking } from 'react-native';
import { openDraftInGmail, GMAIL_APP_URL, GMAIL_WEB_DRAFTS_URL } from './openGmail';

const canOpen = jest.spyOn(Linking, 'canOpenURL');
const openURL = jest.spyOn(Linking, 'openURL');

beforeEach(() => {
  jest.clearAllMocks();
  openURL.mockResolvedValue(true as never);
});

const ids = { threadId: 't1', messageId: 'm1' };

it('opens the Gmail app when it can', async () => {
  canOpen.mockResolvedValue(true);
  await openDraftInGmail(ids);
  expect(canOpen).toHaveBeenCalledWith('googlegmail://');
  expect(openURL).toHaveBeenCalledWith(GMAIL_APP_URL);
  expect(GMAIL_APP_URL).toBe('googlegmail:///');
});

it('falls back to the web drafts page', async () => {
  canOpen.mockResolvedValue(false);
  await openDraftInGmail(ids);
  expect(openURL).toHaveBeenCalledWith('https://mail.google.com/mail/u/0/#drafts');
  expect(GMAIL_WEB_DRAFTS_URL).toBe('https://mail.google.com/mail/u/0/#drafts');
});

it('falls back to the web page when the probe throws', async () => {
  canOpen.mockRejectedValue(new Error('no'));
  await openDraftInGmail(ids);
  expect(openURL).toHaveBeenCalledWith(GMAIL_WEB_DRAFTS_URL);
});
