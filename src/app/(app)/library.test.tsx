import { Dimensions } from 'react-native';

import { cancelDownload, pauseDownload, retryDownload } from '@/lib/download/download-video';
import { type ActiveDownload, useActiveDownloadsStore } from '@/lib/stores/active-downloads-store';
import { useDownloadedStore } from '@/lib/stores/downloaded-store';
import { useHistoryStore } from '@/lib/stores/history-store';
import { act, fireEvent, render, waitFor } from '@/lib/test-utils';

import Library from './library';

// Captured from the (mocked) MenuView, i.e. the long-press menu of the tile
// rendered last. Prefixed with `mock` so jest's mock factory can reference it.
const mockMenu = {
  lastProps: {} as {
    actions?: { id: string; title: string }[];
    onPressAction?: (e: { nativeEvent: { event: string } }) => void;
  },
};

jest.mock('@react-native-menu/menu', () => {
  const React: typeof import('react') = jest.requireActual('react');
  const MenuView = ({ children, ...props }: { children?: React.ReactNode }) => {
    mockMenu.lastProps = props as typeof mockMenu.lastProps;
    return children ?? null;
  };
  return { MenuView };
});

// Renders its items in order — the real list needs native recycling.
jest.mock('@shopify/flash-list', () => {
  const React: typeof import('react') = jest.requireActual('react');
  const FlashList = <T,>({
    data,
    renderItem,
    keyExtractor,
  }: {
    data: T[];
    renderItem: (info: { item: T; index: number; target: string }) => React.ReactElement | null;
    keyExtractor?: (item: T, index: number) => string;
  }) => (
    <>
      {data.map((item, index) => (
        <React.Fragment key={keyExtractor?.(item, index) ?? index}>
          {renderItem({ item, index, target: 'Cell' })}
        </React.Fragment>
      ))}
    </>
  );
  return { FlashList };
});

// Laid out like the real one: the swipe actions are painted under the row.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const React: typeof import('react') = jest.requireActual('react');
  const ReanimatedSwipeable = React.forwardRef<
    { close: () => void },
    { children?: React.ReactNode; renderRightActions?: () => React.ReactNode }
  >(({ children, renderRightActions }, ref) => {
    React.useImperativeHandle(ref, () => ({ close: jest.fn() }), []);
    return (
      <>
        {renderRightActions?.()}
        {children}
      </>
    );
  });
  return { __esModule: true, default: ReanimatedSwipeable };
});

jest.mock('expo-router', () => ({
  // The screen only uses Link with asChild: the child is the pressable.
  Link: ({ children }: { children?: React.ReactNode }) => children,
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('expo-image', () => ({ Image: 'Image' }));

jest.mock('@/lib/download/download-video', () => ({
  downloadVideo: jest.fn(),
  cancelDownload: jest.fn(),
  pauseDownload: jest.fn(),
  retryDownload: jest.fn().mockResolvedValue(true),
}));

jest.mock('@/lib/hooks/use-download-settings', () => ({
  useDownloadSettings: () => ({ downloadPath: 'videos' }),
}));

jest.mock('react-native-flash-message', () => ({ showMessage: jest.fn() }));

const historyItem = (id: string, title: string, viewedAt: number) => ({
  id,
  slug: `slug-${id}`,
  title,
  thumbnail: '',
  viewedAt,
});

beforeEach(() => {
  useHistoryStore.setState({ history: [] });
  // hydrate is stubbed out: it would reload the list from (empty) storage.
  useDownloadedStore.setState({
    entries: [],
    downloadedBaseIds: new Set(),
    loaded: true,
    hydrate: async () => {},
  });
  useActiveDownloadsStore.setState({ tasks: {} });
});

describe('Library screen', () => {
  it('opens on the Downloads tab, with the pager on its page', async () => {
    const { getByTestId } = await render(<Library />);

    // Downloads is the middle of the three pages.
    expect(getByTestId('library-pager').props.contentOffset).toEqual({
      x: Dimensions.get('window').width,
      y: 0,
    });
    expect(getByTestId('library-tab-downloads').props.accessibilityState.selected).toBe(true);
    expect(getByTestId('library-tab-history').props.accessibilityState.selected).toBe(false);
  });

  it('marks the tapped tab as the selected one', async () => {
    const { getByTestId } = await render(<Library />);

    await fireEvent.press(getByTestId('library-tab-history'));

    expect(getByTestId('library-tab-history').props.accessibilityState.selected).toBe(true);
    expect(getByTestId('library-tab-downloads').props.accessibilityState.selected).toBe(false);
  });

  it("removes a single history entry through the tile's long-press menu", async () => {
    useHistoryStore.setState({
      history: [historyItem('1', 'First', 200), historyItem('2', 'Second', 100)],
    });
    const { getByText, getByTestId, queryByText } = await render(<Library />);

    await fireEvent.press(getByTestId('library-tab-history'));
    expect(getByText('First')).toBeTruthy();
    expect(getByText('Second')).toBeTruthy();

    // The menu captured last belongs to the tile rendered last (Second).
    const remove = mockMenu.lastProps.actions?.find((a) => a.id === 'remove-history');
    expect(remove?.title).toBe('Remove from history');
    // RNTL's act is async: it has to be awaited or its scope leaks into the
    // tests that follow.
    await act(async () => {
      mockMenu.lastProps.onPressAction?.({ nativeEvent: { event: 'remove-history' } });
    });

    expect(useHistoryStore.getState().history.map((h) => h.id)).toEqual(['1']);
    expect(getByText('First')).toBeTruthy();
    expect(queryByText('Second')).toBeNull();
  });

  it('paints a download row opaque — the swipe action is laid out under it', async () => {
    useDownloadedStore.setState({
      entries: [
        {
          videoId: '7_720p',
          title: 'Downloaded',
          thumbnail: '',
          uri: 'file:///7.mp4',
          size: 1024,
          quality: '720p',
          downloadedAt: 100,
        },
      ],
      downloadedBaseIds: new Set(['7']),
    });
    const { getByTestId } = await render(<Library />);

    // The class lives on the row's view (NativeWind turns it into style).
    expect(String(getByTestId('download-row').props.className)).toMatch(/\bbg-white\b/);
  });
});

describe('Library screen — active download rows', () => {
  const MB = 1024 * 1024;
  const task = (overrides: Partial<ActiveDownload> = {}): ActiveDownload => ({
    baseId: '7',
    title: 'Downloading video',
    thumbnail: '',
    videoUrl: 'https://cdn.example/7_720p.mp4',
    videoId: '7_720p',
    quality: '720p',
    progress: 0.25,
    status: 'downloading',
    startedAt: 1,
    totalBytesWritten: 12 * MB,
    totalBytesExpected: 48 * MB,
    ...overrides,
  });

  /** A promise the test settles by hand — a transfer that is still running. */
  const deferred = <T,>() => {
    let settle!: (value: T) => void;
    const promise = new Promise<T>((resolve) => {
      settle = resolve;
    });
    return { promise, settle };
  };

  beforeEach(() => {
    (retryDownload as jest.Mock).mockReset();
    (retryDownload as jest.Mock).mockResolvedValue(true);
    (pauseDownload as jest.Mock).mockReset();
    (pauseDownload as jest.Mock).mockResolvedValue(undefined);
  });

  it('shows the title, the quality and the bytes so far', async () => {
    useActiveDownloadsStore.setState({ tasks: { 7: task() } });
    const { getByTestId, getByText } = await render(<Library />);

    expect(getByText('Downloading video')).toBeTruthy();
    expect(getByText('Downloading · 25%')).toBeTruthy();
    expect(getByTestId('active-download-meta')).toHaveTextContent('720p · 12.0 MB / 48.0 MB');
  });

  it('shows what is on disk while the total is unknown', async () => {
    useActiveDownloadsStore.setState({
      tasks: { 7: task({ progress: -1, totalBytesExpected: 0 }) },
    });
    const { getByTestId } = await render(<Library />);

    expect(getByTestId('active-download-meta')).toHaveTextContent('720p · 12.0 MB');
  });

  it('leaves the meta line out until anything is known', async () => {
    useActiveDownloadsStore.setState({
      tasks: {
        7: task({
          status: 'preparing',
          videoUrl: undefined,
          quality: undefined,
          progress: 0,
          totalBytesWritten: undefined,
          totalBytesExpected: undefined,
        }),
      },
    });
    const { queryByTestId } = await render(<Library />);

    expect(queryByTestId('active-download-meta')).toBeNull();
  });

  it('keeps Pause and Cancel usable while a resumed download runs', async () => {
    // Like the real retry while the transfer runs: the task leaves "paused"
    // at once, but the promise settles only once the whole download has ended.
    const retry = deferred<boolean>();
    (retryDownload as jest.Mock).mockImplementation((baseId: string) => {
      useActiveDownloadsStore.getState().setStatus(baseId, 'downloading');
      return retry.promise;
    });
    useActiveDownloadsStore.setState({ tasks: { 7: task({ status: 'paused' }) } });
    const { getByTestId } = await render(<Library />);

    await fireEvent.press(getByTestId('active-download-retry'));

    expect(getByTestId('active-download-pause')).toBeEnabled();
    expect(getByTestId('active-download-cancel')).toBeEnabled();
    expect(getByTestId('active-download-cancel')).toHaveTextContent('Cancel');

    retry.settle(true);
  });

  it('keeps a paused task on Resume and Delete when its stopped transfer reports progress', async () => {
    useActiveDownloadsStore.setState({ tasks: { 7: task({ status: 'paused' }) } });
    const { getByTestId, getByText, queryByTestId } = await render(<Library />);

    // Progress events that were already on their way when the pause landed.
    await act(async () => {
      useActiveDownloadsStore.getState().setProgress('7', 0.6, 60 * MB, 100 * MB);
    });

    expect(getByText('Paused')).toBeTruthy();
    expect(getByTestId('active-download-retry')).toBeEnabled();
    expect(getByTestId('active-download-meta')).toHaveTextContent('720p · 60.0 MB / 100.0 MB');
    expect(queryByTestId('active-download-pause')).toBeNull();
  });

  it('keeps the row waiting until the pause has taken', async () => {
    const pausing = deferred<void>();
    (pauseDownload as jest.Mock).mockImplementation((baseId: string) => {
      useActiveDownloadsStore.getState().setStatus(baseId, 'paused');
      return pausing.promise;
    });
    useActiveDownloadsStore.setState({ tasks: { 7: task() } });
    const { getByTestId } = await render(<Library />);

    // Not awaited yet: the press is the pause, and the pause is still running.
    const press = fireEvent.press(getByTestId('active-download-pause'));
    // A plain wait: the press still owns the act scope.
    await new Promise((resolve) => setTimeout(resolve, 0));

    // The transfer may still be writing: nothing can be resumed or removed yet.
    expect(getByTestId('active-download-retry')).toBeDisabled();
    expect(getByTestId('active-download-delete')).toBeDisabled();

    pausing.settle();
    await press;
    await waitFor(() => expect(getByTestId('active-download-retry')).toBeEnabled());
  });

  it('keeps a failed task waiting until its retry has taken', async () => {
    const retry = deferred<boolean>();
    (retryDownload as jest.Mock).mockImplementation(() => retry.promise);
    useActiveDownloadsStore.setState({ tasks: { 7: task({ status: 'error', error: 'boom' }) } });
    const { getByTestId } = await render(<Library />);

    await fireEvent.press(getByTestId('active-download-retry'));

    expect(getByTestId('active-download-retry')).toBeDisabled();
    expect(getByTestId('active-download-delete')).toBeDisabled();

    // The retry failed for good: the row is actionable again.
    retry.settle(false);
    await waitFor(() => expect(getByTestId('active-download-retry')).toBeEnabled());
  });

  it('keeps the Cancel label while the cancel is pending', async () => {
    const cancel = deferred<void>();
    (cancelDownload as jest.Mock).mockImplementation(() => cancel.promise);
    useActiveDownloadsStore.setState({ tasks: { 7: task() } });
    const { getByTestId } = await render(<Library />);

    await fireEvent.press(getByTestId('active-download-cancel'));

    expect(getByTestId('active-download-cancel')).toBeDisabled();
    expect(getByTestId('active-download-cancel')).toHaveTextContent('Cancel');

    cancel.settle();
  });

  it("doesn't let the actions shrink", async () => {
    useActiveDownloadsStore.setState({ tasks: { 7: task() } });
    const { getByTestId, getByText } = await render(<Library />);

    for (const [id, label] of [
      ['active-download-pause', 'Pause'],
      ['active-download-cancel', 'Cancel'],
    ]) {
      // The group around the buttons, and each label inside them.
      expect(String(getByTestId(id).parent?.props.className)).toMatch(/\bshrink-0\b/);
      expect(String(getByText(label).props.className)).toMatch(/\bshrink-0\b/);
    }
  });
});
