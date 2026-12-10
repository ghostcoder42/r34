// Captured from the (mocked) MenuView so tests can drive the Share pill's menu.
// Prefixed with `mock` so jest's mock factory can reference it.
const mockMenu = {
  lastProps: {} as {
    actions?: { id: string; title: string }[];
    onPressAction?: (e: { nativeEvent: { event: string } }) => void;
  },
};

// The header options the screen passed to the (mocked) Stack.Screen.
const mockScreen: { options?: { title?: string; headerRight?: () => unknown } } = {};

jest.mock('@react-native-menu/menu', () => {
  const MenuView = ({ children, ...props }: { children?: React.ReactNode }) => {
    mockMenu.lastProps = props as typeof mockMenu.lastProps;
    return children ?? null;
  };
  return { MenuView };
});

jest.mock('expo-router', () => ({
  Stack: {
    // Renders the header's actions, as the real header would.
    Screen: (props: { options?: { title?: string; headerRight?: () => unknown } }) => {
      mockScreen.options = props.options;
      return props.options?.headerRight?.() ?? null;
    },
  },
  useLocalSearchParams: jest.fn(),
}));

// No videos are needed: only the list header is rendered.
jest.mock('@shopify/flash-list', () => {
  const FlashList = (props: { ListHeaderComponent?: () => React.ReactElement | null }) =>
    props.ListHeaderComponent?.() ?? null;
  return { FlashList };
});

jest.mock('@/api/video-queries', () => ({
  useModelVideos: jest.fn().mockReturnValue({
    data: undefined,
    isPending: true,
    isError: false,
    error: null,
    fetchNextPage: jest.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    refetch: jest.fn(),
    isRefetching: false,
  }),
}));

jest.mock('react-native-mmkv', () => ({
  createMMKV: jest.fn(() => ({
    set: jest.fn(),
    getString: jest.fn(),
    getAllKeys: jest.fn().mockReturnValue([]),
    remove: jest.fn(),
  })),
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children?: React.ReactNode }) => children ?? null,
  SafeAreaView: ({ children }: { children?: React.ReactNode }) => children ?? null,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-flash-message', () => ({ showMessage: jest.fn() }));

jest.mock('expo-image', () => ({ Image: 'Image' }));

import { useLocalSearchParams } from 'expo-router';
import { Share } from 'react-native';

import { useModelVideos } from '@/api/video-queries';

import { SHARE_COPY_LINK, SHARE_TO_APPS } from '@/lib/hooks/use-video-share';
import { useFollowingStore } from '@/lib/stores/following-store';
import { cleanup, fireEvent, render, screen, waitFor } from '@/lib/test-utils';

import ModelPage from './[slug]';

jest
  .spyOn(Share, 'share')
  .mockResolvedValue({ action: 'dismissedAction', activityType: undefined });

const ARTIST_URL = 'https://rule34video.com/models/momotdart/';

const renderWithParams = async (params: { slug: string; name?: string }) => {
  (useLocalSearchParams as jest.Mock).mockReturnValue(params);
  return await render(<ModelPage />);
};

beforeEach(() => {
  mockMenu.lastProps = {};
  mockScreen.options = undefined;
  jest.clearAllMocks();
  useFollowingStore.setState({ following: [] });
});

afterEach(cleanup);

describe('Model screen — follow', () => {
  it('follows the artist from the header, then unfollows on a second tap', async () => {
    const { getByTestId } = await renderWithParams({ slug: 'momotdart', name: 'Momotdart' });
    expect(screen.getByTestId('follow-button')).toHaveTextContent('+ Follow');

    await fireEvent.press(getByTestId('follow-button'));

    expect(useFollowingStore.getState().following).toEqual([
      { kind: 'artist', name: 'Momotdart', slug: 'momotdart', followedAt: expect.any(Number) },
    ]);
    expect(screen.getByTestId('follow-button')).toHaveTextContent('✓ Following');

    await fireEvent.press(getByTestId('follow-button'));

    expect(useFollowingStore.getState().following).toEqual([]);
    expect(screen.getByTestId('follow-button')).toHaveTextContent('+ Follow');
  });

  it('falls back to the slug when no display name came along', async () => {
    await renderWithParams({ slug: 'momotdart' });

    await fireEvent.press(screen.getByTestId('follow-button'));

    expect(useFollowingStore.getState().following[0]).toMatchObject({
      kind: 'artist',
      name: 'momotdart',
    });
  });

  it('opens with the button already set for a followed artist', async () => {
    useFollowingStore.getState().follow('Momotdart', 'momotdart', 'artist');

    await renderWithParams({ slug: 'momotdart', name: 'Momotdart' });

    expect(screen.getByTestId('follow-button')).toHaveTextContent('✓ Following');
  });

  it("doesn't count a followed uploader with the same slug", async () => {
    useFollowingStore.getState().follow('Momotdart', 'momotdart');

    await renderWithParams({ slug: 'momotdart' });

    expect(screen.getByTestId('follow-button')).toHaveTextContent('+ Follow');
  });
});

describe('Model screen — share', () => {
  it('offers "Share to apps…" and "Copy link" from the Share pill', async () => {
    await renderWithParams({ slug: 'momotdart', name: 'Momotdart' });

    expect(screen.getByText('Share')).toBeTruthy();
    expect(mockMenu.lastProps.actions?.map((a) => [a.id, a.title])).toEqual([
      [SHARE_TO_APPS, 'Share to apps…'],
      [SHARE_COPY_LINK, 'Copy link'],
    ]);
  });

  it('shares the artist page under the share sheet', async () => {
    await renderWithParams({ slug: 'momotdart', name: 'Momotdart' });

    mockMenu.lastProps.onPressAction?.({ nativeEvent: { event: SHARE_TO_APPS } });

    await waitFor(() =>
      expect(Share.share).toHaveBeenCalledWith({ url: ARTIST_URL }, { subject: 'Momotdart' })
    );
  });
});

describe('Model screen — title', () => {
  it('shows the display name when it came along', async () => {
    await renderWithParams({ slug: 'momotdart', name: 'Momotdart' });

    expect(mockScreen.options?.title).toBe('Momotdart');
    expect(screen.getByText('Momotdart')).toBeTruthy();
  });

  it('derives the name from the slug otherwise', async () => {
    await renderWithParams({ slug: 'some-artist' });

    expect(mockScreen.options?.title).toBe('some artist');
    expect(screen.getByText('some artist')).toBeTruthy();
  });
});

describe('Model screen — video count', () => {
  const tile = (id: string) => ({ id, slug: `slug-${id}`, title: `Video ${id}`, thumbnail: '' });
  const loaded = (pages: { data: ReturnType<typeof tile>[]; total?: number }[]) => {
    (useModelVideos as unknown as jest.Mock).mockReturnValue({
      data: { pages, pageParams: pages.map((_, index) => index + 1) },
      isPending: false,
      isError: false,
      error: null,
      fetchNextPage: jest.fn(),
      hasNextPage: true,
      isFetchingNextPage: false,
      refetch: jest.fn(),
      isRefetching: false,
    });
  };

  it("shows the site's count for the whole list, not how much of it is loaded", async () => {
    loaded([{ data: [tile('1'), tile('2')], total: 412 }, { data: [tile('3'), tile('4')] }]);

    await renderWithParams({ slug: 'some-artist' });

    expect(screen.getByText('412 videos')).toBeTruthy();
  });

  it('counts what is loaded when the page carries no total', async () => {
    loaded([{ data: [tile('1'), tile('2')] }]);

    await renderWithParams({ slug: 'some-artist' });

    expect(screen.getByText('2 videos')).toBeTruthy();
  });
});
