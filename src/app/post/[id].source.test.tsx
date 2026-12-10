// Player-source selection tests for the post screen. The download hook is
// mocked with the same contract as the real one: `isDownloaded` says whether
// a download exists for the video the component asks about. The player is a
// stand-in that records the source it is handed and reports whatever status
// the test sets.
const mockDownloadState = {
  existingFiles: new Set<string>(),
};

// Captured from the useFocusEffect mock so tests can drive the focus
// lifecycle manually (not used for source assertions, but the component
// registers the effect on mount).

jest.mock('expo-router', () => {
  const React: typeof import('react') = jest.requireActual('react');
  return {
    // Renders what it wraps, so the chips it navigates with can be found.
    Link: ({ children }: { children?: React.ReactNode }) => children ?? null,
    Stack: { Screen: () => null },
    useLocalSearchParams: jest.fn().mockReturnValue({ id: 'v1', slug: 'my-video' }),
    useFocusEffect: (_cb: () => (() => void) | undefined) => undefined,
    useNavigation: () => ({
      addListener: jest.fn(() => jest.fn()),
      setOptions: jest.fn(),
    }),
  };
});

const mockPlayer = {
  playing: false,
  status: undefined as string | undefined,
  loop: false,
  play: jest.fn(),
  pause: jest.fn(),
};

jest.mock('expo-video', () => ({
  VideoView: () => null,
  useVideoPlayer: jest.fn((_source: string, setup?: (p: typeof mockPlayer) => void) => {
    setup?.(mockPlayer);
    return mockPlayer;
  }),
}));

jest.mock('expo-image', () => ({ Image: 'Image' }));

jest.mock('react-native-safe-area-context', () => {
  const React: typeof import('react') = jest.requireActual('react');
  return {
    SafeAreaProvider: ({ children }: { children?: React.ReactNode }) => children ?? null,
    SafeAreaView: ({ children }: { children?: React.ReactNode }) => children ?? null,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('react-native-edge-to-edge', () => ({
  edgeToEdge: jest.fn(),
  SystemBars: () => null,
}));

// SDK 58: transitively loaded modules (e.g. expo-localization via i18n) pull
// requireNativeModule from 'expo' at import time — the mock must provide it.
jest.mock('expo', () => ({
  useEvent: (_player: unknown, _event: string, initial: { isPlaying: boolean }) => initial,
  requireOptionalNativeModule: () => null,
  requireNativeModule: () =>
    new Proxy(
      {},
      {
        get: (_target, prop) =>
          prop === 'getLocales'
            ? () => []
            : () => {
                throw new Error(`native module method ${String(prop)} unavailable in tests`);
              },
      }
    ),
}));

// Per-test network detail returned by useVideoDetail.
const mockDetailState = {
  data: null as object | null,
  isPending: false,
  isError: false,
  error: null as (Error & { status?: number }) | null,
};

jest.mock('@/api/video-queries', () => ({
  useVideoDetail: () => ({
    data: mockDetailState.data,
    isPending: mockDetailState.isPending,
    isError: mockDetailState.isError,
    error: mockDetailState.error,
  }),
}));

// The page the app saved for this video, as `recalledVideoDetail` answers.
const mockSavedPage = { detail: null as object | null };

jest.mock('@/lib/r34/detail-cache', () => ({
  rememberVideoDetail: jest.fn(),
  recalledVideoDetail: jest.fn(() => mockSavedPage.detail),
}));

jest.mock('react-native-flash-message', () => ({
  showMessage: jest.fn(),
}));

const mockAutoplay = { enabled: true };

jest.mock('@/lib/hooks/use-video-autoplay', () => ({
  useVideoAutoplay: () => ({
    autoplayEnabled: mockAutoplay.enabled,
    setAutoplayEnabled: jest.fn(),
  }),
}));

jest.mock('@/lib/hooks', () => ({
  useVideoDownload: (props: { videoId: string }) => ({
    isDownloading: false,
    downloadProgress: 0,
    isDownloaded: mockDownloadState.existingFiles.has(props.videoId),
    handleDownload: jest.fn(),
    error: null,
  }),
}));

// Only what the post screen asks of the download records: keeping a page next
// to them. It answers with the records as it would have stored them.
jest.mock('@/lib/download', () => ({
  clearAllDownloads: jest.fn(),
  deleteDownload: jest.fn(),
  getAllDownloads: jest.fn().mockResolvedValue([]),
  reconcileDownloads: jest.fn().mockResolvedValue(0),
  saveDownloadDetail: jest.fn(async (videoIds: string[], detail: unknown) =>
    videoIds.map((videoId) => ({
      videoId,
      title: 'Test Video',
      thumbnail: '',
      uri: `file:///documents/videos/${videoId}.mp4`,
      size: 1,
      quality: videoId.split('_').pop(),
      downloadedAt: 1,
      slug: 'my-video',
      detail,
    }))
  ),
}));

import { resources } from '@/lib/i18n/resources';
import { useDownloadedStore } from '@/lib/stores/downloaded-store';
import { useFavoritesStore } from '@/lib/stores/favorites-store';
import { useHistoryStore } from '@/lib/stores/history-store';
import { act, cleanup, screen, setup, waitFor } from '@/lib/test-utils';
import { useVideoPlayer } from 'expo-video';
import type { ReactElement } from 'react';
import { showMessage } from 'react-native-flash-message';

import Post from './[id]';

const LOCAL_480P = 'file:///documents/videos/v1_480p.mp4';

const NETWORK_FORMATS = [
  { quality: '360p', url: 'https://example.com/v1_360p.mp4' },
  { quality: '480p', url: 'https://example.com/v1_480p.mp4' },
  { quality: '720p', url: 'https://example.com/v1_720p.mp4' },
];

const SAVED_720P = 'https://cdn.example/v1_720p.mp4';

/** The page as the app saved it when it last loaded the video. */
const savedPage = () => ({
  id: 'v1',
  slug: 'my-video',
  title: 'Test Video',
  thumbnail: '',
  formats: [
    { quality: '360p', url: 'https://cdn.example/v1_360.mp4' },
    { quality: '720p', url: SAVED_720P },
  ],
  tags: [],
  categories: [],
});

/** What the site answers for a removed video that keeps its address: a title, no video. */
const shellPage = () => ({
  id: 'v1',
  slug: 'my-video',
  title: 'Test Video',
  thumbnail: '',
  formats: [],
  tags: [],
  categories: [],
});

/** The site has removed the video's page altogether. */
const pageNotFound = () => {
  mockDetailState.isError = true;
  mockDetailState.data = null;
  const notFound = new Error(
    'Failed to fetch https://rule34video.com/video/v1/my-video/: 404'
  ) as Error & {
    status?: number;
  };
  notFound.status = 404;
  mockDetailState.error = notFound;
};

/** A record for this video; by default one without its page, its file where its quality says. */
const seedDownload = (
  quality: string,
  downloadedAt = 1,
  uri = `file:///documents/videos/v1_${quality}.mp4`,
  withPage = false
) => {
  useDownloadedStore.setState({
    entries: [
      {
        videoId: `v1_${quality}`,
        title: 'Test Video',
        thumbnail: '',
        uri,
        size: 1,
        quality,
        downloadedAt,
        slug: 'my-video',
        // With its page kept, the screen leaves the record alone (it would
        // otherwise replace it with what `saveDownloadDetail` answers).
        ...(withPage
          ? {
              detail: {
                duration: '1:00',
                views: '',
                rating: '',
                tags: [],
                categories: [],
                artists: [],
              },
            }
          : {}),
      },
    ],
    downloadedBaseIds: new Set(['v1']),
    loaded: true,
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockAutoplay.enabled = true;
  mockPlayer.playing = false;
  mockPlayer.status = undefined;
  mockDownloadState.existingFiles = new Set<string>();
  mockSavedPage.detail = null;
  mockDetailState.isPending = false;
  mockDetailState.isError = false;
  mockDetailState.error = null;
  useHistoryStore.setState({ history: [] });
  useFavoritesStore.setState({ favorites: [] });
  useDownloadedStore.setState({ entries: [], downloadedBaseIds: new Set(), loaded: true });
  mockDetailState.data = {
    id: 'v1',
    slug: 'my-video',
    title: 'Test Video',
    thumbnail: '',
    formats: NETWORK_FORMATS,
    tags: [],
    categories: [],
  };
});

afterEach(cleanup);

const lastPlayerSource = () => (useVideoPlayer as jest.Mock).mock.calls.at(-1)?.[0];

describe('Post screen — player source selection', () => {
  it('plays the downloaded file even when the network default quality differs', async () => {
    // Downloaded copy is 480p; the network default (and first paint without a
    // download) would pick 720p.
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');

    await setup(<Post />);

    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));
  });

  it('switches to the local file when the download store hydrates after the network detail', async () => {
    // Store starts empty (e.g. hydrate still in flight) so the player first
    // streams the network 720p URL…
    await setup(<Post />);
    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_720p.mp4'));

    // …then the downloaded entry appears and must take over the player.
    mockDownloadState.existingFiles.add('v1_480p');
    await act(async () => {
      seedDownload('480p');
    });

    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));
  });

  it('still plays the file the record names when the network detail resolves without formats (removed video)', async () => {
    // The record's own address is what plays — not one built from the
    // quality and the download folder.
    mockDownloadState.existingFiles.add('v1_360p');
    seedDownload('360p', 1, LOCAL_480P);
    mockDetailState.data = {
      id: 'v1',
      slug: 'my-video',
      title: 'Test Video',
      thumbnail: '',
      formats: [],
      tags: [],
      categories: [],
    };

    await setup(<Post />);

    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));
  });

  it('keeps the local file across network refreshes — the download owns the default', async () => {
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');

    const { rerender } = await setup(<Post />);
    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));

    // A later network refresh delivering new format objects must not move the
    // player back to a network URL.
    await act(async () => {
      mockDetailState.data = {
        ...(mockDetailState.data as object),
        formats: NETWORK_FORMATS,
      };
    });
    rerender(<Post />);

    expect(lastPlayerSource()).toBe(LOCAL_480P);
  });

  it('honors an explicit quality pick by switching to that network source', async () => {
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');

    const { user } = await setup(<Post />);
    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));

    await user.press(screen.getByText('720p'));

    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_720p.mp4'));
  });
});

describe('Post screen — the downloaded copy will not play', () => {
  const EN_UNPLAYABLE = resources.en.translation.post.download_unplayable;

  /** The stand-in player reports, in turn, what it makes of what it was handed. */
  const report = async (
    rerender: (ui: ReactElement) => Promise<void>,
    ...statuses: (string | undefined)[]
  ) => {
    for (const status of statuses) {
      mockPlayer.status = status;
      await rerender(<Post />);
    }
  };

  it('is handed to the player with no address until a format is chosen', async () => {
    // The quality is picked in an effect, one render after the download
    // record is there. The player used to be started meanwhile on an address
    // built from an empty quality ("<id>_.mp4"), which it failed on.
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');

    await setup(<Post />);

    const sources = (useVideoPlayer as jest.Mock).mock.calls.map(([source]) => source);
    expect(sources[0]).toBeNull();
    expect(sources).not.toContain('file:///documents/videos/v1_.mp4');
  });

  it('plays it from the site instead, in the downloaded quality, and says so', async () => {
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');

    const { rerender } = await setup(<Post />);
    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));

    // The file is gone or unreadable: the player fails on it.
    await report(rerender, 'loading', 'error');

    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_480p.mp4'));
    expect(showMessage).toHaveBeenCalledWith(expect.objectContaining({ message: EN_UNPLAYABLE }));
    // Offered as what it now is: a video without a working download.
    expect(screen.queryByText('DOWNLOADED')).toBeNull();
    expect(screen.getByText('DOWNLOAD')).toBeTruthy();
  });

  it('falls back to the usual quality when the page has no stream in the downloaded one', async () => {
    mockDownloadState.existingFiles.add('v1_1080p');
    seedDownload('1080p');

    const { rerender } = await setup(<Post />);
    await waitFor(() => expect(lastPlayerSource()).toBe('file:///documents/videos/v1_1080p.mp4'));

    await report(rerender, 'loading', 'error');

    // The page lists 360p, 480p and 720p; 720p is its default.
    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_720p.mp4'));
  });

  it('does not count an error left over from the stream it played before', async () => {
    const { rerender } = await setup(<Post />);
    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_720p.mp4'));
    // The stream fails.
    await report(rerender, 'error');

    // A download shows up after all — the store still hydrating, or one
    // finishing. Its file has not been tried yet.
    mockDownloadState.existingFiles.add('v1_480p');
    await act(async () => {
      seedDownload('480p');
    });
    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));
    expect(showMessage).not.toHaveBeenCalled();

    // Now the file is tried, and fails.
    await report(rerender, 'loading', 'error');
    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_480p.mp4'));
  });

  it('plays the file again once the video is downloaded anew', async () => {
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');

    const { rerender } = await setup(<Post />);
    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));
    await report(rerender, 'loading', 'error');
    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_480p.mp4'));

    // A new record for the same file: the failure was the old one's.
    await act(async () => {
      seedDownload('480p', 2, undefined, true);
    });

    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));
    expect(screen.getByText('DOWNLOADED')).toBeTruthy();
  });

  it('keeps the file as the only source once the page is gone, without pretending otherwise', async () => {
    pageNotFound();
    seedDownload('480p');

    const { rerender } = await setup(<Post />);
    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));
    await report(rerender, 'loading', 'error');

    // Nothing else there is to play; the page says the video could not be played.
    expect(lastPlayerSource()).toBe(LOCAL_480P);
    expect(showMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ message: EN_UNPLAYABLE })
    );
  });
});

describe('Post screen — the page is gone, the saved page plays', () => {
  it('plays the saved page when the page answers 404', async () => {
    pageNotFound();
    mockSavedPage.detail = savedPage();

    await setup(<Post />);

    await waitFor(() => expect(lastPlayerSource()).toBe(SAVED_720P));
  });

  it('plays the saved page when the site serves a shell page (no formats)', async () => {
    mockDetailState.data = shellPage();
    mockSavedPage.detail = savedPage();

    await setup(<Post />);

    await waitFor(() => expect(lastPlayerSource()).toBe(SAVED_720P));
  });

  it('plays the saved page when the site is unreachable', async () => {
    mockDetailState.isError = true;
    mockDetailState.data = null;
    mockDetailState.error = new Error('Network request failed');
    mockSavedPage.detail = savedPage();

    await setup(<Post />);

    await waitFor(() => expect(lastPlayerSource()).toBe(SAVED_720P));
  });

  it('waits for the page while it loads instead of starting from the saved one', async () => {
    // Started from the saved page, the video would only restart once the
    // fresh page arrives carrying new stream addresses.
    mockSavedPage.detail = savedPage();
    mockDetailState.isPending = true;
    mockDetailState.data = null;

    const { rerender } = await setup(<Post />);
    expect(lastPlayerSource()).toBeNull();

    pageNotFound();
    mockDetailState.isPending = false;
    await act(async () => {
      rerender(<Post />);
    });

    await waitFor(() => expect(lastPlayerSource()).toBe(SAVED_720P));
  });

  it('plays the downloaded file rather than the saved stream', async () => {
    pageNotFound();
    mockSavedPage.detail = savedPage();
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');

    await setup(<Post />);

    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));
  });

  it('keeps the live page ahead of the saved one', async () => {
    mockSavedPage.detail = savedPage();

    await setup(<Post />);

    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_720p.mp4'));
  });

  it('has nothing to play for a video whose page was never loaded (404)', async () => {
    pageNotFound();

    await setup(<Post />);

    expect(screen.getByText(resources.en.translation.post.load_failed_title)).toBeTruthy();
    expect(screen.getByText('Retry')).toBeTruthy();
    expect(lastPlayerSource()).toBeNull();
  });

  it('has nothing to play for a video whose page was never loaded (shell page)', async () => {
    mockDetailState.data = shellPage();

    await setup(<Post />);

    expect(screen.getByText('No video source available')).toBeTruthy();
  });
});

describe('Post screen — the page is gone, all the app knows is shown', () => {
  /** What a download kept of its page when it was made. */
  const KEPT_PAGE = {
    duration: '10:00',
    views: '1000',
    rating: '4.5',
    tags: [{ id: '7', name: 'kept tag' }],
    categories: ['3D'],
    artists: [{ name: 'Kept Artist', slug: 'kept-artist' }],
    description: 'Kept description.',
  };

  const seedDownloadRecord = (detail?: typeof KEPT_PAGE) => {
    mockDownloadState.existingFiles.add('v1_480p');
    useDownloadedStore.setState({
      entries: [
        {
          videoId: 'v1_480p',
          title: 'Test Video',
          thumbnail: '',
          uri: LOCAL_480P,
          size: 1,
          quality: '480p',
          downloadedAt: 1,
          slug: 'my-video',
          uploader: 'Uploader',
          uploaderMemberId: '55',
          detail,
        },
      ],
      downloadedBaseIds: new Set(['v1']),
      loaded: true,
    });
  };

  it('shows what the download kept of its page, and plays the file', async () => {
    pageNotFound();
    seedDownloadRecord(KEPT_PAGE);

    await setup(<Post />);

    expect(screen.getByText('Test Video')).toBeTruthy();
    expect(screen.getByText('kept tag')).toBeTruthy();
    expect(screen.getByText('3D')).toBeTruthy();
    expect(screen.getByText('Artist: Kept Artist')).toBeTruthy();
    expect(screen.getByText('By Uploader')).toBeTruthy();
    expect(screen.getByText('Kept description.')).toBeTruthy();
    expect(screen.getByText('1000 views')).toBeTruthy();
    expect(lastPlayerSource()).toBe(LOCAL_480P);
  });

  it('shows the same when the site serves a shell page instead of a 404', async () => {
    mockDetailState.data = shellPage();
    seedDownloadRecord(KEPT_PAGE);

    await setup(<Post />);

    expect(screen.getByText('kept tag')).toBeTruthy();
    expect(screen.getByText('Kept description.')).toBeTruthy();
  });

  it('shows the title and uploader a download made without its page still has', async () => {
    pageNotFound();
    seedDownloadRecord();

    await setup(<Post />);

    expect(screen.getByText('Test Video')).toBeTruthy();
    expect(screen.getByText('By Uploader')).toBeTruthy();
    expect(screen.queryByText('Tags')).toBeNull();
    expect(lastPlayerSource()).toBe(LOCAL_480P);
  });

  it("prefers the saved page to the download's, and plays the file", async () => {
    pageNotFound();
    seedDownloadRecord(KEPT_PAGE);
    mockSavedPage.detail = {
      ...savedPage(),
      tags: [{ id: '9', name: 'saved tag' }],
      description: 'From the saved page.',
    };

    await setup(<Post />);

    expect(screen.getByText('saved tag')).toBeTruthy();
    expect(screen.queryByText('kept tag')).toBeNull();
    expect(screen.getByText('From the saved page.')).toBeTruthy();
    // The saved page has no categories; the download's page has.
    expect(screen.getByText('3D')).toBeTruthy();
    expect(lastPlayerSource()).toBe(LOCAL_480P);
  });

  it('keeps what the live page says next to a download made without it', async () => {
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');
    mockDetailState.data = {
      id: 'v1',
      slug: 'my-video',
      title: 'Test Video',
      thumbnail: '',
      duration: '2:00',
      views: '10',
      rating: '4.8',
      formats: NETWORK_FORMATS,
      tags: [{ id: '7', name: 'live tag' }],
      categories: ['3D'],
      artists: [{ name: 'Live Artist', slug: 'live-artist' }],
      description: 'From the live page.',
    };

    await setup(<Post />);

    await waitFor(() =>
      expect(useDownloadedStore.getState().entries[0]?.detail).toEqual({
        duration: '2:00',
        views: '10',
        rating: '4.8',
        previewUrl: undefined,
        tags: [{ id: '7', name: 'live tag' }],
        categories: ['3D'],
        artists: [{ name: 'Live Artist', slug: 'live-artist' }],
        description: 'From the live page.',
      })
    );
  });

  it('leaves a download that already keeps its page alone', async () => {
    seedDownloadRecord(KEPT_PAGE);

    await setup(<Post />);
    await waitFor(() => expect(lastPlayerSource()).toBe(LOCAL_480P));

    expect(useDownloadedStore.getState().entries[0]?.detail).toBe(KEPT_PAGE);
  });
});

describe('Post screen — autoplay', () => {
  it('starts playback automatically once a source is available', async () => {
    await setup(<Post />);

    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_720p.mp4'));
    expect(mockPlayer.play).toHaveBeenCalled();
  });

  it('does not start playback when autoplay is turned off', async () => {
    mockAutoplay.enabled = false;

    await setup(<Post />);

    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_720p.mp4'));
    expect(mockPlayer.play).not.toHaveBeenCalled();
  });
});

describe('Post screen — dead page toast', () => {
  // The toast text depends on the active i18n locale (en in tests).
  const EN_REMOVED = resources.en.translation.post.video_removed;
  const EN_REMOVED_SAVED = resources.en.translation.post.video_removed_saved;
  const EN_UNREACHABLE = resources.en.translation.post.site_unreachable;

  const lastToastMessage = () => (showMessage as jest.Mock).mock.calls[0]?.[0]?.message;

  it('toasts "removed" for an HTTP 404 detail fetch', async () => {
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');
    mockDetailState.isError = true;
    mockDetailState.data = null;
    const notFound = new Error(
      'Failed to fetch https://rule34video.com/video/v1/x/: 404'
    ) as Error & {
      status?: number;
    };
    notFound.status = 404;
    mockDetailState.error = notFound;

    await setup(<Post />);

    await waitFor(() => expect(showMessage).toHaveBeenCalledTimes(1));
    expect(lastToastMessage()).toBe(EN_REMOVED);
    const call = (showMessage as jest.Mock).mock.calls[0][0];
    expect(call.position).toBe('center'); // centered so it clears the status bar / cutout
  });

  it('toasts "unreachable" for a network error (offline / timeout / 5xx)', async () => {
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');
    mockDetailState.isError = true;
    mockDetailState.data = null;
    mockDetailState.error = new Error('Network request failed'); // no status attached

    await setup(<Post />);

    await waitFor(() => expect(showMessage).toHaveBeenCalledTimes(1));
    expect(lastToastMessage()).toBe(EN_UNREACHABLE);
  });

  it('toasts "removed" when the site serves a shell page (no formats)', async () => {
    mockDownloadState.existingFiles.add('v1_480p');
    seedDownload('480p');
    mockDetailState.data = {
      id: 'v1',
      slug: 'my-video',
      title: 'Test Video',
      thumbnail: '',
      formats: [], // shell page parses "successfully" but carries no video info
      tags: [],
      categories: [],
    };

    await setup(<Post />);

    await waitFor(() => expect(showMessage).toHaveBeenCalledTimes(1));
    expect(lastToastMessage()).toBe(EN_REMOVED);
  });

  it('says the video plays on from its saved page', async () => {
    pageNotFound();
    mockSavedPage.detail = savedPage();

    await setup(<Post />);

    await waitFor(() => expect(showMessage).toHaveBeenCalledTimes(1));
    expect(lastToastMessage()).toBe(EN_REMOVED_SAVED);
  });

  it('keeps "unreachable" for a network error, saved page or not', async () => {
    mockSavedPage.detail = savedPage();
    mockDetailState.isError = true;
    mockDetailState.data = null;
    mockDetailState.error = new Error('Network request failed');

    await setup(<Post />);

    await waitFor(() => expect(showMessage).toHaveBeenCalledTimes(1));
    expect(lastToastMessage()).toBe(EN_UNREACHABLE);
  });

  it('does not toast for a healthy page', async () => {
    await setup(<Post />);

    await waitFor(() => expect(lastPlayerSource()).toBe('https://example.com/v1_720p.mp4'));
    expect(showMessage).not.toHaveBeenCalled();
  });
});

describe('Post screen — stream failure', () => {
  const EN_STREAM_FAILED = resources.en.translation.post.stream_failed;

  it('says the video could not be played when the stream fails to load', async () => {
    // E.g. the files went with the page: the saved addresses lead nowhere.
    mockPlayer.status = 'error';

    await setup(<Post />);

    expect(screen.getByText(EN_STREAM_FAILED)).toBeTruthy();
  });

  it("doesn't say so while the stream loads or plays", async () => {
    mockPlayer.status = 'loading';

    await setup(<Post />);

    expect(screen.queryByText(EN_STREAM_FAILED)).toBeNull();
  });
});
