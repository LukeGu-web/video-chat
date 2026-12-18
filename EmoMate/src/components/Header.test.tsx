import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));

import Header from './Header';

describe('Header settings button', () => {
  beforeEach(() => mockNavigate.mockClear());

  it('gear opens the Settings page', async () => {
    const { getByText } = await render(<Header />);
    await fireEvent.press(getByText('⚙️'));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('Settings');
  });

  it('renders no settings modal', async () => {
    const { getByText, queryByText } = await render(<Header />);
    await fireEvent.press(getByText('⚙️'));
    expect(queryByText('设置')).toBeNull();
    expect(queryByText('关闭')).toBeNull();
  });
});
