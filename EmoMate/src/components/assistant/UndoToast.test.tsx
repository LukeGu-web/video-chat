import React from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { UndoToast } from './UndoToast';
import type { ActionRecord } from '../../capabilities/assistant/actionLog';

const action = { id: 'a1', summary: '已加到日历:明天开会' } as ActionRecord;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('shows the summary and an undo button', async () => {
  const { getByText } = await render(<UndoToast action={action} onUndo={jest.fn()} onDismiss={jest.fn()} />);
  getByText('已加到日历:明天开会');
  getByText('撤销');
});

it('calls onUndo with the id and reports the result', async () => {
  const onUndo = jest.fn().mockResolvedValue('undone');
  const { getByText } = await render(<UndoToast action={action} onUndo={onUndo} onDismiss={jest.fn()} />);
  await fireEvent.press(getByText('撤销'));
  expect(onUndo).toHaveBeenCalledWith('a1');
  await act(async () => {});
  getByText('已撤销');
});

it('shows the failure text when undo fails', async () => {
  const onUndo = jest.fn().mockResolvedValue('undo-failed');
  const { getByText } = await render(<UndoToast action={action} onUndo={onUndo} onDismiss={jest.fn()} />);
  await fireEvent.press(getByText('撤销'));
  await act(async () => {});
  getByText('撤销失败,可能已经在日历里改过了');
});

it('dismisses itself after 6 seconds', async () => {
  const onDismiss = jest.fn();
  await render(<UndoToast action={action} onUndo={jest.fn()} onDismiss={onDismiss} />);
  await act(async () => {
    jest.advanceTimersByTime(5900);
  });
  expect(onDismiss).not.toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(200);
  });
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

it('renders nothing for a draft.create action (the draft card has its own delete)', async () => {
  const draft = { id: 'd1', kind: 'draft.create', summary: '存了草稿' } as ActionRecord;
  const { toJSON } = await render(<UndoToast action={draft} onUndo={jest.fn()} onDismiss={jest.fn()} />);
  expect(toJSON()).toBeNull();
});
