// Every href the (mocked) Link rendered with, in row order. Prefixed with
// `mock` so jest's mock factory can reference it.
const mockLinks: unknown[] = [];

jest.mock('expo-router', () => ({
  Link: ({ href, children }: { href: unknown; children?: React.ReactNode }) => {
    mockLinks.push(href);
    return children ?? null;
  },
}));

// Renders its rows in order — the real list needs native recycling.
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

jest.mock('react-native-mmkv', () => ({
  createMMKV: jest.fn(() => ({
    set: jest.fn(),
    getString: jest.fn(),
    getAllKeys: jest.fn().mockReturnValue([]),
    remove: jest.fn(),
  })),
}));

import type { Followed } from '@/lib/stores/following-store';
import { useFollowingStore } from '@/lib/stores/following-store';
import { cleanup, fireEvent, render, screen } from '@/lib/test-utils';

import FollowingScreen from './following';

const entry = (fields: Omit<Followed, 'followedAt'>, followedAt = 1): Followed => ({
  ...fields,
  followedAt,
});

beforeEach(() => {
  mockLinks.length = 0;
  useFollowingStore.setState({ following: [] });
});

afterEach(cleanup);

describe('Following screen', () => {
  it('shows the empty state when nothing is followed', async () => {
    await render(<FollowingScreen />);

    expect(screen.getByText('Not following anyone')).toBeTruthy();
  });

  it('opens artists on their artist page and uploaders on their profile', async () => {
    useFollowingStore.setState({
      following: [
        entry({ kind: 'artist', name: 'Artist A', slug: 'artist-a' }, 20),
        entry({ kind: 'author', name: 'Uploader U', slug: '42' }, 10),
      ],
    });

    await render(<FollowingScreen />);

    expect(screen.getByText('Artist A')).toBeTruthy();
    expect(screen.getByText('Uploader U')).toBeTruthy();
    expect(mockLinks).toEqual([
      { pathname: '/model/[slug]', params: { slug: 'artist-a', name: 'Artist A' } },
      { pathname: '/author/[id]', params: { id: '42', name: 'Uploader U' } },
    ]);
  });

  it('unfollows only the entry its row shows, even when slugs collide', async () => {
    useFollowingStore.setState({
      following: [
        entry({ kind: 'artist', name: 'Artist', slug: 'same' }, 20),
        entry({ kind: 'author', name: 'Uploader', slug: 'same' }, 10),
      ],
    });

    await render(<FollowingScreen />);

    await fireEvent.press(screen.getAllByText('Unfollow')[0]);

    expect(useFollowingStore.getState().following).toEqual([
      entry({ kind: 'author', name: 'Uploader', slug: 'same' }, 10),
    ]);
  });
});
