import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate, reset: jest.fn() }) }));
jest.mock('../store/listeningStore', () => ({
  useListeningStore: (sel: (s: object) => unknown) => sel({ isMicMuted: false, toggleMicMuted: jest.fn() }),
}));
jest.mock('../capabilities/account', () => ({ resetAllData: jest.fn() }));
const mockGmailEnabled = jest.fn();
jest.mock('../capabilities/assistant/gmail/gmailConfig', () => ({ gmailEnabled: () => mockGmailEnabled() }));

import Header from './Header';

describe('Header settings menu state (pauses the home screen)', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockGmailEnabled.mockReturnValue(false);
  });

  it('reports open, then closed when the user closes the menu', async () => {
    const onMenuOpenChange = jest.fn();
    const { getByText } = await render(<Header onMenuOpenChange={onMenuOpenChange} />);
    await fireEvent.press(getByText('⚙️'));
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(true);
    await fireEvent.press(getByText('关闭'));
    expect(onMenuOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('opening a page from the menu does not report closed (no mic flash before the page shows)', async () => {
    const onMenuOpenChange = jest.fn();
    const { getByText } = await render(<Header onMenuOpenChange={onMenuOpenChange} />);
    await fireEvent.press(getByText('⚙️'));
    await fireEvent.press(getByText('助手记录'));
    expect(mockNavigate).toHaveBeenCalledWith('AssistantLog');
    expect(onMenuOpenChange.mock.calls).toEqual([[true]]);
  });

  it('hides the Gmail item when Gmail is not configured', async () => {
    const { getByText, queryByText } = await render(<Header />);
    await fireEvent.press(getByText('⚙️'));
    expect(queryByText('Gmail')).toBeNull();
  });

  it('shows the Gmail item when configured and navigates to it', async () => {
    mockGmailEnabled.mockReturnValue(true);
    const { getByText } = await render(<Header />);
    await fireEvent.press(getByText('⚙️'));
    await fireEvent.press(getByText('Gmail'));
    expect(mockNavigate).toHaveBeenCalledWith('Gmail');
  });
});
