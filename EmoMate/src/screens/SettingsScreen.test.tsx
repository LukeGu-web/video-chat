import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockToggle = jest.fn();
jest.mock('../store/listeningStore', () => ({
  useListeningStore: (sel: (s: object) => unknown) => sel({ isMicMuted: false, toggleMicMuted: mockToggle }),
}));
const mockReset = jest.fn();
jest.mock('../capabilities/account', () => ({ resetAllData: () => mockReset() }));
const mockGmailEnabled = jest.fn();
jest.mock('../capabilities/assistant/gmail/gmailConfig', () => ({ gmailEnabled: () => mockGmailEnabled() }));

import SettingsScreen from './SettingsScreen';

type AlertButton = { text?: string; onPress?: () => void };

describe('SettingsScreen', () => {
  const nav = { navigate: jest.fn(), goBack: jest.fn(), reset: jest.fn() };
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGmailEnabled.mockReturnValue(false);
    mockReset.mockResolvedValue(undefined);
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  const renderScreen = () => render(<SettingsScreen navigation={nav as any} />);

  it('shows the four section titles', async () => {
    const { getByText, getAllByText } = await renderScreen();
    expect(getByText('记录')).toBeTruthy();
    expect(getAllByText('人物').length).toBe(2); // section title + row
    expect(getByText('配置')).toBeTruthy();
    expect(getByText('通用')).toBeTruthy();
  });

  it.each([
    ['聊天记录', 'ChatHistory', undefined],
    ['观察记录', 'ObservationTimeline', undefined],
    ['助手记录', 'AssistantLog', undefined],
    ['人物', 'People', undefined],
    ['API Key', 'ApiKeys', { mode: 'edit' }],
    ['语音识别', 'SpeechRecognition', undefined],
  ])('row %s navigates to %s', async (label, route, params) => {
    const { getAllByText } = await renderScreen();
    await fireEvent.press(getAllByText(label).at(-1)!);
    if (params) expect(nav.navigate).toHaveBeenCalledWith(route, params);
    else expect(nav.navigate).toHaveBeenCalledWith(route);
  });

  it('hides Gmail when not configured', async () => {
    const { queryByText } = await renderScreen();
    expect(queryByText('Gmail')).toBeNull();
  });

  it('shows Gmail when configured and navigates', async () => {
    mockGmailEnabled.mockReturnValue(true);
    const { getByText } = await renderScreen();
    await fireEvent.press(getByText('Gmail'));
    expect(nav.navigate).toHaveBeenCalledWith('Gmail');
  });

  it('mute switch toggles without navigating', async () => {
    const { getByRole } = await renderScreen();
    await fireEvent(getByRole('switch'), 'valueChange', true);
    expect(mockToggle).toHaveBeenCalledTimes(1);
    expect(nav.navigate).not.toHaveBeenCalled();
  });

  it('tapping the mute row label toggles mute, like the old menu row', async () => {
    const { getByText } = await renderScreen();
    await fireEvent.press(getByText('麦克风静音'));
    expect(mockToggle).toHaveBeenCalledTimes(1);
    expect(nav.navigate).not.toHaveBeenCalled();
  });

  it('back goes back', async () => {
    const { getByText } = await renderScreen();
    await fireEvent.press(getByText('← 返回'));
    expect(nav.goBack).toHaveBeenCalledTimes(1);
  });

  it('reset asks first; 重置 resets data then goes to Welcome', async () => {
    const { getByText } = await renderScreen();
    await fireEvent.press(getByText('重置账户'));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('重置账户');
    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    buttons.find((b) => b.text === '重置')!.onPress!();
    expect(mockReset).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(nav.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Welcome' }] })
    );
  });

  it('reset cancel does nothing', async () => {
    const { getByText } = await renderScreen();
    await fireEvent.press(getByText('重置账户'));
    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    buttons.find((b) => b.text === '取消')!.onPress?.();
    expect(mockReset).not.toHaveBeenCalled();
    expect(nav.reset).not.toHaveBeenCalled();
  });
});
