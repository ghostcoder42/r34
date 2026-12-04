jest.mock('@dev-plugins/react-query', () => ({ useReactQueryDevTools: jest.fn() }));

// The orientation store reads its saved selection when it is created.
jest.mock('@/lib/storage', () => ({
  storage: { getString: jest.fn(() => undefined) },
  getItem: jest.fn(() => null),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const mockFetchPage = jest.fn();

jest.mock('@/lib/r34/scraper', () => {
  const actual = jest.requireActual('@/lib/r34/scraper');
  return { ...actual, fetchPage: (...args: unknown[]) => mockFetchPage(...args) };
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Text } from 'react-native';

import { useVideos } from '@/api/video-queries';
import { useOrientationStore } from '@/lib/stores/orientation-store';
import { act, cleanup, render, waitFor } from '@/lib/test-utils';

import { APIProvider, queryClient } from './api-provider';

const loadFixture = (name: string) =>
  readFileSync(join(__dirname, '..', '..', '..', '__mocks__', 'fixtures', name), 'utf-8');

/** Every query key that holds a site list, plus one that doesn't. */
const listKeys = [
  ['videos', {}],
  ['modelVideos', { modelSlug: 'some-model' }],
  ['memberVideos', { memberId: '7' }],
  ['search', 'query'],
  ['tagVideos', '5'],
];
const videoPageKey = ['video', { id: '1', slug: 'some-video' }];

const seedCache = () => {
  for (const key of [...listKeys, videoPageKey]) {
    queryClient.setQueryData(key, { seeded: key[0] });
  }
};

beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  useOrientationStore.setState({ selectedIds: [] });
  mockFetchPage.mockResolvedValue(loadFixture('site-list.html'));
});

afterEach(() => {
  cleanup();
  // Left alone, every cached query keeps a 5-minute garbage-collection timer
  // that holds the test process open long after the run.
  for (const query of queryClient.getQueryCache().getAll()) query.destroy();
  queryClient.clear();
});

describe('APIProvider', () => {
  it('drops every cached list once the orientation selection changes', async () => {
    await render(<APIProvider>{null}</APIProvider>);
    seedCache();

    await act(async () => {
      useOrientationStore.getState().toggle('2109');
    });

    for (const key of listKeys) {
      expect(queryClient.getQueryData(key)).toBeUndefined();
    }
  });

  it('keeps what the filter does not concern: video pages, and lists while it stays the same', async () => {
    await render(<APIProvider>{null}</APIProvider>);
    seedCache();

    // A new state object with the same (empty) selection.
    await act(async () => {
      useOrientationStore.setState({ selectedIds: [] });
    });

    expect(queryClient.getQueryData(videoPageKey)).toEqual({ seeded: 'video' });
    for (const key of listKeys) {
      expect(queryClient.getQueryData(key)).toEqual({ seeded: key[0] });
    }
  });

  it('reloads the list on screen carrying the new filter', async () => {
    function Probe() {
      const { data } = useVideos({ variables: {} });
      return <Text>{data?.pages.flatMap((page) => page.data).length ?? 'none'}</Text>;
    }

    await render(
      <APIProvider>
        <Probe />
      </APIProvider>
    );
    await waitFor(() => expect(mockFetchPage).toHaveBeenCalledTimes(1));
    expect(mockFetchPage.mock.calls[0][0]).toBe('https://rule34video.com/');

    await act(async () => {
      useOrientationStore.getState().toggle('192');
    });

    await waitFor(() => expect(mockFetchPage).toHaveBeenCalledTimes(2));
    expect(mockFetchPage.mock.calls[1][0]).toBe('https://rule34video.com/?flag1=192');
  });
});
