import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

const mockSignIn = jest.fn();
const mockSignOut = jest.fn();
let mockState: { status: string; email: string | null };
jest.mock('../capabilities/assistant/gmail/gmailAuth', () => ({
  useGmailAuth: (sel: (s: object) => unknown) =>
    sel({ ...mockState, signIn: mockSignIn, signOut: mockSignOut }),
}));

import GmailScreen from './GmailScreen';

const nav = { goBack: jest.fn() } as any;

describe('GmailScreen', () => {
  beforeEach(() => {
    mockSignIn.mockReset();
    mockSignOut.mockReset();
    mockSignIn.mockResolvedValue('ok');
    mockSignOut.mockResolvedValue(undefined);
  });

  it('signedOut: shows the sign-in button and calls signIn', async () => {
    mockState = { status: 'signedOut', email: null };
    const { getByText } = await render(<GmailScreen navigation={nav} />);
    await fireEvent.press(getByText('登录 Gmail'));
    expect(mockSignIn).toHaveBeenCalledTimes(1);
    expect(getByText('兰兰只能读邮件和存草稿,发送要你在 Gmail 里自己点。')).toBeTruthy();
  });

  it('signedIn: shows the address and sign-out', async () => {
    mockState = { status: 'signedIn', email: 'a@b.com' };
    const { getByText } = await render(<GmailScreen navigation={nav} />);
    expect(getByText('a@b.com')).toBeTruthy();
    await fireEvent.press(getByText('退出登录'));
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('expired: asks to sign in again', async () => {
    mockState = { status: 'expired', email: 'a@b.com' };
    const { getByText } = await render(<GmailScreen navigation={nav} />);
    expect(getByText('Gmail 需要重新登录')).toBeTruthy();
    await fireEvent.press(getByText('重新登录'));
    expect(mockSignIn).toHaveBeenCalledTimes(1);
  });

  it('failed sign-in shows a retry hint', async () => {
    mockState = { status: 'signedOut', email: null };
    mockSignIn.mockResolvedValue('failed');
    const { getByText } = await render(<GmailScreen navigation={nav} />);
    await fireEvent.press(getByText('登录 Gmail'));
    await waitFor(() => expect(getByText('登录没有成功,再试一次')).toBeTruthy());
  });

  it('a second tap while signing in does not start another sign-in', async () => {
    mockState = { status: 'signedOut', email: null };
    let release!: (v: string) => void;
    mockSignIn.mockReturnValue(new Promise((r) => (release = r)));
    const { getByText } = await render(<GmailScreen navigation={nav} />);
    await fireEvent.press(getByText('登录 Gmail'));
    await fireEvent.press(getByText('登录 Gmail'));
    expect(mockSignIn).toHaveBeenCalledTimes(1);
    release('ok');
  });
});
