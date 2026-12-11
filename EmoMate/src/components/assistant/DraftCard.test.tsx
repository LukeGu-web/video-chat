import React from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { DraftCard } from './DraftCard';
import type { DraftCardData } from '../../capabilities/assistant/types';

const mockOpen = jest.fn();
jest.mock('../../capabilities/assistant/gmail/openGmail', () => ({
  openDraftInGmail: (...a: unknown[]) => mockOpen(...a),
}));

const draft: DraftCardData = {
  actionId: 'a1',
  messageId: 'm1',
  threadId: 't1',
  to: ['amy@example.com'],
  subject: '周五的会',
  preview: '你好,周五下午三点可以吗',
  private: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

it('renders nothing without a draft', async () => {
  const { toJSON } = await render(<DraftCard draft={null} onOpen={jest.fn()} onDelete={jest.fn()} onClose={jest.fn()} />);
  expect(toJSON()).toBeNull();
});

it('shows recipient, subject and preview for a shareable draft', async () => {
  const { getByText } = await render(<DraftCard draft={draft} onOpen={jest.fn()} onDelete={jest.fn()} onClose={jest.fn()} />);
  getByText(/给 amy@example.com/);
  getByText('周五的会');
  getByText('你好,周五下午三点可以吗');
});

it('hides everything but the saved note when private', async () => {
  const { getByText, queryByText } = await render(
    <DraftCard draft={{ ...draft, private: true }} onOpen={jest.fn()} onDelete={jest.fn()} onClose={jest.fn()} />
  );
  getByText('草稿已存好');
  expect(queryByText(/amy@example.com/)).toBeNull();
  expect(queryByText('周五的会')).toBeNull();
  expect(queryByText('你好,周五下午三点可以吗')).toBeNull();
});

it('opens Gmail with the ids', async () => {
  const onOpen = jest.fn();
  const { getByText } = await render(<DraftCard draft={draft} onOpen={onOpen} onDelete={jest.fn()} onClose={jest.fn()} />);
  await fireEvent.press(getByText('在 Gmail 中打开'));
  expect(mockOpen).toHaveBeenCalledWith({ threadId: 't1', messageId: 'm1' });
  expect(onOpen).toHaveBeenCalled();
});

it('shows 草稿删掉了 then closes after 2 s', async () => {
  const onDelete = jest.fn().mockResolvedValue('undone');
  const onClose = jest.fn();
  const { getByText } = await render(<DraftCard draft={draft} onOpen={jest.fn()} onDelete={onDelete} onClose={onClose} />);
  await fireEvent.press(getByText('删掉草稿'));
  expect(onDelete).toHaveBeenCalledWith('a1');
  await act(async () => {});
  getByText('草稿删掉了');
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(2000);
  });
  expect(onClose).toHaveBeenCalled();
});

it('shows the failure text and stays open', async () => {
  const onDelete = jest.fn().mockResolvedValue('undo-failed');
  const onClose = jest.fn();
  const { getByText } = await render(<DraftCard draft={draft} onOpen={jest.fn()} onDelete={onDelete} onClose={onClose} />);
  await fireEvent.press(getByText('删掉草稿'));
  await act(async () => {});
  getByText('没删掉,可能已经发出去或删过了');
  await act(async () => {
    jest.advanceTimersByTime(5000);
  });
  expect(onClose).not.toHaveBeenCalled();
});

it('closes with the x button', async () => {
  const onClose = jest.fn();
  const { getByText } = await render(<DraftCard draft={draft} onOpen={jest.fn()} onDelete={jest.fn()} onClose={onClose} />);
  await fireEvent.press(getByText('×'));
  expect(onClose).toHaveBeenCalled();
});
