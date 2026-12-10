// Icons by name, so a test can tell a sun from a speaker.
jest.mock('@/components/icon', () => {
  const { Text } = require('react-native');
  return {
    Icon: ({ name }: { name: string }) => <Text testID={`icon-${name}`}>{name}</Text>,
  };
});

import { setup } from '@/lib/test-utils';
import { useSharedValue } from 'react-native-reanimated';
import { PlayerHud } from './player-hud';
import { HUD_BRIGHTNESS, HUD_NONE, HUD_SEEK, HUD_SPEED, HUD_VOLUME } from './player-shared';

function Hud({ mode, text = '63%' }: { mode: number; text?: string }) {
  const hudOpacitySV = useSharedValue(mode === HUD_NONE ? 0 : 1);
  const hudLevelSV = useSharedValue(0.63);
  return (
    <PlayerHud
      hudMode={mode}
      hudText={text}
      ripple={null}
      isPlaying
      buffering={false}
      onPlay={() => {}}
      hudOpacitySV={hudOpacitySV}
      hudLevelSV={hudLevelSV}
    />
  );
}

async function renderHud(mode: number, text?: string) {
  const screen = await setup(<Hud mode={mode} text={text} />);
  return {
    ...screen,
    icons: () => screen.queryAllByTestId(/^icon-/).map((node) => node.props.testID.slice(5)),
  };
}

describe('PlayerHud', () => {
  // Hiding starts with the mode going back to HUD_NONE; the opacity then
  // fades over 120 ms on what is still rendered.
  it('keeps the volume icon while a volume HUD fades out', async () => {
    const { rerender, icons } = await renderHud(HUD_VOLUME);
    expect(icons()).toEqual(['volume-medium']);

    await rerender(<Hud mode={HUD_NONE} />);

    expect(icons()).toEqual(['volume-medium']);
  });

  it('keeps the brightness icon while a brightness HUD fades out', async () => {
    const { rerender, icons } = await renderHud(HUD_BRIGHTNESS);
    await rerender(<Hud mode={HUD_NONE} />);

    expect(icons()).toEqual(['sunny']);
  });

  it('shows no icon while a seek HUD fades out', async () => {
    const { rerender, icons, getByText } = await renderHud(HUD_SEEK, '1:23 / 5:00');
    await rerender(<Hud mode={HUD_NONE} text="1:23 / 5:00" />);

    expect(icons()).toEqual([]);
    getByText('1:23 / 5:00');
  });

  it('keeps the speed icon while a speed HUD fades out', async () => {
    const { rerender, icons } = await renderHud(HUD_SPEED, '2×');
    await rerender(<Hud mode={HUD_NONE} text="2×" />);

    expect(icons()).toEqual(['play-forward']);
  });

  it('renders nothing before any HUD was shown', async () => {
    const { icons, queryAllByText } = await renderHud(HUD_NONE, '');

    expect(icons()).toEqual([]);
    expect(queryAllByText(/.+/)).toEqual([]);
  });
});
