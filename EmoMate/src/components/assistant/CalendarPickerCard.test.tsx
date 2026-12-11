import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { CalendarPickerCard } from './CalendarPickerCard';

const calendars = [
  { id: 'c1', title: '个人' },
  { id: 'c2', title: '工作', color: '#f00' },
];

it('lists calendars and reports the pick', async () => {
  const onPick = jest.fn();
  const { getByText } = await render(
    <CalendarPickerCard entity='event' calendars={calendars} onPick={onPick} onCancel={jest.fn()} />
  );
  getByText('兰兰要把它记在哪个日历?');
  await fireEvent.press(getByText('工作'));
  expect(onPick).toHaveBeenCalledWith('c2');
});

it('uses the list title for reminders and cancels', async () => {
  const onCancel = jest.fn();
  const { getByText } = await render(
    <CalendarPickerCard entity='reminder' calendars={calendars} onPick={jest.fn()} onCancel={onCancel} />
  );
  getByText('兰兰要把它记在哪个提醒列表?');
  await fireEvent.press(getByText('取消'));
  expect(onCancel).toHaveBeenCalled();
});
