jest.mock('@dev-plugins/react-query', () => ({ useReactQueryDevTools: jest.fn() }));

// The filter store reads its saved filters when it is created.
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
import { DEFAULT_LIST_FILTERS } from '@/lib/r34/list-filters';
import { useListFilterStore } from '@/lib/stores/list-filter-store';
import { act, cleanup, render, waitFor } from '@/lib/test-utils';

import { APIProvider, queryClient } from './api-provider';

const loadFixture = (name: string) =>
  readFileSync(join(__dirname, '..', '..', '..', '__mocks__', 'fixtures', name), 'utf-8');

/** Every query key that holds a site list the filter panel narrows. */
const listKeys = [
  ['videos', {}],
  ['modelVideos', { modelSlug: 'some-model' }],
  ['search', 'query'],
  ['tagVideos', '5'],
];
/** A member's pages carry the skip list alone; a video page no filter at all. */
const memberKey = ['memberVideos', { memberId: '7' }];
const videoPageKey = ['video', { id: '1', slug: 'some-video' }];

const seedCache = () => {
  for (const key of [...listKeys, memberKey, videoPageKey]) {
    queryClient.setQueryData(key, { seeded: key[0] });
  }
};

beforeEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  useListFilterStore.setState({ filters: DEFAULT_LIST_FILTERS });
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
  it('drops every cached filtered list once a filter changes', async () => {
    await render(<APIProvider>{null}</APIProvider>);
    seedCache();

    await act(async () => {
      useListFilterStore.getState().toggle('types', '2109');
    });

    for (const key of listKeys) {
      expect(queryClient.getQueryData(key)).toBeUndefined();
    }
  });

  it("drops a member's cached pages too once the skip list changes", async () => {
    await render(<APIProvider>{null}</APIProvider>);
    seedCache();

    await act(async () => {
      useListFilterStore.getState().pick('blockedTags', { id: '23', name: 'sound' });
    });

    for (const key of [...listKeys, memberKey]) {
      expect(queryClient.getQueryData(key)).toBeUndefined();
    }
    expect(queryClient.getQueryData(videoPageKey)).toEqual({ seeded: 'video' });
  });

  it('keeps what a filter change leaves alone: video pages, a member, lists asked for the same way', async () => {
    await render(<APIProvider>{null}</APIProvider>);
    seedCache();

    // A new state object that asks the site for exactly the same thing.
    await act(async () => {
      useListFilterStore.setState({ filters: { ...DEFAULT_LIST_FILTERS } });
    });

    for (const key of [...listKeys, memberKey, videoPageKey]) {
      expect(queryClient.getQueryData(key)).toEqual({ seeded: key[0] });
    }

    await act(async () => {
      useListFilterStore.getState().set({ sort: 'rating' });
    });

    for (const key of listKeys) {
      expect(queryClient.getQueryData(key)).toBeUndefined();
    }
    // Only the skip list reaches a member's pages, and it did not change.
    expect(queryClient.getQueryData(memberKey)).toEqual({ seeded: 'memberVideos' });
    expect(queryClient.getQueryData(videoPageKey)).toEqual({ seeded: 'video' });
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
    expect(mockFetchPage.mock.calls[0][0]).toBe('https://rule34video.com/?temp_skip_items=tag:0');

    await act(async () => {
      useListFilterStore.getState().toggle('types', '192');
    });

    await waitFor(() => expect(mockFetchPage).toHaveBeenCalledTimes(2));
    expect(mockFetchPage.mock.calls[1][0]).toBe(
      'https://rule34video.com/?flag1=192&temp_skip_items=tag:0'
    );
  });
});
