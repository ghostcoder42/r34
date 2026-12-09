import type { BottomSheetModal } from '@gorhom/bottom-sheet';
import * as React from 'react';
import { Pressable, Text, View } from 'react-native';

import { cleanup, screen, setup } from '@/lib/test-utils';

import { type PickOption, PickSheet, pickSheetHeight } from './pick-sheet';

afterEach(cleanup);

const options: PickOption[] = [
  { value: '199', label: '3D', hint: '173759 videos' },
  { value: '214', label: '2D', hint: '82586 videos' },
  { value: '1617', label: 'iwara', hint: '71014 videos', unavailable: 'Set to show only' },
];

type SheetProps = React.ComponentProps<typeof PickSheet>;

function Harness({
  selected = [],
  onToggle,
  search,
  message,
}: Pick<SheetProps, 'onToggle' | 'search' | 'message'> & { selected?: string[] }) {
  const ref = React.useRef<BottomSheetModal>(null);
  return (
    <View>
      <Pressable testID="open" onPress={() => ref.current?.present()} />
      <PickSheet
        ref={ref}
        title="Show only"
        options={options}
        selected={selected}
        onToggle={onToggle}
        search={search}
        message={message}
        testID="pick"
      />
    </View>
  );
}

describe('PickSheet', () => {
  it('lists every option with its hint, and marks the picked ones', async () => {
    const { user } = await setup(<Harness selected={['199']} onToggle={jest.fn()} />);

    await user.press(screen.getByTestId('open'));

    expect(screen.getByTestId('pick-option-199')).toBeChecked();
    expect(screen.getByTestId('pick-option-214')).not.toBeChecked();
    expect(screen.getByText('82586 videos')).toBeOnTheScreen();
  });

  it('reports a tapped option, picked or not', async () => {
    const onToggle = jest.fn();
    const { user } = await setup(<Harness selected={['199']} onToggle={onToggle} />);
    await user.press(screen.getByTestId('open'));

    await user.press(screen.getByTestId('pick-option-214'));
    await user.press(screen.getByTestId('pick-option-199'));

    expect(onToggle.mock.calls).toEqual([['214'], ['199']]);
  });

  it("can't pick an option that is taken, and says why", async () => {
    const onToggle = jest.fn();
    const { user } = await setup(<Harness onToggle={onToggle} />);
    await user.press(screen.getByTestId('open'));

    const taken = screen.getByTestId('pick-option-1617');
    expect(taken).toBeDisabled();
    expect(screen.getByText('Set to show only')).toBeOnTheScreen();

    await user.press(taken);

    expect(onToggle).not.toHaveBeenCalled();
  });

  it('shows a message in place of the list', async () => {
    const { user } = await setup(
      <Harness onToggle={jest.fn()} message={<Text testID="message">Nothing matches</Text>} />
    );
    await user.press(screen.getByTestId('open'));

    expect(screen.getByTestId('message')).toBeOnTheScreen();
    expect(screen.queryByTestId('pick-option-199')).not.toBeOnTheScreen();
  });

  it('takes a search field above the list, with a note under it', async () => {
    const onChange = jest.fn();
    const { user } = await setup(
      <Harness
        onToggle={jest.fn()}
        search={{ value: 'iw', onChange, placeholder: 'Tags', note: 'Type to search' }}
      />
    );
    await user.press(screen.getByTestId('open'));

    expect(screen.getByTestId('pick-search')).toHaveProp('value', 'iw');
    expect(screen.getByTestId('pick-search')).toHaveProp('autoFocus', false);
    expect(screen.getByText('Type to search')).toBeOnTheScreen();

    await user.type(screen.getByTestId('pick-search'), 'a');

    expect(onChange).toHaveBeenLastCalledWith('iwa');
  });

  // Both found on a real tablet, where the keyboard takes the lower half of
  // the screen and the sheet does not move out of its way.
  it('stays tall with a search field, however few matches or a message it shows', () => {
    const tall = pickSheetHeight({ windowHeight: 1688, search: true, rows: 30 });
    expect(tall).toBe(1519);
    expect(pickSheetHeight({ windowHeight: 1688, search: true, rows: 1 })).toBe(tall);
    expect(pickSheetHeight({ windowHeight: 1688, search: true, rows: 0, message: true })).toBe(
      tall
    );
  });

  it('fits its rows without a search field, up to the window', () => {
    expect(pickSheetHeight({ windowHeight: 1688, rows: 3 })).toBe(110 + 3 * 62);
    expect(pickSheetHeight({ windowHeight: 1688, rows: 30 })).toBe(1519);
  });

  it('lets a tap through to a row while the search field has focus', async () => {
    const { user } = await setup(
      <Harness
        onToggle={jest.fn()}
        search={{ value: '', onChange: jest.fn(), placeholder: 'Tags', autoFocus: true }}
      />
    );
    await user.press(screen.getByTestId('open'));

    // Left to the platform, such a tap only closes the keyboard.
    expect(screen.getByTestId('pick-list')).toHaveProp('keyboardShouldPersistTaps', 'always');
  });
});
