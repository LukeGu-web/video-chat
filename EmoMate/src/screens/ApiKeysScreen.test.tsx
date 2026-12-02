import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import ApiKeysScreen from './ApiKeysScreen';
import * as apiKeys from '../capabilities/apiKeys';

jest.mock('../capabilities/apiKeys', () => ({
  getClaudeApiKey: jest.fn(),
  getFishAudioApiKey: jest.fn(),
  setApiKeys: jest.fn(async () => {}),
  clearApiKeys: jest.fn(async () => {}),
  maskKey: jest.requireActual('../capabilities/apiKeys/keyStore').maskKey,
  validateClaudeKey: jest.fn(),
  validateFishKey: jest.fn(),
}));

const mocked = apiKeys as jest.Mocked<typeof apiKeys>;

function makeProps(mode: 'setup' | 'edit') {
  const navigation = {
    replace: jest.fn(),
    goBack: jest.fn(),
    reset: jest.fn(),
  };
  return {
    navigation: navigation as never,
    route: { key: 'ApiKeys', name: 'ApiKeys' as const, params: { mode } },
    nav: navigation,
  };
}

async function renderScreen(mode: 'setup' | 'edit') {
  const { nav, ...props } = makeProps(mode);
  const utils = await render(<ApiKeysScreen {...props} />);
  return { ...utils, nav };
}

beforeEach(() => {
  jest.clearAllMocks();
  mocked.getClaudeApiKey.mockReturnValue(undefined);
  mocked.getFishAudioApiKey.mockReturnValue(undefined);
  mocked.validateClaudeKey.mockResolvedValue({ status: 'valid' });
  mocked.validateFishKey.mockResolvedValue({ status: 'valid' });
});

describe('ApiKeysScreen setup mode', () => {
  test('has no back button', async () => {
    const { queryByTestId } = await renderScreen('setup');
    expect(queryByTestId('back-button')).toBeNull();
  });

  test('Save is disabled until both fields are filled', async () => {
    const { getByTestId } = await renderScreen('setup');
    expect(getByTestId('save-button')).toBeDisabled();
    await fireEvent.changeText(getByTestId('claude-key-input'), 'c');
    expect(getByTestId('save-button')).toBeDisabled();
    await fireEvent.changeText(getByTestId('fish-key-input'), 'f');
    expect(getByTestId('save-button')).not.toBeDisabled();
  });

  test('valid keys are trimmed, validated, saved, then navigates to Home', async () => {
    const { getByTestId, nav } = await renderScreen('setup');
    await fireEvent.changeText(getByTestId('claude-key-input'), '  c-key \n');
    await fireEvent.changeText(getByTestId('fish-key-input'), ' f-key ');
    await fireEvent.press(getByTestId('save-button'));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('Home'));
    expect(mocked.validateClaudeKey).toHaveBeenCalledWith('c-key');
    expect(mocked.validateFishKey).toHaveBeenCalledWith('f-key');
    expect(mocked.setApiKeys).toHaveBeenCalledWith({ claude: 'c-key', fish: 'f-key' });
  });

  test('an invalid Claude key shows an error and saves nothing', async () => {
    mocked.validateClaudeKey.mockResolvedValue({ status: 'invalid' });
    const { getByTestId, findByText, nav } = await renderScreen('setup');
    await fireEvent.changeText(getByTestId('claude-key-input'), 'bad');
    await fireEvent.changeText(getByTestId('fish-key-input'), 'f');
    await fireEvent.press(getByTestId('save-button'));
    expect(await findByText(/Claude API Key 无效/)).toBeTruthy();
    expect(mocked.setApiKeys).not.toHaveBeenCalled();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  test('an unverified result shows the retry message, differs from invalid, and saves nothing', async () => {
    mocked.validateFishKey.mockResolvedValue({
      status: 'unverified',
      message: '暂时无法验证,请检查网络后重试',
    });
    const { getByTestId, findByText, queryByText } = await renderScreen('setup');
    await fireEvent.changeText(getByTestId('claude-key-input'), 'c');
    await fireEvent.changeText(getByTestId('fish-key-input'), 'f');
    await fireEvent.press(getByTestId('save-button'));
    expect(await findByText('暂时无法验证,请检查网络后重试')).toBeTruthy();
    expect(queryByText(/无效/)).toBeNull();
    expect(mocked.setApiKeys).not.toHaveBeenCalled();
  });

  test('pressing Save twice while validating sends one request', async () => {
    let release: (v: { status: 'valid' }) => void = () => {};
    mocked.validateClaudeKey.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      })
    );
    const { getByTestId } = await renderScreen('setup');
    await fireEvent.changeText(getByTestId('claude-key-input'), 'c');
    await fireEvent.changeText(getByTestId('fish-key-input'), 'f');
    // fireEvent awaits async handlers, so the first press is not awaited until released.
    const firstPress = fireEvent.press(getByTestId('save-button'));
    await waitFor(() => expect(getByTestId('save-button')).toBeDisabled());
    await fireEvent.press(getByTestId('save-button'));
    expect(mocked.validateClaudeKey).toHaveBeenCalledTimes(1);
    release({ status: 'valid' });
    await firstPress;
    await waitFor(() => expect(mocked.setApiKeys).toHaveBeenCalledTimes(1));
  });
});

describe('ApiKeysScreen edit mode', () => {
  test('has a back button that leaves without saving', async () => {
    const { getByTestId, nav } = await renderScreen('edit');
    await fireEvent.press(getByTestId('back-button'));
    expect(nav.goBack).toHaveBeenCalled();
    expect(mocked.setApiKeys).not.toHaveBeenCalled();
  });

  test('shows the masked saved key as the placeholder', async () => {
    mocked.getClaudeApiKey.mockReturnValue('abcdwxyz');
    const { getByPlaceholderText } = await renderScreen('edit');
    expect(getByPlaceholderText('••••wxyz')).toBeTruthy();
  });

  test('changing only the Claude field saves only claude', async () => {
    mocked.getClaudeApiKey.mockReturnValue('old-claude');
    mocked.getFishAudioApiKey.mockReturnValue('old-fish');
    const { getByTestId, nav } = await renderScreen('edit');
    await fireEvent.changeText(getByTestId('claude-key-input'), 'new');
    await fireEvent.press(getByTestId('save-button'));
    await waitFor(() => expect(nav.goBack).toHaveBeenCalled());
    expect(mocked.validateFishKey).not.toHaveBeenCalled();
    expect(mocked.setApiKeys).toHaveBeenCalledTimes(1);
    expect(Object.keys(mocked.setApiKeys.mock.calls[0][0])).toEqual(['claude']);
  });

  test('clearing keys confirms, clears, and resets to setup', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.style === 'destructive')?.onPress?.();
    });
    const { getByTestId, nav } = await renderScreen('edit');
    await fireEvent.press(getByTestId('clear-keys-button'));
    await waitFor(() => expect(mocked.clearApiKeys).toHaveBeenCalled());
    expect(nav.reset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: 'ApiKeys', params: { mode: 'setup' } }],
    });
    alertSpy.mockRestore();
  });
});
