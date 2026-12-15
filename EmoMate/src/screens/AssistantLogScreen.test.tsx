import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import AssistantLogScreen from './AssistantLogScreen';

jest.mock('react-native/Libraries/Lists/SectionList', () => {
  const { View } = jest.requireActual('react-native');
  const R = jest.requireActual('react');
  return {
    __esModule: true,
    default: ({ sections, renderItem, renderSectionHeader, ListHeaderComponent, ListEmptyComponent }: any) =>
      R.createElement(
        View,
        null,
        ListHeaderComponent,
        sections.length === 0 ? ListEmptyComponent : null,
        sections.map((sec: any) =>
          R.createElement(
            View,
            { key: sec.title },
            renderSectionHeader({ section: sec }),
            sec.data.map((item: any, i: number) => R.createElement(View, { key: item.id }, renderItem({ item, index: i })))
          )
        )
      ),
  };
});

const mockUndo = jest.fn();
const mockSetEvent = jest.fn();
const mockState: { records: unknown[]; settings: Record<string, unknown> } = { records: [], settings: {} };

jest.mock('../capabilities/assistant/actionLogStore', () => ({
  useActionLogStore: (sel: (s: unknown) => unknown) => sel({ records: mockState.records, undo: mockUndo }),
}));
jest.mock('../capabilities/assistant/settingsStore', () => ({
  useAssistantSettings: (sel: (s: unknown) => unknown) => sel(mockState.settings),
}));
const mockWritable = jest.fn();
const mockEnsure = jest.fn();
const mockHas = jest.fn();
jest.mock('../capabilities/assistant/calendar/calendarApi', () => ({
  calendarApi: {
    hasAccess: (...a: unknown[]) => mockHas(...a),
    ensureAccess: (...a: unknown[]) => mockEnsure(...a),
    writableCalendars: (...a: unknown[]) => mockWritable(...a),
  },
}));

const rec = (id: string, at: number, summary: string, status = 'done') => ({
  id,
  at,
  kind: 'event.create',
  summary,
  targetId: 't',
  undo: { op: 'deleteEvent', id: 't' },
  status,
});

const nav = { goBack: jest.fn() } as never;

beforeEach(() => {
  jest.clearAllMocks();
  mockState.records = [];
  mockState.settings = { eventCalendarId: null, reminderListId: null, setEventCalendar: mockSetEvent, setReminderList: jest.fn() };
  mockEnsure.mockResolvedValue(true);
  mockHas.mockResolvedValue(true);
  mockWritable.mockResolvedValue([{ id: 'c1', title: '工作' }]);
});

describe('AssistantLogScreen', () => {
  test('lists records newest first', async () => {
    mockState.records = [rec('a', new Date(2026, 11, 10, 9, 0).getTime(), '旧的'), rec('b', new Date(2026, 11, 11, 9, 0).getTime(), '新的')];
    const { getAllByText, getByText } = await render(<AssistantLogScreen navigation={nav} />);
    expect(getByText('12月11日')).toBeTruthy();
    const items = getAllByText(/新的|旧的/);
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(/新的/);
    expect(items[1]).toHaveTextContent(/旧的/);
  });

  test('hides 撤销 for undone records and shows status', async () => {
    mockState.records = [rec('a', Date.now(), '已撤的', 'undone')];
    const { queryByText, getByText } = await render(<AssistantLogScreen navigation={nav} />);
    expect(queryByText('撤销')).toBeNull();
    expect(getByText(/已撤销/)).toBeTruthy();
  });

  test('confirming 撤销 calls undo(id) and shows failure', async () => {
    mockState.records = [rec('a', Date.now(), '加会议')];
    mockUndo.mockResolvedValue('undo-failed');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { getByText } = await render(<AssistantLogScreen navigation={nav} />);
    await fireEvent.press(getByText('撤销'));
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    expect(alert.mock.calls[0][0]).toBe('撤销这条?');
    await act(async () => {
      await buttons.find((b) => b.text === '撤销')!.onPress!();
    });
    expect(mockUndo).toHaveBeenCalledWith('a');
    await waitFor(() => expect(alert.mock.calls.length).toBe(2));
    expect(alert.mock.calls[1][0]).toBe('撤销失败');
  });

  test('a failed draft undo says to handle it in Gmail', async () => {
    mockState.records = [{ ...rec('d', Date.now(), '存了草稿'), kind: 'draft.create', undo: { op: 'deleteDraft', draftId: 'x' } }];
    mockUndo.mockResolvedValue('undo-failed');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { getByText } = await render(<AssistantLogScreen navigation={nav} />);
    await fireEvent.press(getByText('撤销'));
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    await act(async () => {
      await buttons.find((b) => b.text === '撤销')!.onPress!();
    });
    await waitFor(() => expect(alert.mock.calls.length).toBe(2));
    expect(alert.mock.calls[1][1]).toBe('没能删掉这份草稿,可以到 Gmail 里手动处理。');
  });

  test('shows 未选 and lets the user pick a default calendar', async () => {
    const { getAllByText, getByText } = await render(<AssistantLogScreen navigation={nav} />);
    expect(getAllByText('未选').length).toBe(2);
    await fireEvent.press(getByText('默认日历'));
    await waitFor(() => getByText('工作'));
    await fireEvent.press(getByText('工作'));
    expect(mockSetEvent).toHaveBeenCalledWith('c1');
  });

  test('mount does not request permission', async () => {
    mockHas.mockResolvedValue(false);
    const { getAllByText } = await render(<AssistantLogScreen navigation={nav} />);
    expect(mockEnsure).not.toHaveBeenCalled();
    expect(mockWritable).not.toHaveBeenCalled();
    expect(getAllByText('未选').length).toBe(2);
  });

  test('denied access on tap shows settings hint instead of a picker', async () => {
    mockHas.mockResolvedValue(false);
    mockEnsure.mockResolvedValue(false);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { getByText, queryByText } = await render(<AssistantLogScreen navigation={nav} />);
    await fireEvent.press(getByText('默认日历'));
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(String(alert.mock.calls[0][1])).toContain('设置');
    expect(queryByText('取消')).toBeNull();
  });
});
