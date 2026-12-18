import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';

const mockDelete = jest.fn();
const mockRequest = jest.fn();
let mockState: {
  status: string;
  progress: number;
  error: string | null;
  userDeleted: boolean;
  disabledForRun: boolean;
};
let mockPresent = false;
jest.mock('../capabilities/listen/whisper/whisperModelStore', () => ({
  useWhisperModelStore: (sel: (s: object) => unknown) =>
    sel({ ...mockState, deleteModel: mockDelete, requestDownload: mockRequest }),
}));
jest.mock('../capabilities/listen/whisper/models', () => ({
  TOTAL_MODEL_BYTES: 190970585,
  allModelsPresent: () => mockPresent,
}));

import SpeechRecognitionScreen from './SpeechRecognitionScreen';

const nav = { goBack: jest.fn() } as any;
const base = { status: 'missing', progress: 0, error: null, userDeleted: false, disabledForRun: false };

describe('SpeechRecognitionScreen', () => {
  beforeEach(() => {
    mockDelete.mockReset();
    mockRequest.mockReset();
    mockPresent = false;
  });

  it('ready: shows Whisper and the delete button', async () => {
    mockState = { ...base, status: 'ready', progress: 1 };
    mockPresent = true;
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { getByText } = await render(<SpeechRecognitionScreen navigation={nav} />);
    expect(getByText('当前使用：Whisper 离线识别')).toBeTruthy();
    expect(getByText('约 191 MB')).toBeTruthy();
    await fireEvent.press(getByText('删除模型'));
    expect(alert).toHaveBeenCalled();
  });

  it('downloading: shows the progress', async () => {
    mockState = { ...base, status: 'downloading', progress: 0.63 };
    const { getByText } = await render(<SpeechRecognitionScreen navigation={nav} />);
    expect(getByText('当前使用：iOS 识别')).toBeTruthy();
    expect(getByText('下载中 63%')).toBeTruthy();
  });

  it('deleted: offers the download', async () => {
    mockState = { ...base, userDeleted: true };
    const { getByText } = await render(<SpeechRecognitionScreen navigation={nav} />);
    expect(getByText('已删除')).toBeTruthy();
    expect(getByText('仅在 Wi-Fi 下下载')).toBeTruthy();
    await fireEvent.press(getByText('下载模型'));
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('failed: shows the error', async () => {
    mockState = { ...base, status: 'failed', error: 'size 1 != 2' };
    const { getByText } = await render(<SpeechRecognitionScreen navigation={nav} />);
    expect(getByText('出错：size 1 != 2')).toBeTruthy();
  });
});
